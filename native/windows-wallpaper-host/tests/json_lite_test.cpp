// Native (Linux/any OS) unit test for json_lite.h. Prints PASS/FAIL per check.
#include "../src/json_lite.h"
#include <cstdio>

static int g_fail = 0, g_total = 0;
#define CHECK(name, cond) do { ++g_total; if (cond) std::printf("PASS %s\n", name); else { ++g_fail; std::printf("FAIL %s (line %d)\n", name, __LINE__); } } while (0)

static bool parse(const std::string& s, jl::Object& o) { std::string e; return jl::parse_object(s, o, e); }

int main() {
  jl::Object o; std::string s; double d; bool b;

  CHECK("basic", parse("{\"cmd\":\"attach\",\"id\":7,\"x\":-1920,\"ok\":true}", o) &&
        jl::get_string(o, "cmd", s) && s == "attach" && jl::get_number(o, "id", d) && d == 7 &&
        jl::get_number(o, "x", d) && d == -1920 && jl::get_bool(o, "ok", b) && b);
  CHECK("empty object", parse("  {}  ", o) && o.empty());
  CHECK("whitespace", parse(" {\t\"a\" :\r\n 1 , \"b\" : \"c\" } \n", o) && o.size() == 2);
  CHECK("windows path escapes", parse("{\"path\":\"C:\\\\Users\\\\me\\\\wall paper.jpg\"}", o) &&
        jl::get_string(o, "path", s) && s == "C:\\Users\\me\\wall paper.jpg");
  CHECK("escapes", parse("{\"s\":\"a\\\"b\\/c\\n\\t\\b\\f\\r\"}", o) && jl::get_string(o, "s", s) && s == "a\"b/c\n\t\b\f\r");
  CHECK("unicode bmp", parse("{\"s\":\"\\u00e9\\u4e2d\"}", o) && jl::get_string(o, "s", s) && s == "\xC3\xA9\xE4\xB8\xAD");
  CHECK("unicode surrogate pair", parse("{\"s\":\"\\ud83d\\ude00\"}", o) && jl::get_string(o, "s", s) && s == "\xF0\x9F\x98\x80");
  CHECK("raw utf8 passthrough", parse("{\"s\":\"\xC3\xA9\"}", o) && jl::get_string(o, "s", s) && s == "\xC3\xA9");
  CHECK("numbers", parse("{\"a\":1.5,\"b\":-0,\"c\":1e3,\"d\":2E-2}", o) &&
        jl::get_number(o, "a", d) && d == 1.5 && jl::get_number(o, "c", d) && d == 1000 && jl::get_number(o, "d", d) && d > 0.0199 && d < 0.0201);
  CHECK("null value", parse("{\"a\":null}", o) && o["a"].type == jl::Type::Null);
  CHECK("nested skipped", parse("{\"a\":{\"x\":[1,2,{\"y\":\"z\"}],\"q\":null},\"b\":[],\"cmd\":\"query\"}", o) &&
        jl::get_string(o, "cmd", s) && s == "query" && o.find("a") != o.end());
  CHECK("duplicate key last wins", parse("{\"a\":1,\"a\":2}", o) && jl::get_number(o, "a", d) && d == 2);
  CHECK("type mismatch getters", parse("{\"a\":\"1\"}", o) && !jl::get_number(o, "a", d) && !jl::get_bool(o, "a", b) && !jl::get_string(o, "zz", s));

  const char* bad[] = {
    "", "   ", "[]", "null", "{", "{\"a\"", "{\"a\":", "{\"a\":1", "{\"a\":1,}", "{\"a\" 1}", "{a:1}",
    "{\"a\":01}", "{\"a\":1.}", "{\"a\":-}", "{\"a\":1e}", "{\"a\":tru}", "{\"a\":\"x}", "{\"a\":\"\\q\"}",
    "{\"a\":\"\\u12\"}", "{\"a\":\"\\ud83d\"}", "{\"a\":\"\\ude00\"}", "{\"a\":\"\\ud83d\\u0041\"}",
    "{\"a\":\"line\nbreak\"}", "{} {}", "{}x", "{\"a\":[1,}", "{\"a\":[1 2]}", "{\"a\":{\"b\":}}",
  };
  for (const char* t : bad) {
    std::string name = std::string("reject: ") + t;
    for (auto& c : name) if (c == '\n') c = '~';
    CHECK(name.c_str(), !parse(t, o));
  }
  std::string deep(100, '['); deep = "{\"a\":" + deep;
  CHECK("reject too deep", !parse(deep, o));

  CHECK("escape basic", jl::escape("a\"b\\c") == "\"a\\\"b\\\\c\"");
  CHECK("escape control", jl::escape(std::string("\n\r\t\x01\x1f")) == "\"\\n\\r\\t\\u0001\\u001f\"");
  CHECK("escape utf8 untouched", jl::escape("\xC3\xA9") == "\"\xC3\xA9\"");
  jl::Obj w; w.num("id", 3).boolean("ok", true).str("path", "C:\\a\\b").raw("arr", jl::array_of_strings({"1", "x\"y"}));
  CHECK("writer", w.build() == "{\"id\":3,\"ok\":true,\"path\":\"C:\\\\a\\\\b\",\"arr\":[\"1\",\"x\\\"y\"]}");
  jl::Obj e; CHECK("writer empty", e.build() == "{}");
  jl::Obj m; m.num("a", 1); jl::Obj m2; m2.num("b", 2); m.merge(m2); jl::Obj z; m.merge(z);
  CHECK("writer merge", m.build() == "{\"a\":1,\"b\":2}");
  CHECK("array_raw", jl::array_raw({}) == "[]" && jl::array_raw({"{}", "{}"}) == "[{},{}]");
  // round trip
  jl::Object rt; std::string path = "C:\\Users\\\xC3\xA9\\\"q\".png";
  jl::Obj r; r.str("path", path);
  CHECK("roundtrip", parse(r.build(), rt) && jl::get_string(rt, "path", s) && s == path);

  std::printf("%s: %d/%d checks passed\n", g_fail ? "FAIL" : "PASS", g_total - g_fail, g_total);
  return g_fail ? 1 : 0;
}
