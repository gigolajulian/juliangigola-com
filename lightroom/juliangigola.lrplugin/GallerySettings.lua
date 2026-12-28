--[[
  A client gallery's settings, as the plugin sends them to /api/proof.

  The watermark is on by default only for a gallery being created. A gallery
  that already exists on the site keeps what it has unless Julian ticks or
  unticks the box himself, so older galleries (made before the watermark)
  never get one by being opened, saved or published again (QA on #792).
]]

local M = {}

-- The site reads this price, and the 15 saved before 1.2.21, as untouched: the client's booking decides
-- (LIGHTROOM_PRICES in lib/proofs/proof-model.ts, change it there first).
M.DEFAULTS = { email = "", note = "", included = 10, price = 25, days = 14 }

--- The fields to send. `isNew`: no remote gallery yet. A nil watermark is left out of the table, so it is not sent.
function M.fields(cs, isNew)
  local out = {}
  for k, v in pairs(M.DEFAULTS) do
    local x = cs and cs[k]
    if x == nil then x = v end
    out[k] = x
  end
  out.watermark = cs and cs.watermark
  if out.watermark == nil and isNew then out.watermark = true end
  return out
end

--- A collection's type, "proof" or "delivery" (Julian 2026-12-07: one Client service, pick the type).
--  Everything in the old Client Delivery service is a delivery. Otherwise cs.kind decides; a collection
--  with none is a proof gallery (every gallery made before the type existed), unless it sits in a set:
--  only deliveries come in sets, one collection per model.
function M.kind(cs, oldDeliveryService, inSet)
  if oldDeliveryService then return "delivery" end
  local k = cs and cs.kind
  if k == "proof" or k == "delivery" then return k end
  return inSet and "delivery" or "proof"
end

--- Fill the settings dialog. The watermark box starts ticked only on a new gallery.
function M.fill(cs, isNew, inSet)
  for k, v in pairs(M.DEFAULTS) do if cs[k] == nil then cs[k] = v end end
  if cs.watermark == nil and isNew then cs.watermark = true end
  cs.kind = M.kind(cs, false, inSet)
end

return M
