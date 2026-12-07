#pragma once

#ifndef SHSP_WASM_BUILD

#include <filesystem>
#include <string>

namespace shsp {

inline std::filesystem::path pathFromUtf8(const std::string& utf8Str) {
  const std::u8string u8(
      reinterpret_cast<const char8_t*>(utf8Str.data()),
      utf8Str.size());
  return std::filesystem::path(u8);
}

inline std::string pathToUtf8(const std::filesystem::path& p) {
  const std::u8string u8 = p.u8string();
  return std::string(reinterpret_cast<const char*>(u8.data()), u8.size());
}

} // namespace shsp

#endif
