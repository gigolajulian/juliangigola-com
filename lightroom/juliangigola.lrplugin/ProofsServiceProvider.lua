--[[
  Publish Services > Client Galleries: proof galleries and deliveries in one
  service (Julian 2026-12-07). Each collection's Edit Settings has a Type:

  Proof gallery: one private client gallery at juliangigola.com/proof/<token>.
  Publish uploads ~2000px watermarked JPEGs, one at a time. Nothing is mailed
  from here: the gallery waits in /admin Leads until Julian hits Send.

  Delivery: the finished photos, handed to DeliveryServiceProvider.lua, which
  renders them full size itself (this service's own render is the proof size).

  A collection with no type is a proof gallery, so every gallery published
  before the merge carries on as it was. The old Client Delivery service
  (DeliveryServiceProvider.lua, ".3") stays for deliveries published before.

  Library > Plug-in Extras > Sync with proof (or Publish again) mirrors the
  client's selects, sent or not: the Pick flag and a Purple label on each
  selected frame, and a "<gallery> selects" collection under Client selects.
  A frame the client unpicks loses both and leaves that collection. Their
  notes land in Comments on Publish or right-click > Refresh Comments.

  Light on purpose (Lightroom must never lag): one JSON call per refresh,
  catalog writes batched in one write, no catalog scans.
]]

local LrHttp = import "LrHttp"
local LrView = import "LrView"
local LrDialogs = import "LrDialogs"
local LrFileUtils = import "LrFileUtils"
local LrApplication = import "LrApplication"
local LrDate = import "LrDate"
local LrTasks = import "LrTasks"
-- Documents/LrClassicLogs/juliangigola.log: print() goes nowhere in Lightroom.
local log = (import "LrLogger")("juliangigola")
log:enable("logfile")

local Image = require "Image"
local Site = require "Site"
local Delivery = require "DeliveryServiceProvider"

local bind = LrView.bind
local share = LrView.share

local SITE, API = Site.SITE, Site.API
local headers, enc, send, fetch = Site.headers, Site.enc, Site.send, Site.fetch
local check = Site.check
local LABEL = "purple"

local provider = {}

provider.supportsIncrementalPublish = "only"
provider.small_icon = "icon.png"
provider.hideSections = { "exportLocation", "fileNaming", "video" }
provider.allowFileFormats = { "JPEG" }
provider.allowColorSpaces = { "sRGB" }
provider.hidePrintResolution = true
provider.canExportVideo = false
provider.titleForPublishedCollection = "Gallery"
provider.titleForPublishedCollection_standalone = "Gallery"
provider.titleForGoToPublishedCollection = "Open gallery"
provider.titleForGoToPublishedPhoto = "disable"
provider.disableRenamePublishedCollection = false
provider.canAddCommentsToService = function() return false end
provider.titleForPhotoRating = "Selected"
-- Custom Order: drag the frames in a proof gallery and the client sees that order (imposeSortOrderOnPublishedCollection).
provider.supportsCustomSortOrder = true
-- Proofs carry pixels and a file name only: labels, flags and other metadata (the client's picks
-- included) never mark a frame for re-publish. Develop edits still do.
function provider.metadataThatTriggersRepublish()
  return { default = false }
end

provider.exportPresetFields = {}

--- Proof size: 2000px long edge, never enlarged, sRGB, quality 80. The
--  watermark section stays open so Julian picks his wordmark watermark.
function provider.updateExportSettings(s)
  s.LR_format = "JPEG"
  s.LR_jpeg_quality = 0.8
  s.LR_jpeg_useLimitSize = false
  s.LR_export_colorSpace = "sRGB"
  s.LR_size_doConstrain = true
  s.LR_size_doNotEnlarge = true
  s.LR_size_resizeType = "longEdge"
  s.LR_size_maxWidth = 2000
  s.LR_size_maxHeight = 2000
  s.LR_size_units = "pixels"
  s.LR_embeddedMetadataOption = "copyrightOnly"
  s.LR_removeLocationMetadata = true
  s.LR_removeFaceMetadata = true
end

-- ── collection settings ───────────────────────────────────────────

local GallerySettings = require "GallerySettings"
local LrBinding = import "LrBinding"

function provider.getCollectionBehaviorInfo()
  return {
    defaultCollectionName = "Client gallery",
    defaultCollectionCanBeDeleted = true,
    canAddCollection = true,
    -- One level: a set is a delivery split into models ("Deliver collection set").
    maxCollectionSetDepth = 1,
  }
end

--- "proof" or "delivery" for a collection of this service (GallerySettings.kind).
local function kindOf(pc)
  return pc and Site.kindOf(pc)
end

function provider.viewForCollectionSettings(f, publishSettings, info)
  local cs = info.collectionSettings
  local pc = info.publishedCollection
  local remote = pc and pc:getRemoteId()
  GallerySettings.fill(cs, not remote, info.parents and #info.parents > 0 or (pc and pc:getParent() ~= nil))
  local label = function(t) return f:static_text { title = t, width = share "plabel", alignment = "right" } end
  return f:column {
    fill_horizontal = 1,
    bind_to_object = cs,
    f:row {
      label "Type",
      -- Fixed once on the site: a proof gallery and a delivery publish and delete differently.
      f:popup_menu { value = bind "kind", enabled = not remote,
        items = { { title = "Proof gallery", value = "proof" }, { title = "Delivery", value = "delivery" } } },
      f:static_text { title = remote and "Set when it was first published." or "", fill_horizontal = 1 },
    },
    f:column {
      place = "overlapping",
      fill_horizontal = 1,
      provider.proofBox(f, cs, pc, label),
      Delivery.deliveryBox(f, cs, remote, LrBinding.keyEquals("kind", "delivery", cs)),
    },
  }
end

function provider.proofBox(f, cs, pc, label)
  return f:group_box {
    title = "Proof gallery",
    fill_horizontal = 1,
    bind_to_object = cs,
    visible = LrBinding.keyEquals("kind", "proof", cs),
    f:row {
      f:spacer { fill_horizontal = 1 },
      -- Dimmed until the gallery is on the site (first publish).
      f:push_button { title = "Sync now", enabled = pc and pc:getRemoteId() ~= nil or false, action = function() provider.runCheck(pc) end },
    },
    f:row { label "Client email", f:edit_field { value = bind "email", width_in_chars = 32 } },
    f:row { label "Note in the email", f:edit_field { value = bind "note", width_in_chars = 32, height_in_lines = 3 } },
    f:row {
      label "Included frames", f:edit_field { value = bind "included", width_in_digits = 4, min = 0, max = 500, precision = 0 },
      f:static_text { title = "Each extra $" }, f:edit_field { value = bind "price", width_in_digits = 4, min = 0, max = 500, precision = 0 },
      f:checkbox { title = "Watermark", value = bind "watermark", tooltip = "Julian Gigola in the bottom third of every frame. The clean files stay for finals." },
    },
    f:row { label "", f:static_text { title = "10 and $25 follow the client's booking. Type another number to change one, or set it on the desk.", fill_horizontal = 1 } },
    f:row { label "Open for", f:edit_field { value = bind "days", width_in_digits = 3, min = 1, max = 90, precision = 0 }, f:static_text { title = "days from the send. Leave 14 to close a month after the gallery is made." } },
    f:row { label "", f:static_text { title = "Selects come back flagged with a Purple label: Sync now, Library > Plug-in Extras > Sync with proof, or publish again.", fill_horizontal = 1 } },
  }
end

--- Saved settings go to the site straight away once the gallery exists.
function provider.updateCollectionSettings(publishSettings, info)
  -- The dialog always writes the type (GallerySettings.fill).
  local kind = info.collectionSettings and info.collectionSettings.kind or kindOf(info.publishedCollection)
  if kind == "delivery" then return Delivery.updateCollectionSettings(publishSettings, info) end
  local remote = info.publishedCollection and info.publishedCollection:getRemoteId()
  if not remote then return end
  local s = GallerySettings.fields(info.collectionSettings, false)
  s.token, s.name = remote, info.name
  send("PATCH", nil, s)
end

-- ── publish ───────────────────────────────────────────────────────

function provider.processRenderedPhotos(functionContext, exportContext)
  local collection = exportContext.publishedCollection
  local kind = kindOf(collection)
  if kind == "delivery" then return Delivery.publishFinals(exportContext, true) end
  if kind ~= "proof" then error("Lightroom did not say whether this is a proof gallery or a delivery. Publish again.", 0) end
  local session = exportContext.exportSession
  local info = collection:getCollectionInfoSummary()
  local count = session:countRenditions()
  local progress = exportContext:configureProgress {
    title = ("Uploading %d proof%s to juliangigola.com"):format(count, count == 1 and "" or "s"),
  }

  local remote = collection:getRemoteId()
  local fields = GallerySettings.fields(info.collectionSettings, not remote)
  fields.name = collection:getName()
  local url
  if not remote then
    fields.action = "create"
    -- The shoot day names the gallery (MMDDYYYY, earliest capture); none and the site uses today.
    fields.day = Site.day(session:photosToExport())
    local made = send("POST", nil, fields)
    remote, url = made.token, made.url
    session:recordRemoteCollectionId(remote)
    session:recordRemoteCollectionUrl(url)
  else
    fields.token = remote
    url = SITE .. "/proof/" .. remote
    send("PATCH", nil, fields)
  end

  for i, rendition in exportContext:renditions { stopIfCanceled = true } do
    progress:setPortionComplete((i - 1) / count)
    local ok, path = rendition:waitForRender()
    if ok then
      local photo = rendition.photo
      local id = tostring(photo.localIdentifier)
      local file = (photo:getFormattedMetadata("fileName") or (id .. ".jpg")):gsub("%.[^.]+$", "") .. ".jpg"
      local w, h = Image.measure(path)
      -- Capture time for shot order and looks on the site: Lightroom counts from 2001, the site from 1970.
      local shot = photo:getRawMetadata("dateTimeOriginal")
      local q = ("?token=%s&id=%s&file=%s&w=%d&h=%d&t=%d"):format(enc(remote), enc(id), enc(file), w or 0, h or 0, shot and math.floor(shot + 978307200) or 0)
      local b, hd = LrHttp.post(API .. q, Image.readBytes(path), headers("image/jpeg"), "PUT", 300)
      LrFileUtils.delete(path)
      local pass, err = pcall(check, b, hd, "upload " .. file)
      if pass then
        rendition:recordPublishedPhotoId(id)
        rendition:recordPublishedPhotoUrl(url)
      else
        rendition:uploadFailed(err)
      end
    else
      rendition:uploadFailed(path)
    end
  end
  progress:done()
end

function provider.deletePhotosFromPublishedCollection(publishSettings, arrayOfPhotoIds, deletedCallback, localCollectionId)
  local collection = LrApplication.activeCatalog():getPublishedCollectionByLocalIdentifier(localCollectionId)
  if kindOf(collection) == "delivery" then
    return Delivery.deletePhotosFromPublishedCollection(publishSettings, arrayOfPhotoIds, deletedCallback, localCollectionId)
  end
  local remote = collection and collection:getRemoteId()
  -- One request for all of them: the gallery is one record, written once.
  if remote and #arrayOfPhotoIds > 0 then
    local ids = {}
    for i, id in ipairs(arrayOfPhotoIds) do ids[i] = enc(id) end
    send("DELETE", ("?token=%s&ids=%s"):format(enc(remote), table.concat(ids, ",")))
  end
  for _, id in ipairs(arrayOfPhotoIds) do deletedCallback(id) end
end

--- Deleting a proof gallery in Lightroom takes it off the site (web previews only). Deleting a delivery
--  takes only its finals off: the gallery is the proof gallery too. A set, or a collection whose type
--  Lightroom will not give, deletes nothing on the site.
function provider.deletePublishedCollection(publishSettings, info)
  local pc = info.publishedCollection
  if not (info.remoteId and pc and pc:type() == "LrPublishedCollection") then return end
  local kind = kindOf(pc)
  if kind == "delivery" then return Delivery.deletePublishedCollection(publishSettings, info) end
  if kind == "proof" then send("DELETE", "?token=" .. enc(info.remoteId)) end
end

--- After each publish of a gallery in Custom Order (Julian 2026-12-07, galleries grouped by pose): its frames' order goes
--  to the site in one write. Capture time orders frames it does not list. Deliveries keep shot order: skipped.
--  Never in the way of a publish: a refusal (selects already in, the order is locked) or a failed call is only logged.
--  Lightroom calls it only after a publish that uploaded something, never for a drag alone.
function provider.imposeSortOrderOnPublishedCollection(publishSettings, info, remoteIdSequence)
  -- The SDK's own sample reads remoteCollectionId here; remoteId (all this read before) was nil, so no order was ever sent.
  local remote = info.remoteCollectionId or info.remoteId or (info.publishedCollectionInfo or {}).remoteId
  if not remote or type(remoteIdSequence) ~= "table" then
    log:info("order not sent: no gallery token or no sequence from Lightroom")
    return
  end
  local pc = info.publishedCollection
  local function walk(node)
    for _, c in ipairs(node:getChildCollections()) do
      -- A gallery and its delivery share one token: the name tells them apart.
      if c:getRemoteId() == remote and c:getName() == (info.publishedCollectionInfo or {}).name then pc = pc or c end
    end
    for _, set in ipairs(node:getChildCollectionSets()) do walk(set) end
  end
  if not pc and info.publishService then walk(info.publishService) end
  if not (pc and kindOf(pc) == "proof") then
    log:info("order not sent: " .. remote .. " is not a proof gallery here")
    return
  end
  local ids = {}
  for i, id in ipairs(remoteIdSequence) do ids[i] = tostring(id) end
  -- LrTasks.pcall: plain pcall cannot wrap LrHttp, which yields.
  local ok, err = LrTasks.pcall(send, "PATCH", nil, { token = remote, positions = require("Json").array(ids) })
  if ok then log:info(("order sent: %d frames to %s"):format(#ids, remote))
  else log:error("order not saved: " .. tostring(err)) end
end

function provider.goToPublishedCollection(publishSettings, info)
  if info.remoteUrl then LrHttp.openUrlInBrowser(info.remoteUrl) end
end

-- ── the selects, back into Lightroom ──────────────────────────────

-- One read per refresh: both hooks ask for the same gallery.
-- Sent selects read for the first time tell the site they are in Lightroom (POST pulled, the desk's
-- "In Lightroom"). Never in the way of the picks: a failed stamp is tried again on the next read.
local cache = {}
local function gallery(remote)
  local hit = cache[remote]
  if hit and LrDate.currentTime() - hit.at < 30 then return hit.proof end
  local p = fetch(remote).proof
  if p.submittedAt and not p.pulledAt then
    local ok, out = LrTasks.pcall(send, "POST", nil, { action = "pulled", token = remote })
    if ok and type(out) == "table" and out.pulledAt then p.pulledAt = out.pulledAt end
  end
  cache[remote] = { at = LrDate.currentTime(), proof = p }
  return p
end

-- This plugin's proof galleries. Deliveries share the proof token, so Sync with proof skips them.
local function ours(pc)
  return Site.isProofs(pc:getService()) and kindOf(pc) == "proof"
end

-- LrPublishedPhoto has no way back to its collection, so find the
-- gallery of this service that holds the first photo.
-- shortcut: a frame in two proof galleries reads the first one; match on remoteId if that ever happens.
local function remoteOf(arrayOfPhotoInfo)
  local first = arrayOfPhotoInfo[1]
  if not (first and first.photo) then return end
  for _, pc in ipairs(first.photo:getContainedPublishedCollections()) do
    if pc:getRemoteId() and ours(pc) then
      return pc:getRemoteId(), pc:getName()
    end
  end
end

-- One catalog write for every gallery, mirroring the site: picks get the Pick flag, a Purple
-- label and "<gallery> selects"; the rest (g.others) lose them. Only a Purple label is cleared,
-- so a label Julian set by hand stays, and a frame picked in any gallery is never cleared.
-- Safe to run twice. Returns the selects collections that hold picks.
-- Also fills this plugin's metadata (Metadata.lua): Client gallery, Client pick, Client note, so the
-- Library Filter and smart collections can find them. g.notes: client notes by photo localIdentifier.

-- One plugin field. Guarded: a field Lightroom has not registered yet (a self-update not reloaded) must never stop the flags.
local function mark(photo, field, value)
  pcall(photo.setPropertyForPlugin, photo, _PLUGIN, field, value)
end

local function syncPicks(galleries)
  local made = {}
  local picked, any = {}, false
  for _, g in ipairs(galleries) do
    for _, photo in ipairs(g.photos) do picked[photo.localIdentifier] = true end
    any = any or #g.photos > 0 or #(g.others or {}) > 0
  end
  if not any then return made end
  local catalog = LrApplication.activeCatalog()
  catalog:withWriteAccessDo("Client selects from juliangigola.com", function()
    local set = catalog:createCollectionSet("Client selects", nil, true)
    local existing = {}
    for _, c in ipairs(set:getChildCollections()) do existing[c:getName()] = c end
    for _, g in ipairs(galleries) do
      local name = (g.name or "Gallery") .. " selects"
      local c = existing[name]
      if #g.photos > 0 then
        for _, photo in ipairs(g.photos) do
          photo:setRawMetadata("colorNameForLabel", LABEL)
          photo:setRawMetadata("pickStatus", 1)
          mark(photo, "clientPick", "Picked")
        end
        c = c or catalog:createCollection(name, set, true)
        c:addPhotos(g.photos)
        made[#made + 1] = c
      end
      local drop = {}
      for _, photo in ipairs(g.others or {}) do
        if not picked[photo.localIdentifier] then
          if photo:getRawMetadata("colorNameForLabel") == LABEL then
            photo:setRawMetadata("colorNameForLabel", "none")
            if photo:getRawMetadata("pickStatus") == 1 then photo:setRawMetadata("pickStatus", 0) end
          end
          mark(photo, "clientPick", nil)
          drop[#drop + 1] = photo
        end
      end
      if c and #drop > 0 then c:removePhotos(drop) end
      local notes = g.notes or {}
      for _, list in ipairs { g.photos, g.others or {} } do
        for _, photo in ipairs(list) do
          mark(photo, "clientGallery", g.name)
          mark(photo, "clientNote", notes[photo.localIdentifier])
        end
      end
    end
  end, { timeout = 30 })
  return made
end

function provider.getCommentsFromPublishedCollection(publishSettings, arrayOfPhotoInfo, commentCallback)
  local remote = remoteOf(arrayOfPhotoInfo)
  if not remote then return end
  local p = gallery(remote)
  local notes = p.notes or {}
  local when = LrDate.currentTime()
  for _, info in ipairs(arrayOfPhotoInfo) do
    local text = notes[info.remoteId]
    commentCallback {
      publishedPhoto = info,
      comments = text and { { commentId = remote .. ":" .. info.remoteId, commentText = text, dateCreated = when, username = "client", realname = "Client" } } or {},
    }
  end
end

function provider.getRatingsFromPublishedCollection(publishSettings, arrayOfPhotoInfo, ratingCallback)
  local remote, name = remoteOf(arrayOfPhotoInfo)
  if not remote then return end
  local p = gallery(remote)
  local selected = {}
  for _, id in ipairs(p.selects or {}) do selected[id] = true end

  local picked, others, notes = {}, {}, {}
  for _, info in ipairs(arrayOfPhotoInfo) do
    local on = selected[info.remoteId] == true
    ratingCallback { publishedPhoto = info, rating = on and 1 or 0 }
    if on then picked[#picked + 1] = info.photo else others[#others + 1] = info.photo end
    notes[info.photo.localIdentifier] = (p.notes or {})[info.remoteId]
  end
  syncPicks { { name = name, photos = picked, others = others, notes = notes } }
end

--- Library > Plug-in Extras > Sync with proof: every gallery of this
--  plugin, one read each, nothing published. Picks not sent yet count too. Run inside an async task.
--  only: one published collection (Sync now in its Edit Settings), else every gallery.
function provider.checkForPicks(only)
  local catalog = LrApplication.activeCatalog()
  local found, lines, failed, why = {}, {}, {}, nil
  local checked = 0
  -- Every gallery of this plugin's services, at any depth.
  local all = {}
  local function walk(node)
    for _, pc in ipairs(node:getChildCollections()) do
      if ours(pc) then all[#all + 1] = pc end
    end
    for _, set in ipairs(node:getChildCollectionSets()) do walk(set) end
  end
  if only then
    all[1] = only
  else
    for _, service in ipairs(catalog:getPublishServices()) do
      if Site.isProofs(service) then walk(service) end
    end
  end
  do
    for _, pc in ipairs(all) do
      local remote = pc:getRemoteId()
      if remote then
        -- LrTasks.pcall: plain pcall cannot wrap LrHttp, which yields.
        local ok, p = LrTasks.pcall(gallery, remote)
        checked = checked + 1
        if not ok then
          failed[#failed + 1], why = pc:getName(), tostring(p)
        else
          local selects = p.selects or {}
          local want = {}
          for _, id in ipairs(selects) do want[id] = true end
          local picked, others, notes = {}, {}, {}
          for _, pp in ipairs(pc:getPublishedPhotos()) do
            local photo = pp:getPhoto()
            if want[pp:getRemoteId()] then picked[#picked + 1] = photo else others[#others + 1] = photo end
            notes[photo.localIdentifier] = (p.notes or {})[pp:getRemoteId()]
          end
          found[#found + 1] = { name = pc:getName(), photos = picked, others = others, notes = notes }
          if #selects > 0 then
            -- Frames taken out of the Lightroom gallery after sending can't be flagged: say so.
            local missing = #selects - #picked
            lines[#lines + 1] = ("%s: %d %s%s%s"):format(pc:getName(), #selects, #selects == 1 and "pick" or "picks",
              p.submittedAt and "" or " (not sent yet)",
              missing > 0 and (" (%d not in this catalog)"):format(missing) or "")
          end
        end
      end
    end
  end
  local made = syncPicks(found)
  local info = table.concat(lines, "\n")
  if #failed > 0 then info = info .. "\n\nCould not read " .. table.concat(failed, ", ") .. ": " .. why end
  if only then
    -- Edit Settings is still open: report only, no jump to the selects behind it.
    if info == "" then info = "No picks yet." elseif #made > 0 then info = info .. "\n\nPicks flagged with a Purple label, in Client selects." end
    LrDialogs.message("Client picks", info)
  elseif #made == 0 then
    if info == "" then
      info = checked == 0 and "No client galleries in this catalog yet." or ("Checked %d %s."):format(checked, checked == 1 and "gallery" or "galleries")
    end
    LrDialogs.message(#lines > 0 and "Client picks" or "No picks yet", info)
  elseif LrDialogs.confirm("Client picks", info .. "\n\nPicks flagged with a Purple label. Unpicked frames cleared.", "Show selects", "Close") == "ok" then
    catalog:setActiveSources(made)
  end
end

--- Every entry point (both Plug-in Extras menus, the Plug-in Manager button) runs this.
function provider.runCheck(only)
  LrTasks.startAsyncTask(function()
    -- LrTasks.pcall: plain pcall cannot wrap LrHttp, which yields.
    local ok, err = LrTasks.pcall(provider.checkForPicks, only)
    if not ok then LrDialogs.message("Sync with proof", tostring(err), "critical") end
  end)
end

return provider
