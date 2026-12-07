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

-- A new project may not take a page's address: projectRedirects in next.config.ts would send /about to /portfolio/about.
local disc = site.disciplines[1].slug
for _, name in ipairs({ "About", "Contact", "Book", "Legal", "BTS", "Headshots", "Portfolio", "Admin" }) do
  assert(not M.checkNew(site, work, name, disc), name .. " should be refused")
end
assert(M.checkNew(site, work, "Night Garage Test", disc) == "night-garage-test")
-- Nor an address /admin renamed away from: its old files are still under public/work/<old>/.
local renamed = M.site({ slugs = { ["old-name"] = "new-name" } }, work)
assert(not M.checkNew(renamed, work, "Old Name", disc), "a renamed project's old slug should be refused")

-- RESERVED covers every folder in app/ and every booking page, so a new route cannot slip past it.
local reserved = {}
for _, s in ipairs(M.RESERVED) do reserved[s] = true end
local routes, folders = assert(io.popen("git ls-tree -d --name-only HEAD:app")), 0
for dir in routes:lines() do
  folders = folders + 1
  -- A slug never holds a dot, so canvas.json and picks.json are safe.
  if not dir:find("^[%[(_]") and not dir:find(".", 1, true) then assert(reserved[dir], "app/" .. dir .. " is missing from Manifest.RESERVED") end
end
routes:close()
assert(folders > 10, "git ls-tree listed " .. folders .. " folders in app/")
local slugs = assert(io.open("lib/booking/slugs.ts", "rb")):read("*a")
for s in slugs:match("BOOKING_SLUGS = (%b[])"):gmatch('"([^"]+)"') do
  assert(reserved[s], s .. " (lib/booking/slugs.ts) is missing from Manifest.RESERVED")
end

print(("Manifest: all cases pass, %d disciplines, %d projects"):format(#site.disciplines, #site.projects))
