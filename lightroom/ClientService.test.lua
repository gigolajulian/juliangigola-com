-- Run from the repo root: uv run --with lupa python -c "import lupa; lupa.LuaRuntime().execute(open('lightroom/ClientService.test.lua').read())"
-- The Client Galleries service with Lightroom and the site stubbed: deleting a proof gallery deletes it on the
-- site, deleting a delivery only drops its finals, and a type Lightroom will not give deletes nothing.
package.path = "lightroom/juliangigola.lrplugin/?.lua;" .. package.path
local logged = {}
local stub = setmetatable({}, { __index = function() return function() end end, __call = function(t) return t end })
stub.error = function(_, m) logged[#logged + 1] = m end -- LrLogger
stub.pcall = pcall -- LrTasks.pcall
import = function() return stub end
_PLUGIN = { id = "com.juliangigola.export" }

local calls, last, down = {}, nil, false
package.loaded.Image = {}
package.loaded.Site = {
  SITE = "https://juliangigola.com", API = "https://juliangigola.com/api/proof",
  enc = function(s) return tostring(s) end,
  send = function(method, query, fields)
    if down then error("GitHub said 500", 0) end
    calls[#calls + 1] = method .. " " .. (query or ""); last = fields
  end,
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

-- Custom Order: after a publish the gallery's order goes to the site in one PATCH; a delivery sends nothing.
local function service(...)
  local cols = { ... }
  return { getChildCollections = function() return cols end, getChildCollectionSets = function() return {} end }
end
local function named(kind, name, remote)
  local c = collection(kind)
  c.getName = function() return name end
  c.getRemoteId = function() return remote end
  return c
end
calls = {}
P.imposeSortOrderOnPublishedCollection({}, { remoteId = "g1", publishedCollectionInfo = { name = "Yves" },
  publishService = service(named("delivery", "Yves delivery", "g1"), named("proof", "Yves", "g1")) }, { "3", 1, "2" })
assert(#calls == 1 and calls[1] == "PATCH " and last.token == "g1", "one PATCH for the proof gallery")
assert(table.concat(last.positions, ",") == "3,1,2" and type(last.positions[2]) == "string", "ids in Lightroom's order, as strings")
calls = {}
P.imposeSortOrderOnPublishedCollection({}, { remoteId = "g1", publishedCollectionInfo = { name = "Yves delivery" },
  publishService = service(named("delivery", "Yves delivery", "g1"), named("proof", "Yves", "g1")) }, { "3" })
assert(#calls == 0, "a delivery keeps shot order")

-- Lightroom hands the token as remoteCollectionId in this callback; reading only remoteId sent no order at all (YVES, rev 18).
calls = {}
P.imposeSortOrderOnPublishedCollection({}, { remoteCollectionId = "g1", publishedCollectionInfo = { name = "Yves" },
  publishService = service(named("delivery", "Yves delivery", "g1"), named("proof", "Yves", "g1")) }, { "2", "1" })
assert(#calls == 1 and last.token == "g1" and table.concat(last.positions, ",") == "2,1", "order sent with remoteCollectionId")
-- A failed PATCH never fails the publish, and lands in the log.
down, calls = true, {}
P.imposeSortOrderOnPublishedCollection({}, { remoteCollectionId = "g1", publishedCollectionInfo = { name = "Yves" },
  publishService = service(named("proof", "Yves", "g1")) }, { "1" })
assert(logged[1] == "order not saved: GitHub said 500", tostring(logged[1]))
down = false

print("ClientService: all cases pass")
