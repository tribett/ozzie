//! The Android Keystore (device_store.rs): one AES-256-GCM key the Keystore makes and keeps (alias `KEY_ALIAS`,
//! encrypt and decrypt only, never exportable), and each secret encrypted under it in its own file in the app's
//! no-backup folder (`Context.getNoBackupFilesDir()`, private to Ozzie and never in a backup, where the key couldn't
//! follow it anyway). The Keystore is reached through JNI with Android's own classes only (java.security.KeyStore,
//! javax.crypto.Cipher), from the JavaVM and application Context that Tauri's Android runtime (tao) hands `ndk-context`
//! at start, so any thread can use it and no plugin or Kotlin code is involved. The file layout is
//! device_store.rs `envelope`, tested on the Mac.
use super::envelope;
use crate::credentials::StoreError;
use jni::objects::{GlobalRef, JByteArray, JObject, JString, JValue};
use jni::{JNIEnv, JavaVM};
use std::io::Write;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};
use zeroize::Zeroizing;

/// The Keystore key's alias. Each app has its own Keystore, so the test copy's key is apart from the real app's anyway;
/// the name still goes through `keychain_service!`, as every name of Ozzie's does.
const KEY_ALIAS: &str = crate::keychain_service!("church.ozzie.secure-store.v1");
/// One store operation at a time in this process: the key is made once, and a file is never read while it is replaced.
static TURN: Mutex<()> = Mutex::new(());

/// The JavaVM and application Context a check while Ozzie is closed hands over (docs/planning/mobile-checks-while-closed.md
/// 2.5, slice 4): Android starts Ozzie's process for it with no window, so Tauri's runtime never set ndk-context, and
/// the run must not set it either (it can be set once, and the window sets it when it opens, in the same process).
static WORKER: OnceLock<(JavaVM, GlobalRef)> = OnceLock::new();

/// Keeps the JavaVM and the application Context for the store, for a process Tauri's window hasn't started (a check
/// while Ozzie is closed). The first one kept stays: it is the same process's VM and application Context every time.
pub fn use_worker_context(env: &JNIEnv, context: &JObject) {
    if WORKER.get().is_some() {
        return;
    }
    let (Ok(vm), Ok(app)) = (env.get_java_vm(), env.new_global_ref(context)) else { return };
    let _ = WORKER.set((vm, app));
}

/// Runs `f` with a JNI environment and the application Context. Any Java exception is cleared and every failure is
/// `Unavailable`: no Java message or stack trace leaves here.
fn with_java<T>(f: impl FnOnce(&mut JNIEnv, &JObject) -> jni::errors::Result<T>) -> Result<T, StoreError> {
    // A process a check while Ozzie is closed started: the context it handed over. Otherwise ndk-context's, which panics
    // when the runtime never set one (not started by Tauri's Android runtime): that is `Unavailable` here, never a panic.
    let (vm, app) = if let Some((vm, app)) = WORKER.get() {
        // SAFETY: the process's own JavaVM, valid for its life.
        (unsafe { JavaVM::from_raw(vm.get_java_vm_pointer()) }.map_err(|_| StoreError::Unavailable)?, app.as_obj().as_raw())
    } else {
        let context = std::panic::catch_unwind(ndk_context::android_context).map_err(|_| StoreError::Unavailable)?;
        if context.vm().is_null() || context.context().is_null() {
            return Err(StoreError::Unavailable);
        }
        // SAFETY: the JavaVM pointer Tauri's Android runtime gave ndk-context; valid for the life of the process.
        (unsafe { JavaVM::from_raw(context.vm().cast()) }.map_err(|_| StoreError::Unavailable)?, context.context().cast())
    };
    let mut env = vm.attach_current_thread().map_err(|_| StoreError::Unavailable)?;
    // SAFETY: a global reference to the application Context, held for the life of the process (by the runtime, or by
    // WORKER above); this wrapper never deletes it.
    let app = unsafe { JObject::from_raw(app) };
    let result = env.with_local_frame(32, |env| f(env, &app));
    if env.exception_check().unwrap_or(true) {
        let _ = env.exception_clear();
    }
    result.map_err(|_| StoreError::Unavailable)
}

/// `<no-backup folder>/ozzie-secure-store`, made (owner only) if it isn't there.
fn folder(env: &mut JNIEnv, app: &JObject) -> jni::errors::Result<Option<PathBuf>> {
    let dir = env
        .call_method(app, "getNoBackupFilesDir", "()Ljava/io/File;", &[])?
        .l()?;
    let path = env.call_method(&dir, "getAbsolutePath", "()Ljava/lang/String;", &[])?.l()?;
    let path: String = env.get_string(&JString::from(path))?.into();
    if path.is_empty() {
        return Ok(None);
    }
    let folder = PathBuf::from(path).join(envelope::FOLDER);
    let made = std::fs::DirBuilder::new().recursive(true).create(&folder);
    Ok(made.is_ok().then_some(folder))
}

/// The Keystore's key, made the first time.
fn secret_key<'local>(env: &mut JNIEnv<'local>) -> jni::errors::Result<JObject<'local>> {
    let provider = env.new_string("AndroidKeyStore")?;
    let store = env
        .call_static_method(
            "java/security/KeyStore",
            "getInstance",
            "(Ljava/lang/String;)Ljava/security/KeyStore;",
            &[JValue::Object(&provider)],
        )?
        .l()?;
    env.call_method(&store, "load", "(Ljava/security/KeyStore$LoadStoreParameter;)V", &[JValue::Object(&JObject::null())])?;
    let alias = env.new_string(KEY_ALIAS)?;
    let key = env
        .call_method(&store, "getKey", "(Ljava/lang/String;[C)Ljava/security/Key;", &[JValue::Object(&alias), JValue::Object(&JObject::null())])?
        .l()?;
    if !key.is_null() {
        return Ok(key);
    }
    // KeyProperties.PURPOSE_ENCRYPT | PURPOSE_DECRYPT; GCM, no padding, 256 bits; the Keystore picks each IV.
    let builder = env.new_object(
        "android/security/keystore/KeyGenParameterSpec$Builder",
        "(Ljava/lang/String;I)V",
        &[JValue::Object(&alias), JValue::Int(1 | 2)],
    )?;
    let one = |env: &mut JNIEnv<'local>, text: &str| -> jni::errors::Result<JObject<'local>> {
        let text = env.new_string(text)?;
        Ok(env.new_object_array(1, "java/lang/String", &text)?.into())
    };
    const BUILDER: &str = "Landroid/security/keystore/KeyGenParameterSpec$Builder;";
    let modes = one(env, "GCM")?;
    env.call_method(&builder, "setBlockModes", format!("([Ljava/lang/String;){BUILDER}"), &[JValue::Object(&modes)])?;
    let paddings = one(env, "NoPadding")?;
    env.call_method(&builder, "setEncryptionPaddings", format!("([Ljava/lang/String;){BUILDER}"), &[JValue::Object(&paddings)])?;
    env.call_method(&builder, "setKeySize", format!("(I){BUILDER}"), &[JValue::Int(256)])?;
    let spec = env
        .call_method(&builder, "build", "()Landroid/security/keystore/KeyGenParameterSpec;", &[])?
        .l()?;
    let algorithm = env.new_string("AES")?;
    let generator = env
        .call_static_method(
            "javax/crypto/KeyGenerator",
            "getInstance",
            "(Ljava/lang/String;Ljava/lang/String;)Ljavax/crypto/KeyGenerator;",
            &[JValue::Object(&algorithm), JValue::Object(&provider)],
        )?
        .l()?;
    env.call_method(&generator, "init", "(Ljava/security/spec/AlgorithmParameterSpec;)V", &[JValue::Object(&spec)])?;
    env.call_method(&generator, "generateKey", "()Ljavax/crypto/SecretKey;", &[])?.l()
}

fn cipher<'local>(env: &mut JNIEnv<'local>) -> jni::errors::Result<JObject<'local>> {
    let transformation = env.new_string("AES/GCM/NoPadding")?;
    env.call_static_method(
        "javax/crypto/Cipher",
        "getInstance",
        "(Ljava/lang/String;)Ljavax/crypto/Cipher;",
        &[JValue::Object(&transformation)],
    )?
    .l()
}
/// Overwrites a Java byte array that held a secret.
fn wipe(env: &mut JNIEnv, array: &JByteArray) {
    if let Ok(len) = env.get_array_length(array) {
        let zeros = vec![0i8; usize::try_from(len).unwrap_or(0)];
        let _ = env.set_byte_array_region(array, 0, &zeros);
    }
}

/// (IV, ciphertext with tag) for `value`, with `header` as the additional data.
fn encrypt(env: &mut JNIEnv, header: &[u8], value: &[u8]) -> jni::errors::Result<(Vec<u8>, Vec<u8>)> {
    let key = secret_key(env)?;
    let cipher = cipher(env)?;
    // Cipher.ENCRYPT_MODE
    env.call_method(&cipher, "init", "(ILjava/security/Key;)V", &[JValue::Int(1), JValue::Object(&key)])?;
    let aad = env.byte_array_from_slice(header)?;
    env.call_method(&cipher, "updateAAD", "([B)V", &[JValue::Object(&aad)])?;
    let plain = env.byte_array_from_slice(value)?;
    let sealed = env.call_method(&cipher, "doFinal", "([B)[B", &[JValue::Object(&plain)]);
    // A doFinal that threw leaves its exception pending, and no other JNI call may run until it is cleared.
    if sealed.is_err() && env.exception_check().unwrap_or(true) {
        let _ = env.exception_clear();
    }
    wipe(env, &plain);
    let sealed = JByteArray::from(sealed?.l()?);
    let iv = JByteArray::from(env.call_method(&cipher, "getIV", "()[B", &[])?.l()?);
    Ok((env.convert_byte_array(&iv)?, env.convert_byte_array(&sealed)?))
}

fn decrypt(env: &mut JNIEnv, opened: &envelope::Opened) -> jni::errors::Result<Zeroizing<Vec<u8>>> {
    let key = secret_key(env)?;
    let cipher = cipher(env)?;
    let iv = env.byte_array_from_slice(opened.iv)?;
    let spec = env.new_object(
        "javax/crypto/spec/GCMParameterSpec",
        "(I[B)V",
        &[JValue::Int((envelope::TAG_LEN * 8) as i32), JValue::Object(&iv)],
    )?;
    // Cipher.DECRYPT_MODE
    env.call_method(
        &cipher,
        "init",
        "(ILjava/security/Key;Ljava/security/spec/AlgorithmParameterSpec;)V",
        &[JValue::Int(2), JValue::Object(&key), JValue::Object(&spec)],
    )?;
    let aad = env.byte_array_from_slice(opened.header)?;
    env.call_method(&cipher, "updateAAD", "([B)V", &[JValue::Object(&aad)])?;
    let sealed = env.byte_array_from_slice(opened.ciphertext)?;
    let plain = JByteArray::from(env.call_method(&cipher, "doFinal", "([B)[B", &[JValue::Object(&sealed)])?.l()?);
    let value = Zeroizing::new(env.convert_byte_array(&plain)?);
    wipe(env, &plain);
    Ok(value)
}

fn turn() -> std::sync::MutexGuard<'static, ()> {
    TURN.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

pub fn put(service: &str, account: &str, value: &[u8]) -> Result<(), StoreError> {
    let _turn = turn();
    let header = envelope::header(service, account).ok_or(StoreError::Unavailable)?;
    let (folder, iv, sealed) = with_java(|env, app| {
        let folder = folder(env, app)?;
        let (iv, sealed) = encrypt(env, &header, value)?;
        Ok((folder, iv, sealed))
    })?;
    let folder = folder.ok_or(StoreError::Unavailable)?;
    let file = envelope::seal(&header, &iv, &sealed).ok_or(StoreError::Unavailable)?;
    // Written whole beside the old file, then renamed over it: a reader sees the old value or the new one.
    let target = folder.join(envelope::file_name(service, account));
    let partial = folder.join(format!("{}.partial", envelope::file_name(service, account)));
    let written = (|| {
        use std::os::unix::fs::OpenOptionsExt;
        let mut out = std::fs::OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(true)
            .mode(0o600)
            .open(&partial)?;
        out.write_all(&file)?;
        out.sync_all()?;
        std::fs::rename(&partial, &target)
    })();
    if written.is_err() {
        let _ = std::fs::remove_file(&partial);
        return Err(StoreError::Unavailable);
    }
    Ok(())
}

pub fn get(service: &str, account: &str) -> Result<Option<Vec<u8>>, StoreError> {
    let _turn = turn();
    let folder = with_java(folder)?.ok_or(StoreError::Unavailable)?;
    let bytes = match envelope::read(&folder.join(envelope::file_name(service, account))) {
        Ok(Some(bytes)) => bytes,
        Ok(None) => return Ok(None),
        Err(_) => return Err(StoreError::Unavailable),
    };
    let opened = envelope::open(&bytes).ok_or(StoreError::Unavailable)?;
    if opened.service != service || opened.account != account {
        return Err(StoreError::Unavailable);
    }
    // A value that doesn't decrypt (another key, a changed file) is an error, never "nothing saved".
    let value = with_java(|env, _| decrypt(env, &opened))?;
    Ok(Some(value.to_vec()))
}

pub fn delete(service: &str, account: &str) -> Result<(), StoreError> {
    let _turn = turn();
    let folder = with_java(folder)?.ok_or(StoreError::Unavailable)?;
    match std::fs::remove_file(folder.join(envelope::file_name(service, account))) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(_) => Err(StoreError::Unavailable),
    }
}

/// Whether any file in the store's folder holds `needle` as it is: for the debug-only check (`round_trip`).
#[cfg(debug_assertions)]
pub fn files_hold(needle: &[u8]) -> Result<bool, StoreError> {
    let _turn = turn();
    let folder = with_java(folder)?.ok_or(StoreError::Unavailable)?;
    let entries = std::fs::read_dir(&folder).map_err(|_| StoreError::Unavailable)?;
    Ok(entries.flatten().any(|entry| {
        envelope::read(&entry.path()).is_ok_and(|bytes| bytes.is_some_and(|bytes| bytes.windows(needle.len()).any(|w| w == needle)))
    }))
}

/// The accounts in the folder's files for `service`, from their headers alone: nothing is decrypted.
pub fn accounts(service: &str) -> Result<Vec<String>, StoreError> {
    let _turn = turn();
    let folder = with_java(folder)?.ok_or(StoreError::Unavailable)?;
    let entries = std::fs::read_dir(&folder).map_err(|_| StoreError::Unavailable)?;
    let mut found = Vec::new();
    for entry in entries.flatten() {
        let name = entry.file_name();
        let Some(name) = name.to_str() else { continue };
        if !name.ends_with(envelope::SUFFIX) {
            continue;
        }
        let Ok(Some(bytes)) = envelope::read(&entry.path()) else { continue };
        if let Some(account) = envelope::listed(name, &bytes, service) {
            found.push(account);
        }
    }
    found.sort();
    Ok(found)
}
