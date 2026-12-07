-- Run from the repo root: uv run --with lupa python -c "import lupa; lupa.LuaRuntime().execute(open('lightroom/GallerySettings.test.lua').read())"
package.path = "lightroom/juliangigola.lrplugin/?.lua;" .. package.path
local G = require "GallerySettings"

-- A new gallery is watermarked unless Julian unticks it.
assert(G.fields({}, true).watermark == true)
assert(G.fields(nil, true).watermark == true)
assert(G.fields({ watermark = false }, true).watermark == false)

-- An existing gallery that never had the setting sends no watermark at all (QA on #792: Jenin's and older galleries).
local old = G.fields({ email = "a@b.c" }, false)
assert(old.watermark == nil, "existing gallery must not send a watermark it never had")
assert(old.email == "a@b.c" and old.included == 10)
-- Ticked or unticked by hand, it is sent.
assert(G.fields({ watermark = true }, false).watermark == true)
assert(G.fields({ watermark = false }, false).watermark == false)

-- Opening the settings of an existing gallery writes no watermark; a new one starts ticked.
local cs = {}
G.fill(cs, false)
assert(cs.watermark == nil and cs.days == 14)
local fresh = {}
G.fill(fresh, true)
assert(fresh.watermark == true)

-- The type: every gallery made before it existed stays a proof gallery; the old Client Delivery service is all deliveries.
assert(G.kind(nil, false, false) == "proof")
assert(G.kind({ email = "a@b.c" }, false, false) == "proof", "an old proof gallery must stay a proof gallery")
assert(G.kind({ kind = "delivery" }, false, false) == "delivery")
assert(G.kind({ kind = "proof" }, true, false) == "delivery", "the old delivery service is deliveries whatever the settings say")
assert(G.kind({}, true, false) == "delivery")
-- Only deliveries come in sets (one collection per model).
assert(G.kind({}, false, true) == "delivery")
assert(G.kind({ kind = "proof" }, false, true) == "proof")
assert(G.kind({ kind = "junk" }, false, false) == "proof")
-- The dialog starts on the type the collection already is.
local k1 = {}
G.fill(k1, true, false)
assert(k1.kind == "proof")
local k2 = { kind = "delivery" }
G.fill(k2, false, false)
assert(k2.kind == "delivery" and k2.email == "")
local k3 = {}
G.fill(k3, true, true)
assert(k3.kind == "delivery")

print("GallerySettings: all cases pass")
