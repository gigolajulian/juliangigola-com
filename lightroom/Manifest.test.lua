-- Run from the repo root: uv run --with lupa python -c "import lupa; lupa.LuaRuntime().execute(open('lightroom/Manifest.test.lua').read())"
-- The website export reads lib/work/work-data.ts, a Prettier-formatted JS literal, not JSON.
package.path = "lightroom/juliangigola.lrplugin/?.lua;" .. package.path
local Json = require "Json"
local M = require "Manifest"

-- Bare keys quoted, trailing commas and comments dropped, strings untouched (", word:" and "//" in copy stay).
local t = Json.decode(M.jsToJson([[
[
  // a comment, with: a colon
  { slug: "a", alt: "red, blue: green // not a comment", n: 2, ok: true, x: null, },
  { $k: "it's \"quoted\"", list: [1, 2,], },
]
]]))
assert(#t == 2 and t[1].slug == "a" and t[1].alt == "red, blue: green // not a comment" and t[1].n == 2 and t[1].ok == true)
assert(t[2]["$k"] == 'it\'s "quoted"' and #t[2].list == 2)
-- Already-JSON text passes through unchanged.
assert(M.jsToJson('[{"a": "b, c: d"}]') == '[{"a": "b, c: d"}]')

-- The real file: every discipline and project reads (the Discipline menu showed only Editorial when this failed).
local f = assert(io.open("lib/work/work-data.ts", "rb"))
local work = f:read("*a")
f:close()
local site = M.site({}, work)
assert(#site.disciplines > 5, "disciplines: " .. #site.disciplines)
assert(#site.projects > 50, "projects: " .. #site.projects)
assert(M.findProject(site, "lost-relic"), "lost-relic missing")

print(("Manifest: all cases pass, %d disciplines, %d projects"):format(#site.disciplines, #site.projects))
