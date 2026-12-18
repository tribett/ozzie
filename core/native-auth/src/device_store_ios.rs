//! The iPhone Keychain (device_store.rs): generic passwords through Security.framework directly, as the Mac's
//! `credentials::MacKeychain` uses it, with the two things a phone needs set on every item: readable after the first
//! unlock on this device only (so never restored to another device) and never synchronized through iCloud.
use crate::credentials::{StoreError, classify_status};
use core_foundation::array::CFArray;
use core_foundation::base::{CFType, TCFType};
use core_foundation::boolean::CFBoolean;
use core_foundation::data::CFData;
use core_foundation::dictionary::CFDictionary;
use core_foundation::string::{CFString, CFStringRef};
use core_foundation_sys::base::CFTypeRef;
use security_framework_sys::access_control::kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly;
use security_framework_sys::item::{
    kSecAttrAccount, kSecAttrService, kSecAttrSynchronizable, kSecClass, kSecClassGenericPassword,
    kSecMatchLimit, kSecMatchLimitAll, kSecReturnAttributes, kSecReturnData, kSecValueData,
};
use security_framework_sys::keychain_item::{
    SecItemAdd, SecItemCopyMatching, SecItemDelete, SecItemUpdate,
};

#[link(name = "Security", kind = "framework")]
unsafe extern "C" {
    // Not in security-framework-sys: the attribute that says when an item can be read.
    static kSecAttrAccessible: CFStringRef;
}

/// errSecItemNotFound: the only status that means "nothing saved".
const NOT_FOUND: i32 = -25300;
/// errSecDuplicateItem: the item is there already, so it is updated instead.
const DUPLICATE: i32 = -25299;

fn key(constant: CFStringRef) -> CFString {
    // SAFETY: Security.framework's constants are static CFStrings that live as long as the process.
    unsafe { CFString::wrap_under_get_rule(constant) }
}
/// This item's address: generic password, service, account, and only the item that isn't synchronized.
fn query(service: &str, account: Option<&str>) -> Vec<(CFString, CFType)> {
    let mut pairs = vec![
        (key(unsafe { kSecClass }), key(unsafe { kSecClassGenericPassword }).into_CFType()),
        (key(unsafe { kSecAttrService }), CFString::new(service).into_CFType()),
        (key(unsafe { kSecAttrSynchronizable }), CFBoolean::false_value().into_CFType()),
    ];
    if let Some(account) = account {
        pairs.push((key(unsafe { kSecAttrAccount }), CFString::new(account).into_CFType()));
    }
    pairs
}
fn status(code: i32) -> Result<(), StoreError> {
    if code == 0 { Ok(()) } else { Err(classify_status(code)) }
}

pub fn put(service: &str, account: &str, value: &[u8]) -> Result<(), StoreError> {
    let address = query(service, Some(account));
    let data = CFData::from_buffer(value).into_CFType();
    let accessible = (
        key(unsafe { kSecAttrAccessible }),
        key(unsafe { kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly }).into_CFType(),
    );
    let mut add = address.clone();
    add.push((key(unsafe { kSecValueData }), data.clone()));
    add.push(accessible.clone());
    let add = CFDictionary::from_CFType_pairs(&add);
    // SAFETY: a well-formed attributes dictionary; no result is asked for.
    let added = unsafe { SecItemAdd(add.as_concrete_TypeRef(), std::ptr::null_mut()) };
    if added != DUPLICATE {
        return status(added);
    }
    // Already saved: the value and the accessibility are replaced, in place.
    let address = CFDictionary::from_CFType_pairs(&address);
    let change = CFDictionary::from_CFType_pairs(&[(key(unsafe { kSecValueData }), data), accessible]);
    // SAFETY: two well-formed dictionaries.
    status(unsafe { SecItemUpdate(address.as_concrete_TypeRef(), change.as_concrete_TypeRef()) })
}

pub fn get(service: &str, account: &str) -> Result<Option<Vec<u8>>, StoreError> {
    let mut search = query(service, Some(account));
    search.push((key(unsafe { kSecReturnData }), CFBoolean::true_value().into_CFType()));
    let search = CFDictionary::from_CFType_pairs(&search);
    let mut found: CFTypeRef = std::ptr::null();
    // SAFETY: a well-formed query; `found` receives an owned reference or stays null.
    let code = unsafe { SecItemCopyMatching(search.as_concrete_TypeRef(), &mut found) };
    if code == NOT_FOUND {
        return Ok(None);
    }
    status(code)?;
    if found.is_null() {
        return Err(StoreError::Unavailable);
    }
    // SAFETY: an owned reference from a Copy call, released when `value` drops.
    let value = unsafe { CFType::wrap_under_create_rule(found) };
    let data = value.downcast_into::<CFData>().ok_or(StoreError::Unavailable)?;
    Ok(Some(data.bytes().to_vec()))
}

pub fn delete(service: &str, account: &str) -> Result<(), StoreError> {
    let address = CFDictionary::from_CFType_pairs(&query(service, Some(account)));
    // SAFETY: a well-formed query.
    match unsafe { SecItemDelete(address.as_concrete_TypeRef()) } {
        NOT_FOUND => Ok(()),
        code => status(code),
    }
}

/// Removes the items of Ozzie's own Keychain services (`variant::KEYCHAIN_SERVICES`), and nothing else the app could
/// reach: what an earlier install left (device_store.rs `forget_after_reinstall`). Nothing there is not an error.
pub fn forget_all() -> Result<(), StoreError> {
    for service in crate::variant::KEYCHAIN_SERVICES {
        let address = CFDictionary::from_CFType_pairs(&query(service, None));
        // SAFETY: a well-formed query: generic passwords of this one service.
        match unsafe { SecItemDelete(address.as_concrete_TypeRef()) } {
            NOT_FOUND => {}
            code => status(code)?,
        }
    }
    Ok(())
}

/// Debug builds only, for `round_trip`: the Keychain's own status number for saving one fictional probe item, which is
/// removed again. Says why a save is refused when `classify_status` folds it into a `StoreError`.
#[cfg(debug_assertions)]
pub fn probe_status() -> i32 {
    let service = crate::keychain_service!("church.ozzie.store-check.v1");
    let mut add = query(service, Some("probe"));
    add.push((key(unsafe { kSecValueData }), CFData::from_buffer(b"fictional-probe").into_CFType()));
    let add = CFDictionary::from_CFType_pairs(&add);
    // SAFETY: a well-formed attributes dictionary; no result is asked for.
    let added = unsafe { SecItemAdd(add.as_concrete_TypeRef(), std::ptr::null_mut()) };
    let _ = delete(service, "probe");
    added
}

/// Debug builds only, for `round_trip`: whether the saved item is readable after the first unlock on this device only
/// and not synchronized, read back from the Keychain's own attributes (never the value).
#[cfg(debug_assertions)]
pub fn protected_as_asked(service: &str, account: &str) -> Result<bool, StoreError> {
    let mut search = query(service, Some(account));
    search.push((key(unsafe { kSecReturnAttributes }), CFBoolean::true_value().into_CFType()));
    let search = CFDictionary::from_CFType_pairs(&search);
    let mut found: CFTypeRef = std::ptr::null();
    // SAFETY: as in `get`.
    status(unsafe { SecItemCopyMatching(search.as_concrete_TypeRef(), &mut found) })?;
    if found.is_null() {
        return Err(StoreError::Unavailable);
    }
    // SAFETY: as in `get`.
    let found = unsafe { CFType::wrap_under_create_rule(found) };
    let attributes = found.downcast_into::<CFDictionary>().ok_or(StoreError::Unavailable)?;
    // SAFETY: attribute dictionaries are keyed by CFStrings; the values are checked below.
    let attributes: CFDictionary<CFString, CFType> =
        unsafe { CFDictionary::wrap_under_get_rule(attributes.as_concrete_TypeRef()) };
    let accessible = attributes
        .find(key(unsafe { kSecAttrAccessible }))
        .and_then(|value| value.downcast::<CFString>())
        .is_some_and(|value| value == key(unsafe { kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly }));
    let synchronized = attributes
        .find(key(unsafe { kSecAttrSynchronizable }))
        .and_then(|value| value.downcast::<CFBoolean>())
        .is_some_and(bool::from);
    Ok(accessible && !synchronized)
}

/// The service's items by their attributes alone (`kSecReturnAttributes`, never `kSecReturnData`).
pub fn accounts(service: &str) -> Result<Vec<String>, StoreError> {
    let mut search = query(service, None);
    search.push((key(unsafe { kSecReturnAttributes }), CFBoolean::true_value().into_CFType()));
    search.push((key(unsafe { kSecMatchLimit }), key(unsafe { kSecMatchLimitAll }).into_CFType()));
    let search = CFDictionary::from_CFType_pairs(&search);
    let mut found: CFTypeRef = std::ptr::null();
    // SAFETY: as in `get`.
    let code = unsafe { SecItemCopyMatching(search.as_concrete_TypeRef(), &mut found) };
    if code == NOT_FOUND {
        return Ok(Vec::new());
    }
    status(code)?;
    if found.is_null() {
        return Ok(Vec::new());
    }
    // SAFETY: as in `get`.
    let found = unsafe { CFType::wrap_under_create_rule(found) };
    let items = found.downcast_into::<CFArray>().ok_or(StoreError::Unavailable)?;
    let account_key = key(unsafe { kSecAttrAccount });
    Ok(items
        .iter()
        // SAFETY: each entry is a CF object the array holds for as long as `items` lives.
        .map(|item| unsafe { CFType::wrap_under_get_rule(*item) })
        .filter_map(|item| item.downcast_into::<CFDictionary>())
        .filter_map(|attributes| {
            // SAFETY: the Keychain's attribute dictionaries are keyed by CFStrings; the values are checked below.
            let attributes: CFDictionary<CFString, CFType> =
                unsafe { CFDictionary::wrap_under_get_rule(attributes.as_concrete_TypeRef()) };
            attributes
                .find(&account_key)
                .and_then(|account| account.downcast::<CFString>())
                .map(|account| account.to_string())
        })
        .collect())
}
