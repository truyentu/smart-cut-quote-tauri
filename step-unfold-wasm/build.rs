use std::env;
use std::path::PathBuf;

const OCC_LIBS: &[&str] = &[
    "TKDESTEP",
    "TKDECascade",
    "TKDE",
    "TKXSBase",
    "TKFeat",
    "TKFillet",
    "TKOffset",
    "TKMesh",
    "TKShHealing",
    "TKBool",
    "TKBO",
    "TKPrim",
    "TKTopAlgo",
    "TKGeomAlgo",
    "TKBRep",
    "TKGeomBase",
    "TKG3d",
    "TKG2d",
    "TKMath",
    "TKernel",
];

fn main() {
    let manifest_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap());
    let repo_root = manifest_dir.parent().unwrap();
    let workspace_root = repo_root.parent().unwrap();
    let engine_dir = repo_root.join("step-unfold-engine");

    let occt_wasm_root = env::var("OCCT_WASM_ROOT")
        .map(PathBuf::from)
        .unwrap_or_else(|_| {
            workspace_root
                .join(".tools")
                .join("occt-wasm32")
                .join("occt-8_0_1_rev4-wasm32_unknown_unknown")
        });
    let wasi_sdk_root = env::var("WASI_SDK_ROOT")
        .map(PathBuf::from)
        .unwrap_or_else(|_| workspace_root.join(".tools").join("wasi-sdk"));

    let occt_include = if occt_wasm_root.join("include").join("opencascade").exists() {
        occt_wasm_root.join("include").join("opencascade")
    } else {
        occt_wasm_root.join("inc")
    };
    let occt_lib = occt_wasm_root.join("lib");

    let clangpp = wasi_sdk_root.join("bin").join("clang++.exe");
    let llvm_ar = wasi_sdk_root.join("bin").join("llvm-ar.exe");
    let sysroot = wasi_sdk_root.join("share").join("wasi-sysroot");

    let cpp_files = [
        "src/compensation_math.cpp",
        "src/stage1_xde_assembly.cpp",
        "src/stage2_dedup_chirality.cpp",
        "src/stage3_dual_skin_aag.cpp",
        "src/stage4_7_unfold.cpp",
        "src/stage8_obb_dfm.cpp",
        "src/stage9_exporters.cpp",
        "src/shsp_pipeline.cpp",
        "third_party/clipper2/src/clipper.engine.cpp",
        "third_party/clipper2/src/clipper.offset.cpp",
        "third_party/clipper2/src/clipper.rectclip.cpp",
        "third_party/clipper2/src/clipper.triangulation.cpp",
    ];

    let mut clean_build = cc::Build::new();
    clean_build
        .cpp(true)
        .compiler(&clangpp)
        .archiver(&llvm_ar)
        .target("wasm32-wasip1")
        .cpp_link_stdlib(None)
        .include(engine_dir.join("include"))
        .include(engine_dir.join("third_party"))
        .include(engine_dir.join("third_party").join("clipper2").join("include"))
        .include(&occt_include)
        .flag(format!("--sysroot={}", sysroot.display()))
        .flag("-std=c++20")
        .flag("-Os")
        .flag("-DNDEBUG")
        .flag("-fexceptions")
        .flag("-fwasm-exceptions")
        .flag("-mllvm")
        .flag("-wasm-use-legacy-eh=true")
        .flag("-Wno-unused-parameter")
        .define("_USE_MATH_DEFINES", None)
        .define("NOMINMAX", None)
        .define("SHSP_WASM_BUILD", None)
        .define("_WASI_EMULATED_PROCESS_CLOCKS", None)
        .define("_WASI_EMULATED_SIGNAL", None)
        .define("_WASI_EMULATED_MMAN", None)
        .define("_WASI_EMULATED_GETPID", None);

    for rel in &cpp_files {
        let full = engine_dir.join(rel);
        println!("cargo:rerun-if-changed={}", full.display());
        clean_build.file(full);
    }
    println!("cargo:rerun-if-changed={}", engine_dir.join("include").display());
    clean_build.compile("shsp_wasm_bridge");

    println!("cargo:rustc-link-search=native={}", occt_lib.display());
    for tk in OCC_LIBS {
        println!("cargo:rustc-link-lib=static={}", tk);
    }
    println!("cargo:rustc-link-lib=static=c++");
    println!("cargo:rustc-link-lib=static=cadrum_c++abi");
    println!("cargo:rustc-link-lib=static=cadrum_unwind");
    println!("cargo:rustc-link-lib=static=cadrum_c");
}
