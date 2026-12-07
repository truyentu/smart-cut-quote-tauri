#pragma once

#include "shsp_types.hpp"
#include <cstddef>
#include <cstdint>
#include <string>

namespace shsp {

StepUnfoldMemoryBundle runShspPipelineFromMemory(
    const uint8_t* stepBytes,
    size_t stepLen,
    const StepUnfoldRequestDto& request);

StepUnfoldManifestDto runShspPipelineToDirectory(
    const StepUnfoldRequestDto& request,
    const std::string& outputDir);

} // namespace shsp

extern "C" {

// Runs full 9-stage SHSP unfolding in-memory on raw STEP bytes + UTF-8 StepUnfoldRequest JSON.
// Returns heap-allocated UTF-8 JSON string:
//   { "ok": true, "manifest": { ...StepUnfoldManifest }, "files": [ { "name": "...", "binary": false|true, "data": "..." } ] }
// Caller MUST release returned pointer via shsp_free_string().
char* shsp_unfold_memory_json(
    const uint8_t* step_bytes,
    size_t step_len,
    const char* request_json_utf8);

void shsp_free_string(char* ptr);

}
