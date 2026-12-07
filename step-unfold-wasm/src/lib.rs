use std::ffi::{CStr, CString};
use std::os::raw::c_char;
use std::sync::Once;
use wasm_bindgen::prelude::*;

#[cfg(target_arch = "wasm32")]
mod wasi_stub;

extern "C" {
    fn shsp_unfold_memory_json(
        step_bytes: *const u8,
        step_len: usize,
        request_json_utf8: *const c_char,
    ) -> *mut c_char;
    fn shsp_free_string(ptr: *mut c_char);
}

static OCCT_INIT: Once = Once::new();

fn ensure_occt_initialized() {
    OCCT_INIT.call_once(|| {
        #[cfg(target_arch = "wasm32")]
        {
            wasi_stub::anchor();
            extern "C" {
                fn __wasm_call_ctors();
            }
            unsafe {
                __wasm_call_ctors();
            }
        }
    });
}

#[wasm_bindgen]
pub fn unfold_step_bytes_wasm(step_bytes: &[u8], request_json: &str) -> String {
    ensure_occt_initialized();

    let safe_req = CString::new(request_json).unwrap_or_else(|_| CString::new("{}").unwrap());
    unsafe {
        let raw_ptr = shsp_unfold_memory_json(
            step_bytes.as_ptr(),
            step_bytes.len(),
            safe_req.as_ptr(),
        );
        if raw_ptr.is_null() {
            return r#"{"ok":false,"error":"Out of WASM linear memory in SHSP engine"}"#.to_string();
        }
        let result = CStr::from_ptr(raw_ptr).to_string_lossy().into_owned();
        shsp_free_string(raw_ptr);
        result
    }
}
