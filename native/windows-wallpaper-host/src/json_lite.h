// json_lite.h - tiny dependency-free JSON helper for the ASCII LIVE wallpaper host.
//
// READ side : parses ONE JSON object per call. Top-level members with string /
//             number / bool / null values are stored; nested objects/arrays are
//             validated and skipped (commands are flat).
// WRITE side: Obj builder producing a single-line JSON object, with correct
//             string escaping (backslashes, quotes, control chars).
//
// Pure standard C++17; no Windows headers, so it is unit-testable on Linux.
#pragma once
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <map>
#include <string>
#include <vector>

namespace jl {

enum class Type { Null, Bool, Number, String };

struct Value {
  Type type = Type::Null;
  bool b = false;
  double num = 0;
  std::string str;  // UTF-8
};
using Object = std::map<std::string, Value>;

namespace detail {

inline void append_utf8(std::string& out, uint32_t cp) {
  if (cp < 0x80) {
    out += static_cast<char>(cp);
  } else if (cp < 0x800) {
    out += static_cast<char>(0xC0 | (cp >> 6));
    out += static_cast<char>(0x80 | (cp & 0x3F));
  } else if (cp < 0x10000) {
    out += static_cast<char>(0xE0 | (cp >> 12));
    out += static_cast<char>(0x80 | ((cp >> 6) & 0x3F));
    out += static_cast<char>(0x80 | (cp & 0x3F));
  } else {
    out += static_cast<char>(0xF0 | (cp >> 18));
    out += static_cast<char>(0x80 | ((cp >> 12) & 0x3F));
    out += static_cast<char>(0x80 | ((cp >> 6) & 0x3F));
    out += static_cast<char>(0x80 | (cp & 0x3F));
  }
}

struct Parser {
  const char* p;
  const char* end;
  std::string err;

  bool fail(const char* m) {
    if (err.empty()) err = m;
    return false;
  }
  void ws() {
    while (p < end && (*p == ' ' || *p == '\t' || *p == '\r' || *p == '\n')) ++p;
  }
  bool hex4(uint32_t& v) {
    if (end - p < 4) return fail("truncated \\u escape");
    v = 0;
    for (int i = 0; i < 4; ++i) {
      char c = *p++;
      v <<= 4;
      if (c >= '0' && c <= '9') v |= static_cast<uint32_t>(c - '0');
      else if (c >= 'a' && c <= 'f') v |= static_cast<uint32_t>(c - 'a' + 10);
      else if (c >= 'A' && c <= 'F') v |= static_cast<uint32_t>(c - 'A' + 10);
      else return fail("bad hex digit in \\u escape");
    }
    return true;
  }
  bool string(std::string& out) {
    if (p >= end || *p != '"') return fail("expected string");
    ++p;
    out.clear();
    while (true) {
      if (p >= end) return fail("unterminated string");
      unsigned char c = static_cast<unsigned char>(*p++);
      if (c == '"') return true;
      if (c < 0x20) return fail("control character in string");
      if (c != '\\') {
        out += static_cast<char>(c);
        continue;
      }
      if (p >= end) return fail("unterminated escape");
      char e = *p++;
      switch (e) {
        case '"': out += '"'; break;
        case '\\': out += '\\'; break;
        case '/': out += '/'; break;
        case 'b': out += '\b'; break;
        case 'f': out += '\f'; break;
        case 'n': out += '\n'; break;
        case 'r': out += '\r'; break;
        case 't': out += '\t'; break;
        case 'u': {
          uint32_t cp;
          if (!hex4(cp)) return false;
          if (cp >= 0xD800 && cp <= 0xDBFF) {
            if (end - p < 2 || p[0] != '\\' || p[1] != 'u') return fail("lone high surrogate");
            p += 2;
            uint32_t lo;
            if (!hex4(lo)) return false;
            if (lo < 0xDC00 || lo > 0xDFFF) return fail("bad low surrogate");
            cp = 0x10000 + ((cp - 0xD800) << 10) + (lo - 0xDC00);
          } else if (cp >= 0xDC00 && cp <= 0xDFFF) {
            return fail("lone low surrogate");
          }
          append_utf8(out, cp);
          break;
        }
        default: return fail("bad escape");
      }
    }
  }
  bool literal(const char* lit) {
    const char* q = lit;
    const char* s = p;
    while (*q) {
      if (s >= end || *s != *q) return fail("bad literal");
      ++s;
      ++q;
    }
    p = s;
    return true;
  }
  bool number(double& out) {
    const char* s = p;
    if (p < end && *p == '-') ++p;
    if (p >= end) return fail("bad number");
    if (*p == '0') {
      ++p;
    } else if (*p >= '1' && *p <= '9') {
      while (p < end && *p >= '0' && *p <= '9') ++p;
    } else {
      return fail("bad number");
    }
    if (p < end && *p == '.') {
      ++p;
      if (p >= end || *p < '0' || *p > '9') return fail("bad number fraction");
      while (p < end && *p >= '0' && *p <= '9') ++p;
    }
    if (p < end && (*p == 'e' || *p == 'E')) {
      ++p;
      if (p < end && (*p == '+' || *p == '-')) ++p;
      if (p >= end || *p < '0' || *p > '9') return fail("bad number exponent");
      while (p < end && *p >= '0' && *p <= '9') ++p;
    }
    std::string tmp(s, p);
    out = std::strtod(tmp.c_str(), nullptr);
    return true;
  }
  // Parses any value. If out != nullptr and the value is scalar, stores it.
  bool value(Value* out, int depth) {
    if (depth > 32) return fail("nesting too deep");
    ws();
    if (p >= end) return fail("unexpected end");
    char c = *p;
    if (c == '"') {
      std::string s;
      if (!string(s)) return false;
      if (out) { out->type = Type::String; out->str = std::move(s); }
      return true;
    }
    if (c == '{') {
      ++p;
      ws();
      if (p < end && *p == '}') { ++p; return true; }
      while (true) {
        ws();
        std::string k;
        if (!string(k)) return false;
        ws();
        if (p >= end || *p != ':') return fail("expected ':'");
        ++p;
        if (!value(nullptr, depth + 1)) return false;
        ws();
        if (p < end && *p == ',') { ++p; continue; }
        if (p < end && *p == '}') { ++p; return true; }
        return fail("expected ',' or '}'");
      }
    }
    if (c == '[') {
      ++p;
      ws();
      if (p < end && *p == ']') { ++p; return true; }
      while (true) {
        if (!value(nullptr, depth + 1)) return false;
        ws();
        if (p < end && *p == ',') { ++p; continue; }
        if (p < end && *p == ']') { ++p; return true; }
        return fail("expected ',' or ']'");
      }
    }
    if (c == 't') { if (!literal("true")) return false; if (out) { out->type = Type::Bool; out->b = true; } return true; }
    if (c == 'f') { if (!literal("false")) return false; if (out) { out->type = Type::Bool; out->b = false; } return true; }
    if (c == 'n') { if (!literal("null")) return false; if (out) out->type = Type::Null; return true; }
    double d;
    if (!number(d)) return false;
    if (out) { out->type = Type::Number; out->num = d; }
    return true;
  }
};

}  // namespace detail

// Parses `text` as exactly one JSON object (trailing whitespace allowed,
// trailing garbage rejected). Returns false and sets err on failure.
inline bool parse_object(const std::string& text, Object& out, std::string& err) {
  out.clear();
  detail::Parser ps{text.data(), text.data() + text.size(), {}};
  ps.ws();
  if (ps.p >= ps.end || *ps.p != '{') { err = "expected JSON object"; return false; }
  ++ps.p;
  ps.ws();
  if (ps.p < ps.end && *ps.p == '}') {
    ++ps.p;
  } else {
    while (true) {
      ps.ws();
      std::string k;
      if (!ps.string(k)) { err = ps.err; return false; }
      ps.ws();
      if (ps.p >= ps.end || *ps.p != ':') { err = "expected ':'"; return false; }
      ++ps.p;
      Value v;
      if (!ps.value(&v, 1)) { err = ps.err; return false; }
      out[k] = std::move(v);  // later duplicate keys win
      ps.ws();
      if (ps.p < ps.end && *ps.p == ',') { ++ps.p; continue; }
      if (ps.p < ps.end && *ps.p == '}') { ++ps.p; break; }
      err = "expected ',' or '}'";
      return false;
    }
  }
  ps.ws();
  if (ps.p != ps.end) { err = "trailing characters after object"; return false; }
  return true;
}

inline bool get_string(const Object& o, const char* key, std::string& out) {
  auto it = o.find(key);
  if (it == o.end() || it->second.type != Type::String) return false;
  out = it->second.str;
  return true;
}
inline bool get_number(const Object& o, const char* key, double& out) {
  auto it = o.find(key);
  if (it == o.end() || it->second.type != Type::Number) return false;
  out = it->second.num;
  return true;
}
inline bool get_bool(const Object& o, const char* key, bool& out) {
  auto it = o.find(key);
  if (it == o.end() || it->second.type != Type::Bool) return false;
  out = it->second.b;
  return true;
}

// ---- writer ---------------------------------------------------------------

inline std::string escape(const std::string& s) {
  std::string o;
  o.reserve(s.size() + 2);
  o += '"';
  for (unsigned char c : s) {
    switch (c) {
      case '"': o += "\\\""; break;
      case '\\': o += "\\\\"; break;
      case '\b': o += "\\b"; break;
      case '\f': o += "\\f"; break;
      case '\n': o += "\\n"; break;
      case '\r': o += "\\r"; break;
      case '\t': o += "\\t"; break;
      default:
        if (c < 0x20) {
          char buf[8];
          std::snprintf(buf, sizeof buf, "\\u%04x", c);
          o += buf;
        } else {
          o += static_cast<char>(c);
        }
    }
  }
  o += '"';
  return o;
}

// Raw JSON array from already-serialized elements.
inline std::string array_raw(const std::vector<std::string>& elems) {
  std::string o = "[";
  for (size_t i = 0; i < elems.size(); ++i) {
    if (i) o += ',';
    o += elems[i];
  }
  o += ']';
  return o;
}
inline std::string array_of_strings(const std::vector<std::string>& v) {
  std::vector<std::string> e;
  e.reserve(v.size());
  for (auto& s : v) e.push_back(escape(s));
  return array_raw(e);
}

class Obj {
 public:
  Obj& str(const char* k, const std::string& v) { return raw(k, escape(v)); }
  Obj& num(const char* k, int64_t v) { return raw(k, std::to_string(v)); }
  Obj& boolean(const char* k, bool v) { return raw(k, v ? "true" : "false"); }
  Obj& raw(const char* k, const std::string& json) {
    if (!body_.empty()) body_ += ',';
    body_ += escape(k);
    body_ += ':';
    body_ += json;
    return *this;
  }
  // Appends all members of another Obj.
  Obj& merge(const Obj& other) {
    if (other.body_.empty()) return *this;
    if (!body_.empty()) body_ += ',';
    body_ += other.body_;
    return *this;
  }
  std::string build() const { return "{" + body_ + "}"; }

 private:
  std::string body_;
};

}  // namespace jl
