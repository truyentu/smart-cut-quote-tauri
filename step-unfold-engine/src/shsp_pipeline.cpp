#include "shsp_pipeline.hpp"
#include "shsp_stages.hpp"
#include "shsp_utf8_fs.hpp"

#include <nlohmann/json.hpp>

#include <algorithm>
#include <cctype>
#include <chrono>
#include <cstdlib>
#include <cstring>
#ifndef SHSP_WASM_BUILD
#include <filesystem>
#endif
#include <fstream>
#include <sstream>

namespace shsp {

namespace {

std::string sanitizeFileStem(const std::string& raw) {
  std::string out;
  out.reserve(raw.size());
  for (unsigned char c : raw) {
    if (std::isalnum(c) || c == '_' || c == '-') {
      out.push_back(static_cast<char>(c));
    } else if (c == ' ' || c == '.') {
      out.push_back('_');
    }
  }
  while (!out.empty() && out.front() == '_') out.erase(out.begin());
  while (!out.empty() && out.back() == '_') out.pop_back();
  if (out.empty()) return "part";
  if (out.size() > 48) out.resize(48);
  return out;
}

StepUnfoldMemoryBundle executePipelineCore(
    const Stage1Output& s1,
    const StepUnfoldRequestDto& request,
    std::chrono::steady_clock::time_point tStart) {
  StepUnfoldMemoryBundle bundle;
  bundle.manifest.requestId = request.requestId;
  bundle.manifest.sourceFileName =
      request.displayFileName.empty() ? "assembly.step" : request.displayFileName;
  bundle.manifest.unitScaleToMm = s1.unitScaleToMm;
  bundle.manifest.totalRawOccurrences = static_cast<int>(s1.rawBodies.size());

  auto prototypes = runStage2DedupAndChirality(s1.rawBodies);

  // Disambiguate identical CAD names on Left/Right chiral mirror pairs
  for (auto& proto : prototypes) {
    if (proto.isChiralMirrorMember && proto.mirrorPartnerPartId.has_value()) {
      for (auto& other : prototypes) {
        if (other.partId == *proto.mirrorPartnerPartId && proto.partName == other.partName) {
          proto.partName += (proto.chirality == "left") ? "_L" : "_R";
          other.partName += (other.chirality == "left") ? "_L" : "_R";
        }
      }
    }
  }

  for (const auto& proto : prototypes) {
    StepExtractedPartItemDto item;
    item.partId = proto.partId;
    item.partName = proto.partName;
    item.bomQuantity = proto.bomQuantity;
    item.bbox3DMm = proto.sig.canonicalBbox;

    const DualSkinAnalysisResult aag = runStage3DualSkinAag(proto.unifiedShape);
    item.classification = aag.classification;

    item.meta.sourceFormat = "step_3d";
    item.meta.sourceStepFileName = bundle.manifest.sourceFileName;
    item.meta.stepSolidId = proto.partId;
    item.meta.canonicalGeometryHash = proto.canonicalHash;
    item.meta.classification = aag.classification;
    item.meta.detectedThicknessMm = aag.detectedThicknessMm;
    item.meta.chirality = proto.chirality;
    item.meta.mirrorPartnerFileId = proto.mirrorPartnerPartId;
    item.meta.lockMirrorInNesting = request.hasDirectionalSurface;

    const std::string safeStem = proto.partId + "_" + sanitizeFileStem(proto.partName);

    if (aag.classification == "flat_sheet" || aag.classification == "folded_sheet") {
      Flat2DPartPattern flat = runStages4To7Unfold(proto, aag, request);
      if (flat.success) {
        runStage8MinimumObbAndDfm(flat, proto, aag, request);
      }

      if (flat.success && flat.flatWidthMm > 0.0 && flat.flatHeightMm > 0.0) {
        item.unfoldSuccess = true;
        item.flatWidthMm = flat.flatWidthMm;
        item.flatHeightMm = flat.flatHeightMm;

        item.meta.netAreaMm2 = flat.netAreaMm2;
        item.meta.partWeightKg = estimatePartWeightKg(
            flat.netAreaMm2, aag.detectedThicknessMm, request.densityKgPerDm3);
        item.meta.autoRippedSeamCount = flat.autoRippedSeamCount;
        item.meta.autoRippedLengthMm = flat.autoRippedLengthMm;
        item.meta.countersinkCount = flat.countersinkCount;
        item.meta.formingFeatureCount = flat.formingFeatureCount;
        item.meta.bendGroups = flat.bendGroups;
        item.meta.lockMirrorInNesting = flat.lockMirrorInNesting;
        item.meta.dfmWarnings = flat.dfmWarnings;

        int totalStrokes = 0;
        double maxSpan = 0.0;
        double maxTons = 0.0;
        for (const auto& bg : flat.bendGroups) {
          totalStrokes += bg.strokesCount;
          maxSpan = std::max(maxSpan, bg.spanLengthMm);
          maxTons = std::max(maxTons, bg.estimatedTonnage);
        }
        item.meta.effectiveBendStrokes = totalStrokes;
        item.meta.maxBendSpanMm = maxSpan;
        item.meta.maxRequiredTonnage = maxTons;

        // Reconcile flat_sheet vs folded_sheet after synthetic sharp/hem bends
        if (totalStrokes > 0 && item.classification == "flat_sheet") {
          item.classification = "folded_sheet";
          item.meta.classification = "folded_sheet";
        }

        const std::string annotName = safeStem + ".annotated.dxf";
        const std::string cleanName = safeStem + ".clean_cut.dxf";
        const std::string glbName = safeStem + ".preview.glb";

        bundle.files.push_back({annotName, false, exportFlatPatternDxf(flat, true), {}});
        bundle.files.push_back({cleanName, false, exportFlatPatternDxf(flat, false), {}});

        auto glbBytes = exportPartPreviewGlb(proto.unifiedShape, &flat);
        if (!glbBytes.empty()) {
          bundle.files.push_back({glbName, true, {}, std::move(glbBytes)});
          item.previewMeshGlbPath = glbName;
        }
        item.annotatedDxfPath = annotName;
        item.cleanCutDxfPath = cleanName;

        const std::string thumbUrl = renderIsometricSvgDataUrl(proto.unifiedShape, &flat);
        if (!thumbUrl.empty()) {
          item.meta.isometricThumbDataUrl = thumbUrl;
        }
      } else {
        item.unfoldSuccess = false;
        item.unfoldErrorMessage =
            flat.errorMessage.empty() ? "Không thể trải phẳng chi tiết kim loại tấm này." : flat.errorMessage;
        auto glbBytes = exportPartPreviewGlb(proto.unifiedShape, nullptr);
        if (!glbBytes.empty()) {
          const std::string glbName = safeStem + ".preview.glb";
          bundle.files.push_back({glbName, true, {}, std::move(glbBytes)});
          item.previewMeshGlbPath = glbName;
        }
        const std::string thumbUrl = renderIsometricSvgDataUrl(proto.unifiedShape, nullptr);
        if (!thumbUrl.empty()) {
          item.meta.isometricThumbDataUrl = thumbUrl;
        }
      }
    } else {
      item.unfoldSuccess = false;
      if (aag.classification == "freeform_non_developable") {
        item.unfoldErrorMessage = "Cần khuôn dập / Chưa trải tự động (v2)";
      } else if (aag.classification == "closed_tube_or_profile") {
        item.unfoldErrorMessage = "Ống / Hộp định hình khép kín (không thuộc phôi cắt tấm phẳng)";
      } else {
        item.unfoldErrorMessage = "Khối đặc / Vật tư cơ khí tiêu chuẩn (không phải kim loại tấm)";
      }

      auto glbBytes = exportPartPreviewGlb(proto.unifiedShape, nullptr);
      if (!glbBytes.empty()) {
        const std::string glbName = safeStem + ".preview.glb";
        bundle.files.push_back({glbName, true, {}, std::move(glbBytes)});
        item.previewMeshGlbPath = glbName;
      }
      const std::string thumbUrl = renderIsometricSvgDataUrl(proto.unifiedShape, nullptr);
      if (!thumbUrl.empty()) {
        item.meta.isometricThumbDataUrl = thumbUrl;
      }
    }

    bundle.manifest.uniqueParts.push_back(std::move(item));
  }

  const auto tEnd = std::chrono::steady_clock::now();
  bundle.manifest.elapsedMs = std::max<int64_t>(
      1, std::chrono::duration_cast<std::chrono::milliseconds>(tEnd - tStart).count());
  return bundle;
}

} // namespace

StepUnfoldMemoryBundle runShspPipelineFromMemory(
    const uint8_t* stepBytes,
    size_t stepLen,
    const StepUnfoldRequestDto& request) {
  const auto tStart = std::chrono::steady_clock::now();
  if (!stepBytes || stepLen == 0) {
    throw std::runtime_error("Empty STEP byte buffer.");
  }
  std::string stepStr(reinterpret_cast<const char*>(stepBytes), stepLen);
  std::istringstream iss(stepStr, std::ios::in | std::ios::binary);
  const Stage1Output s1 = runStage1ReadStream(iss, request.displayFileName);
  return executePipelineCore(s1, request, tStart);
}

StepUnfoldManifestDto runShspPipelineToDirectory(
    const StepUnfoldRequestDto& request,
    const std::string& outputDir) {
#ifdef SHSP_WASM_BUILD
  (void)request;
  (void)outputDir;
  throw std::runtime_error("Directory I/O pipeline is disabled in WASM build.");
#else
  const auto tStart = std::chrono::steady_clock::now();
  const Stage1Output s1 = runStage1ReadFile(request.stepFilePath);
  StepUnfoldMemoryBundle bundle = executePipelineCore(s1, request, tStart);

  namespace fs = std::filesystem;
  const fs::path outRoot = pathFromUtf8(outputDir);
  fs::create_directories(outRoot);

  // Persist generated artifacts and rewrite manifest paths to UTF-8 absolute output file paths
  std::unordered_map<std::string, std::string> writtenPaths;
  for (const auto& f : bundle.files) {
    const fs::path target = outRoot / pathFromUtf8(f.fileName);
    if (f.isBinary) {
      std::ofstream ofs(target, std::ios::binary);
      ofs.write(reinterpret_cast<const char*>(f.binaryContent.data()),
                static_cast<std::streamsize>(f.binaryContent.size()));
    } else {
      std::ofstream ofs(target, std::ios::binary);
      ofs.write(f.textContent.data(), static_cast<std::streamsize>(f.textContent.size()));
    }
    writtenPaths[f.fileName] = pathToUtf8(fs::absolute(target));
  }

  for (auto& part : bundle.manifest.uniqueParts) {
    if (part.annotatedDxfPath.has_value() && writtenPaths.count(*part.annotatedDxfPath)) {
      part.annotatedDxfPath = writtenPaths[*part.annotatedDxfPath];
    }
    if (part.cleanCutDxfPath.has_value() && writtenPaths.count(*part.cleanCutDxfPath)) {
      part.cleanCutDxfPath = writtenPaths[*part.cleanCutDxfPath];
    }
    if (part.previewMeshGlbPath.has_value() && writtenPaths.count(*part.previewMeshGlbPath)) {
      part.previewMeshGlbPath = writtenPaths[*part.previewMeshGlbPath];
    }
  }

  const fs::path manifestPath = outRoot / "manifest.json";
  const std::string manifestJson = serializeManifestJson(bundle.manifest);
  {
    std::ofstream mfs(manifestPath, std::ios::binary);
    mfs.write(manifestJson.data(), static_cast<std::streamsize>(manifestJson.size()));
  }

  return bundle.manifest;
#endif
}

} // namespace shsp

extern "C" {

char* shsp_unfold_memory_json(
    const uint8_t* step_bytes,
    size_t step_len,
    const char* request_json_utf8) {
  std::string outJson;
  try {
    const std::string reqStr = request_json_utf8 ? std::string(request_json_utf8) : "{}";
    const shsp::StepUnfoldRequestDto req = shsp::parseRequestJson(reqStr);
    const shsp::StepUnfoldMemoryBundle bundle =
        shsp::runShspPipelineFromMemory(step_bytes, step_len, req);
    outJson = shsp::serializeMemoryBundleJson(bundle);
  } catch (const std::exception& ex) {
    nlohmann::json err = {{"ok", false}, {"error", ex.what()}};
    outJson = err.dump();
  } catch (...) {
    nlohmann::json err = {{"ok", false}, {"error", "Unknown C++ OCCT exception in SHSP engine."}};
    outJson = err.dump();
  }

  char* buf = static_cast<char*>(std::malloc(outJson.size() + 1));
  if (!buf) return nullptr;
  std::memcpy(buf, outJson.c_str(), outJson.size() + 1);
  return buf;
}

void shsp_free_string(char* ptr) {
  if (ptr) {
    std::free(ptr);
  }
}

}
