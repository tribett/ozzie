//! The phone's own script engine, for the findings engine a check while Ozzie is closed runs (docs/planning/
//! mobile-checks-while-closed.md 2.2, slice 3): load the bundle (product/desktop/engine, built by `pnpm build:engine`),
//! call one of its entries with JSON text, take JSON text back. On a Mac and an iPhone it is JavaScriptCore, through its
//! C API; elsewhere (Android, until its own engine is wired) it answers "unavailable". The script sees ECMAScript's own
//! globals only (no network, files, storage or timers) and reading the clock or drawing a random number throws, as in
//! engine.test.ts: the engine is given the time and nothing else. Every exception is a typed error; nothing panics.

/// Why an engine call gave no answer. Closed words only: never the script's text or a value it was given.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ScriptError {
    /// No script engine on this device.
    Unavailable,
    /// The bundle didn't load (a syntax error, or it set up no `OzzieEngine`).
    Load,
    /// The bundle has no entry of that name.
    NoEntry,
    /// The entry threw (the clock read, bad input, a bug).
    Threw,
    /// The entry answered with something other than text.
    NotText,
}

/// One loaded engine. `call` hands an entry JSON text and gives back its JSON text.
pub trait ScriptEngine {
    fn call(&mut self, entry: &str, input: &str) -> Result<String, ScriptError>;
}

/// The engine bundle loaded into this device's script engine.
pub fn load(bundle: &str) -> Result<Box<dyn ScriptEngine>, ScriptError> {
    #[cfg(any(target_os = "macos", target_os = "ios"))]
    {
        Ok(Box::new(jsc::Jsc::load(bundle)?))
    }
    #[cfg(not(any(target_os = "macos", target_os = "ios")))]
    {
        let _ = bundle;
        Err(ScriptError::Unavailable)
    }
}

/// What runs before the bundle: the clock and random numbers taken away, as engine.test.ts's bare context does.
pub const CLOCKLESS: &str = r#"(() => {
  const Real = Date, now = () => { throw new Error("the engine read the clock"); };
  globalThis.Date = new Proxy(Real, {
    construct: (target, args, newTarget) => { if (!args.length) now(); return Reflect.construct(target, args, newTarget); },
    apply: () => now(),
    get: (target, key) => key === "now" ? now : Reflect.get(target, key),
  });
  Math.random = () => { throw new Error("the engine drew a random number"); };
})();"#;

#[cfg(any(target_os = "macos", target_os = "ios"))]
mod jsc {
    use super::{ScriptEngine, ScriptError, CLOCKLESS};
    use std::ffi::{c_char, c_void, CString};
    use std::ptr::{null, null_mut};

    type Context = *mut c_void;
    type Value = *const c_void;
    type Object = *mut c_void;
    type JsString = *mut c_void;

    #[link(name = "JavaScriptCore", kind = "framework")]
    unsafe extern "C" {
        fn JSGlobalContextCreate(class: *mut c_void) -> Context;
        fn JSGlobalContextRelease(ctx: Context);
        fn JSContextGetGlobalObject(ctx: Context) -> Object;
        fn JSEvaluateScript(ctx: Context, script: JsString, this: Object, url: JsString, line: i32, exception: *mut Value) -> Value;
        fn JSStringCreateWithUTF8CString(text: *const c_char) -> JsString;
        fn JSStringRelease(text: JsString);
        fn JSStringGetMaximumUTF8CStringSize(text: JsString) -> usize;
        fn JSStringGetUTF8CString(text: JsString, buffer: *mut c_char, size: usize) -> usize;
        fn JSObjectGetProperty(ctx: Context, object: Object, name: JsString, exception: *mut Value) -> Value;
        fn JSValueToObject(ctx: Context, value: Value, exception: *mut Value) -> Object;
        fn JSValueIsObject(ctx: Context, value: Value) -> bool;
        fn JSValueIsString(ctx: Context, value: Value) -> bool;
        fn JSObjectIsFunction(ctx: Context, object: Object) -> bool;
        fn JSObjectCallAsFunction(ctx: Context, function: Object, this: Object, count: usize, args: *const Value, exception: *mut Value) -> Value;
        fn JSValueMakeString(ctx: Context, text: JsString) -> Value;
        fn JSValueToStringCopy(ctx: Context, value: Value, exception: *mut Value) -> JsString;
    }

    /// A JavaScriptCore string made from Rust text, released when dropped. Text with a NUL can't be one.
    struct Text(JsString);
    impl Text {
        fn new(text: &str) -> Option<Self> {
            let c = CString::new(text).ok()?;
            // SAFETY: `c` is a valid NUL-terminated string for the call; JavaScriptCore copies it.
            let s = unsafe { JSStringCreateWithUTF8CString(c.as_ptr()) };
            (!s.is_null()).then_some(Self(s))
        }
    }
    impl Drop for Text {
        fn drop(&mut self) {
            // SAFETY: made by JSStringCreateWithUTF8CString or JSValueToStringCopy, released once.
            unsafe { JSStringRelease(self.0) }
        }
    }
    fn rust_text(s: JsString) -> Option<String> {
        if s.is_null() {
            return None;
        }
        let s = Text(s);
        // SAFETY: `s` is a live string; the buffer is the size JavaScriptCore asks for.
        let size = unsafe { JSStringGetMaximumUTF8CStringSize(s.0) };
        let mut buffer = vec![0u8; size.max(1)];
        let written = unsafe { JSStringGetUTF8CString(s.0, buffer.as_mut_ptr().cast(), buffer.len()) };
        buffer.truncate(written.saturating_sub(1));
        String::from_utf8(buffer).ok()
    }

    /// One JavaScriptCore context holding the bundle, released when dropped.
    pub struct Jsc {
        ctx: Context,
    }
    impl Drop for Jsc {
        fn drop(&mut self) {
            // SAFETY: the context was made by JSGlobalContextCreate and is released once.
            unsafe { JSGlobalContextRelease(self.ctx) }
        }
    }
    impl Jsc {
        pub fn load(bundle: &str) -> Result<Self, ScriptError> {
            // SAFETY: a null class makes a context with ECMAScript's own globals only.
            let ctx = unsafe { JSGlobalContextCreate(null_mut()) };
            if ctx.is_null() {
                return Err(ScriptError::Unavailable);
            }
            let engine = Self { ctx };
            for script in [CLOCKLESS, bundle] {
                let text = Text::new(script).ok_or(ScriptError::Load)?;
                let mut thrown: Value = null();
                // SAFETY: a live context and string; `thrown` receives any exception.
                unsafe { JSEvaluateScript(engine.ctx, text.0, null_mut(), null_mut(), 1, &mut thrown) };
                if !thrown.is_null() {
                    return Err(ScriptError::Load);
                }
            }
            engine.namespace().map(|_| engine)
        }
        /// The bundle's `OzzieEngine` object.
        fn namespace(&self) -> Result<Object, ScriptError> {
            let name = Text::new("OzzieEngine").ok_or(ScriptError::Load)?;
            let mut thrown: Value = null();
            // SAFETY: a live context, its own global object, a live name.
            let value = unsafe { JSObjectGetProperty(self.ctx, JSContextGetGlobalObject(self.ctx), name.0, &mut thrown) };
            if !thrown.is_null() || value.is_null() || !unsafe { JSValueIsObject(self.ctx, value) } {
                return Err(ScriptError::Load);
            }
            // SAFETY: `value` is an object of this context.
            let object = unsafe { JSValueToObject(self.ctx, value, &mut thrown) };
            if !thrown.is_null() || object.is_null() { Err(ScriptError::Load) } else { Ok(object) }
        }
    }
    impl ScriptEngine for Jsc {
        fn call(&mut self, entry: &str, input: &str) -> Result<String, ScriptError> {
            let namespace = self.namespace()?;
            let name = Text::new(entry).ok_or(ScriptError::NoEntry)?;
            let mut thrown: Value = null();
            // SAFETY: every pointer below is of this live context; `thrown` receives any exception.
            unsafe {
                let value = JSObjectGetProperty(self.ctx, namespace, name.0, &mut thrown);
                if !thrown.is_null() || value.is_null() || !JSValueIsObject(self.ctx, value) {
                    return Err(ScriptError::NoEntry);
                }
                let function = JSValueToObject(self.ctx, value, &mut thrown);
                if !thrown.is_null() || function.is_null() || !JSObjectIsFunction(self.ctx, function) {
                    return Err(ScriptError::NoEntry);
                }
                let text = Text::new(input).ok_or(ScriptError::Threw)?;
                let arg = JSValueMakeString(self.ctx, text.0);
                let answer = JSObjectCallAsFunction(self.ctx, function, namespace, 1, &arg, &mut thrown);
                if !thrown.is_null() || answer.is_null() {
                    return Err(ScriptError::Threw);
                }
                if !JSValueIsString(self.ctx, answer) {
                    return Err(ScriptError::NotText);
                }
                rust_text(JSValueToStringCopy(self.ctx, answer, &mut thrown)).filter(|_| thrown.is_null()).ok_or(ScriptError::NotText)
            }
        }
    }
}

#[cfg(test)]
#[path = "script_engine_tests.rs"]
mod tests;
