use wasm_bindgen::prelude::*;

// Export DWG converter and nesting modules
pub mod assorted_sheets;
pub mod dwg;
pub mod lattice_packer;
pub mod nesting;
pub mod pair_cluster;
pub mod rect_packer;

// When the `wee_alloc` feature is enabled, use `wee_alloc` as the global allocator.
#[cfg(feature = "wee_alloc")]
#[global_allocator]
static ALLOC: wee_alloc::WeeAlloc = wee_alloc::WeeAlloc::INIT;

/// Initialize panic hook for better error messages in browser console
#[wasm_bindgen(start)]
pub fn init() {
    console_error_panic_hook::set_once();
}

/// Simple test function to verify WASM is working
#[wasm_bindgen]
pub fn greet(name: &str) -> String {
    format!("Hello, {}! WASM nesting engine is ready!", name)
}

// The real nesting function is exposed via nesting::run_nesting_wasm
// Usage from JS: import { run_nesting_wasm } from 'smart-cut-wasm';

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_greet() {
        let result = greet("World");
        assert!(result.contains("Hello"));
        assert!(result.contains("World"));
    }
}
