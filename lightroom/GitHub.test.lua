-- Run from the repo root: uv run --with lupa python -c "import lupa; lupa.LuaRuntime().execute(open('lightroom/GitHub.test.lua').read())"
-- The website export pins every read and its commit to one head sha, so an /admin publish in between fails the export
-- instead of being overwritten.
package.path = "lightroom/juliangigola.lrplugin/?.lua;" .. package.path
local calls, head = {}, "aaa"
local function reply(url, method)
  calls[#calls + 1] = (method or "GET") .. " " .. url
  if url:find("/git/ref/heads/main$") then return '{"object":{"sha":"' .. head .. '"}}', { status = 200 } end
  if url:find("/git/commits/") and method == nil then return '{"tree":{"sha":"t0"}}', { status = 200 } end
  if url:find("/git/refs/heads/main$") then
    -- GitHub refuses a non-forced move when the new commit's parent is not the head.
    if head ~= "aaa" then return '{"message":"Update is not a fast forward"}', { status = 422 } end
    return "{}", { status = 200 }
  end
  if url:find("/contents/") then return "file", { status = 200 } end
  return '{"sha":"s1"}', { status = 201 }
end
function import(name)
  if name == "LrHttp" then
    return { get = function(url) return reply(url) end, post = function(url, _, _, method) return reply(url, method) end }
  end
  return { encodeBase64 = function(s) return s end }
end
local G = require "GitHub"

local sha = G.head("t")
assert(sha == "aaa")
G.read("t", "content/projects.json", sha)
assert(calls[#calls]:find("/contents/content/projects.json?ref=aaa", 1, true), calls[#calls])
G.read("t", "lightroom/Info.lua")
assert(calls[#calls]:find("?ref=main", 1, true), "reads without a sha stay on main")

-- The commit's parent is the sha passed in, not a fresh read of main.
calls = {}
G.commit("t", "m", { { path = "a", text = "x" } }, nil, sha)
assert(calls[1] == "GET https://api.github.com/repos/gigolajulian/juliangigola-com/git/commits/aaa", calls[1])

-- main moved after the reads: the ref update fails, with words Julian can act on.
head = "bbb"
local ok, err = pcall(G.commit, "t", "m", { { path = "a", text = "x" } }, nil, sha)
assert(not ok and err == "The site changed while exporting. Export again.", tostring(err))

print("GitHub: all cases pass")
