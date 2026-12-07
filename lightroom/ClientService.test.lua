-- Run from the repo root: uv run --with lupa python -c "import lupa; lupa.LuaRuntime().execute(open('lightroom/ClientService.test.lua').read())"
-- The Client Galleries service with Lightroom and the site stubbed: deleting a proof gallery deletes it on the
-- site, deleting a delivery only drops its finals, and a type Lightroom will not give deletes nothing.
package.path = "lightroom/juliangigola.lrplugin/?.lua;" .. package.path
local stub = setmetatable({}, { __index = function() return function() end end })
import = function() return stub end
_PLUGIN = { id = "com.juliangigola.export" }

local calls = {}
package.loaded.LrTasks = nil
package.loaded.Image = {}
package.loaded.Site = {
  SITE = "https://juliangigola.com", API = "https://juliangigola.com/api/proof",
  enc = function(s) return tostring(s) end,
  send = function(method, query) calls[#calls + 1] = method .. " " .. (query or "") end,
  isProofs = function() return true end,
  kindOf = function(pc) return pc.kind end,
}
local P = require "ProofsServiceProvider"

local function collection(kind, ids)
  local pps = {}
  for i, id in ipairs(ids or {}) do pps[i] = { getRemoteId = function() return id end } end
  return { kind = kind, type = function() return "LrPublishedCollection" end, getPublishedPhotos = function() return pps end }
end

calls = {}
P.deletePublishedCollection({}, { remoteId = "g1", publishedCollection = collection("proof") })
assert(#calls == 1 and calls[1] == "DELETE ?token=g1", "a proof gallery is deleted on the site")

calls = {}
P.deletePublishedCollection({}, { remoteId = "g1", publishedCollection = collection("delivery", { "7", "9" }) })
assert(#calls == 1 and calls[1]:find("final=1", 1, true) and calls[1]:find("ids=7,9", 1, true), "a delivery drops only its finals: " .. tostring(calls[1]))

calls = {}
P.deletePublishedCollection({}, { remoteId = "g1", publishedCollection = collection(nil) })
assert(#calls == 0, "no type: nothing deleted")
P.deletePublishedCollection({}, { remoteId = "g1" })
assert(#calls == 0, "no collection: nothing deleted")
local set = collection("proof")
set.type = function() return "LrPublishedCollectionSet" end
P.deletePublishedCollection({}, { remoteId = "g1", publishedCollection = set })
assert(#calls == 0, "a set: nothing deleted")

print("ClientService: all cases pass")
