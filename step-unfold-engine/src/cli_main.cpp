#include "shsp_pipeline.hpp"
#include "shsp_stages.hpp"
#include "shsp_utf8_fs.hpp"

#include <nlohmann/json.hpp>

#ifdef _WIN32
#include <windows.h>
#include <shellapi.h>
#endif

#include <fstream>
#include <iostream>
#include <sstream>
#include <string>
#include <vector>

namespace {

std::vector<std::string> collectUtf8Args(int argc, char* argv[]) {
#ifdef _WIN32
  int wargc = 0;
  LPWSTR* wargv = CommandLineToArgvW(GetCommandLineW(), &wargc);
  if (wargv && wargc > 0) {
    std::vector<std::string> out;
    out.reserve(static_cast<size_t>(wargc));
    for (int i = 0; i < wargc; ++i) {
      out.push_back(wargv[i] ? shsp::pathToUtf8(std::filesystem::path(wargv[i])) : std::string{});
    }
    LocalFree(wargv);
    return out;
  }
#endif
  std::vector<std::string> fallback;
  fallback.reserve(static_cast<size_t>(argc));
  for (int i = 0; i < argc; ++i) {
    fallback.emplace_back(argv[i] ? argv[i] : "");
  }
  return fallback;
}

} // namespace

int main(int argc, char* argv[]) {
  const std::vector<std::string> args = collectUtf8Args(argc, argv);
  std::string requestJsonPath;
  std::string outputDirPath;

  for (size_t i = 1; i < args.size(); ++i) {
    const std::string& arg = args[i];
    if (arg == "--version" || arg == "-v") {
      std::cout << "smartcut-step-unfold 1.0.0 (SHSP C++20 / OpenCASCADE + Clipper2)\n";
      return 0;
    }
    if (arg == "--request" && i + 1 < args.size()) {
      requestJsonPath = args[++i];
    } else if (arg == "--output-dir" && i + 1 < args.size()) {
      outputDirPath = args[++i];
    }
  }

  if (requestJsonPath.empty() || outputDirPath.empty()) {
    std::cerr << "Usage: smartcut-step-unfold --request <request.json> --output-dir <dir>\n";
    return 2;
  }

  try {
    std::ifstream ifs(shsp::pathFromUtf8(requestJsonPath), std::ios::binary);
    if (!ifs.is_open()) {
      std::cerr << "Failed to open request JSON: " << requestJsonPath << "\n";
      return 3;
    }
    std::ostringstream ss;
    ss << ifs.rdbuf();
    const shsp::StepUnfoldRequestDto req = shsp::parseRequestJson(ss.str());
    if (req.stepFilePath.empty()) {
      std::cerr << "Missing stepFilePath in StepUnfoldRequest JSON.\n";
      return 4;
    }

    const shsp::StepUnfoldManifestDto manifest =
        shsp::runShspPipelineToDirectory(req, outputDirPath);
    std::cout << shsp::serializeManifestJson(manifest) << "\n";
    return 0;
  } catch (const std::exception& ex) {
    nlohmann::json err = {{"ok", false}, {"error", ex.what()}};
    std::cerr << err.dump() << "\n";
    return 1;
  } catch (...) {
    nlohmann::json err = {{"ok", false}, {"error", "Unhandled OCCT kernel error"}};
    std::cerr << err.dump() << "\n";
    return 1;
  }
}
