cmake_minimum_required(VERSION 3.20)
project(smartcut_step_unfold VERSION 1.0.0 LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

if(NOT DEFINED OCCT_ROOT)
  set(OCCT_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/../../.tools/occt-msvc/occt-8_0_1_rev4-x86_64_pc_windows_msvc_MD")
endif()

if(EXISTS "${OCCT_ROOT}/inc")
  set(OCCT_INCLUDE_DIR "${OCCT_ROOT}/inc")
elseif(EXISTS "${OCCT_ROOT}/include/opencascade")
  set(OCCT_INCLUDE_DIR "${OCCT_ROOT}/include/opencascade")
else()
  message(FATAL_ERROR "Cannot find OpenCASCADE headers under OCCT_ROOT=${OCCT_ROOT}")
endif()

if(EXISTS "${OCCT_ROOT}/win64/vc14/lib")
  set(OCCT_LIB_DIR "${OCCT_ROOT}/win64/vc14/lib")
elseif(EXISTS "${OCCT_ROOT}/lib")
  set(OCCT_LIB_DIR "${OCCT_ROOT}/lib")
else()
  message(FATAL_ERROR "Cannot find OpenCASCADE libraries under OCCT_ROOT=${OCCT_ROOT}")
endif()

message(STATUS "Using OCCT_INCLUDE_DIR: ${OCCT_INCLUDE_DIR}")
message(STATUS "Using OCCT_LIB_DIR:     ${OCCT_LIB_DIR}")

set(OCCT_TOOLKITS
  TKDESTEP
  TKDECascade
  TKDE
  TKXSBase
  TKFeat
  TKFillet
  TKOffset
  TKMesh
  TKShHealing
  TKBool
  TKBO
  TKPrim
  TKTopAlgo
  TKGeomAlgo
  TKBRep
  TKGeomBase
  TKG3d
  TKG2d
  TKMath
  TKernel
)

set(OCCT_LINK_LIBS "")
foreach(tk IN LISTS OCCT_TOOLKITS)
  if(WIN32 AND MSVC)
    list(APPEND OCCT_LINK_LIBS "${OCCT_LIB_DIR}/${tk}.lib")
  else()
    list(APPEND OCCT_LINK_LIBS "${OCCT_LIB_DIR}/lib${tk}.a")
  endif()
endforeach()

set(CLIPPER2_SOURCES
  third_party/clipper2/src/clipper.engine.cpp
  third_party/clipper2/src/clipper.offset.cpp
  third_party/clipper2/src/clipper.rectclip.cpp
  third_party/clipper2/src/clipper.triangulation.cpp
)

set(SHSP_CORE_SOURCES
  src/compensation_math.cpp
  src/stage1_xde_assembly.cpp
  src/stage2_dedup_chirality.cpp
  src/stage3_dual_skin_aag.cpp
  src/stage4_7_unfold.cpp
  src/stage8_obb_dfm.cpp
  src/stage9_exporters.cpp
  src/shsp_pipeline.cpp
  ${CLIPPER2_SOURCES}
)

add_library(shsp_core STATIC ${SHSP_CORE_SOURCES})

target_include_directories(shsp_core PUBLIC
  "${CMAKE_CURRENT_SOURCE_DIR}/include"
  "${CMAKE_CURRENT_SOURCE_DIR}/third_party"
  "${CMAKE_CURRENT_SOURCE_DIR}/third_party/clipper2/include"
  "${OCCT_INCLUDE_DIR}"
)

target_compile_definitions(shsp_core PUBLIC _USE_MATH_DEFINES NOMINMAX)

if(MSVC)
  target_compile_options(shsp_core PUBLIC /utf-8 /EHsc /O2 /DNDEBUG /Zc:inline /D_USE_STD_VECTOR_ALGORITHMS=0)
  set(WINDOWS_SYS_LIBS ws2_32 advapi32 user32 gdi32 shell32 ole32 oleaut32 uuid)
else()
  target_compile_options(shsp_core PUBLIC -O2 -fexceptions)
  set(WINDOWS_SYS_LIBS "")
endif()

target_link_libraries(shsp_core PUBLIC ${OCCT_LINK_LIBS} ${WINDOWS_SYS_LIBS})

add_executable(smartcut-step-unfold src/cli_main.cpp)
target_link_libraries(smartcut-step-unfold PRIVATE shsp_core)
if(MSVC)
  target_link_options(smartcut-step-unfold PRIVATE /OPT:REF /OPT:ICF)
endif()

add_executable(shsp_engine_tests tests/shsp_benchmark_tests.cpp)
target_link_libraries(shsp_engine_tests PRIVATE shsp_core)
if(MSVC)
  target_link_options(shsp_engine_tests PRIVATE /OPT:REF /OPT:ICF)
endif()
