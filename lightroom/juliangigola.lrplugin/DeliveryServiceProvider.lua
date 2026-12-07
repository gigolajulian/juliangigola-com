--[[
  Deliveries: the finished photos.

  Since 2026-12-07 a delivery is a collection of type "Delivery" in the one
  Client publish service (ProofsServiceProvider.lua), which hands its
  delivery collections to the functions here. This file is also still the
  old Publish Services > Client Delivery service, kept so deliveries published
  before the merge keep working and nothing re-uploads.

  Each delivery is the delivery side of a client gallery: its remote id is
  the proof gallery's token, so the finals land in the same gallery the
  client picked from, and the link preview keeps its cover (finals use the
  same frame ids as proofs). Publish uploads full-size JPEGs at quality 100,
  sRGB, no watermark, copyright embedded, location and faces stripped.
  Nothing is mailed from here: "Send finals" in /admin mails the client
  /delivery/<id>, open 60 days.

  Library > Plug-in Extras > Make delivery from selects builds a delivery
  from a proof gallery's selects. A delivery made by hand, with no proof
  gallery, makes a new gallery on its first publish.

  Removing photos or a delivery here only takes finals off the site.
  The gallery itself is the proof gallery too and is never deleted from here.
]]

local LrHttp = import "LrHttp"
local LrView = import "LrView"
local LrDialogs = import "LrDialogs"
local LrFileUtils = import "LrFileUtils"
local LrApplication = import "LrApplication"
local LrTasks = import "LrTasks"
local LrExportSession = import "LrExportSession"
local LrPathUtils = import "LrPathUtils"

local Image = require "Image"
local Site = require "Site"
local Shoot = require "Shoot"

local bind = LrView.bind
local enc = Site.enc

local provider = {}

provider.supportsIncrementalPublish = "only"
provider.small_icon = "icon.png"
provider.hideSections = { "exportLocation", "fileNaming", "video", "watermarking", "imageSettings" }
provider.allowFileFormats = { "JPEG" }
provider.allowColorSpaces = { "sRGB" }
provider.hidePrintResolution = true
provider.canExportVideo = false
provider.titleForPublishedCollection = "Delivery"
provider.titleForPublishedCollection_standalone = "Delivery"
provider.titleForGoToPublishedCollection = "Open delivery"
provider.titleForGoToPublishedPhoto = "disable"
provider.disableRenamePublishedCollection = false
provider.canAddCommentsToService = function() return false end
-- Finals are pixels: metadata edits never mark one for re-publish. Develop edits still do.
function provider.metadataThatTriggersRepublish()
  return { default = false }
end

-- Marks this service's publish settings, so Site.isDelivery can tell the old Client Delivery service from the Client one.
provider.exportPresetFields = { { key = "jg_delivery", default = true } }

-- ── collection settings ───────────────────────────────────────────

function provider.getCollectionBehaviorInfo()
  return {
    defaultCollectionName = "Client delivery",
    defaultCollectionCanBeDeleted = true,
    canAddCollection = true,
    -- One level: a set is a delivery split into models ("Deliver collection set").
    maxCollectionSetDepth = 1,
  }
end

--- The delivery fields. Also the Delivery half of the Client service's dialog, where `visible` shows it by type.
function provider.deliveryBox(f, cs, linked, visible)
  if cs.email == nil then cs.email = "" end
  return f:group_box {
    title = "Delivery",
    fill_horizontal = 1,
    bind_to_object = cs,
    visible = visible,
    f:row { f:static_text { title = "Client email" }, f:edit_field { value = bind "email", width_in_chars = 32 } },
    f:row {
      f:static_text {
        title = linked and "Finals go into the client's gallery. Send them from /admin when they are all up."
          or "Not linked to a proof gallery: the first publish makes a new one. To use a proof gallery's selects, run Library > Plug-in Extras > Make delivery from selects.",
        fill_horizontal = 1, height_in_lines = 2,
      },
    },
  }
end

function provider.viewForCollectionSettings(f, publishSettings, info)
  return provider.deliveryBox(f, info.collectionSettings, info.publishedCollection and info.publishedCollection:getRemoteId())
end

--- A changed email goes to the site straight away once the gallery exists.
function provider.updateCollectionSettings(publishSettings, info)
  local remote = info.publishedCollection and info.publishedCollection:getRemoteId()
  local email = info.collectionSettings and info.collectionSettings.email
  if remote and email and email ~= "" then Site.send("PATCH", nil, { token = remote, email = email }) end
end

-- ── publish ───────────────────────────────────────────────────────

--- The model a final belongs to (Julian 2026-11-19, "set export"): a delivery made as a published collection set
--- has one published collection per model, and the collection's name is the label ("04", "Marcus"). A collection
--- on its own, outside a set, is a plain delivery: no model.
local function modelOf(collection)
  local parent = collection:getParent()
  return parent and collection:getName() or nil
end

--- Upload one rendered final and record it on the publish rendition. Returns the delivery link, if the site gave one.
local function uploadFinal(collection, remote, rendition, ok, path)
  if not ok then
    rendition:uploadFailed(path)
    return
  end
  local photo = rendition.photo
  local id = tostring(photo.localIdentifier)
  local file = (photo:getFormattedMetadata("fileName") or (id .. ".jpg")):gsub("%.[^.]+$", "") .. ".jpg"
  local w, h = Image.measure(path)
  -- Capture time for shot order on the site: Lightroom counts from 2001, the site from 1970.
  local shot = photo:getRawMetadata("dateTimeOriginal")
  local q = ("?token=%s&id=%s&file=%s&w=%d&h=%d&t=%d&final=1"):format(enc(remote), enc(id), enc(file), w or 0, h or 0, shot and math.floor(shot + 978307200) or 0)
  local model = modelOf(collection)
  if model then q = q .. "&model=" .. enc(model) end
  -- Five stars: on the delivery's gate wall.
  if photo:getRawMetadata("rating") == 5 then q = q .. "&top=1" end
  -- A full-size final is tens of MB: ten minutes before giving up on a slow connection.
  -- LrTasks.pcall: plain pcall cannot wrap LrHttp, which yields.
  local sent, b, hd = LrTasks.pcall(LrHttp.post, Site.API .. q, Image.readBytes(path), Site.headers("image/jpeg"), "PUT", 600)
  LrFileUtils.delete(path)
  if not sent then
    rendition:uploadFailed(tostring(b))
    return
  end
  local pass, res = LrTasks.pcall(Site.check, b, hd, "upload " .. file)
  if not pass then
    rendition:uploadFailed(res)
    return
  end
  rendition:recordPublishedPhotoId(id)
  if res.url then rendition:recordPublishedPhotoUrl(res.url) end
  return res.url
end

--- The finals' export settings: full size, JPEG quality 100, sRGB, no watermark, copyright only, no location or faces.
function provider.updateExportSettings(s)
  s.jg_delivery = true
  s.LR_format = "JPEG"
  s.LR_jpeg_quality = 1
  s.LR_jpeg_useLimitSize = false
  s.LR_size_resolution = 300  -- Julian 2026-11-29: finals at least 300 ppi
  s.LR_size_resolutionUnits = "inch"
  s.LR_export_colorSpace = "sRGB"
  s.LR_size_doConstrain = false
  s.LR_useWatermark = false
  s.LR_embeddedMetadataOption = "copyrightOnly"
  s.LR_removeLocationMetadata = true
  s.LR_removeFaceMetadata = true
end

--- Publish a delivery collection. ownRender: the Client service, whose own render is the proof size and
--  watermark, so its renders are skipped and the finals are rendered here with the settings above.
--  The old Client Delivery service renders finals itself (ownRender false).
function provider.publishFinals(exportContext, ownRender)
  local session = exportContext.exportSession
  local collection = exportContext.publishedCollection
  local cs = collection:getCollectionInfoSummary().collectionSettings or {}
  local count = session:countRenditions()
  local progress = exportContext:configureProgress {
    title = ("Uploading %d final%s to juliangigola.com"):format(count, count == 1 and "" or "s"),
  }

  local parent = collection:getParent()
  local remote = collection:getRemoteId() or (parent and parent:getRemoteId())
  if not remote and parent then
    -- A model collection publishes into its set's gallery, which "Deliver collection set" makes first.
    error("This model is in a set with no gallery yet. Run Library > Plug-in Extras > Deliver collection set on the shoot's set first.", 0)
  end
  if not remote then
    -- A delivery-only shoot: a new gallery, named by the shoot day like a proof gallery.
    local fields = { action = "create", name = collection:getName(), day = Site.day(session:photosToExport()) }
    if cs.email and cs.email ~= "" then fields.email = cs.email end
    remote = Site.send("POST", nil, fields).token
    session:recordRemoteCollectionId(remote)
  end

  local url
  if not ownRender then
    for i, rendition in exportContext:renditions { stopIfCanceled = true } do
      progress:setPortionComplete((i - 1) / count)
      local ok, path = rendition:waitForRender()
      url = uploadFinal(collection, remote, rendition, ok, path) or url
    end
  else
    -- Skip the service's proof-size renders (before its render task gets a turn), then render each final in its
    -- own session, one at a time, so only one full-size file is on disk at once. A skip that comes too late
    -- only costs a wasted proof render: that file is deleted unused.
    local outer = {}
    for _, rendition in exportContext:renditions { stopIfCanceled = true } do
      LrTasks.pcall(rendition.skipRender, rendition)
      outer[#outer + 1] = rendition
    end
    local s = {}
    provider.updateExportSettings(s)
    local dir = LrFileUtils.chooseUniqueFileName(LrPathUtils.child(LrPathUtils.getStandardFilePath("temp"), "jg-finals"))
    LrFileUtils.createAllDirectories(dir)
    s.LR_export_destinationType = "specificFolder"
    s.LR_export_destinationPathPrefix = dir
    s.LR_export_useSubfolder = false
    s.LR_export_postProcessing = "doNothing"
    s.LR_collisionHandling = "rename"
    s.LR_renamingTokensOn = false
    s.LR_extensionCase = "lowercase"
    s.LR_reimportExportedPhoto = false
    s.LR_outputSharpeningOn = false
    for i, target in ipairs(outer) do
      if progress:isCanceled() then break end
      progress:setPortionComplete((i - 1) / #outer)
      local ok, path = false, "Not rendered. Publish again."
      local final = LrExportSession { photosToExport = { target.photo }, exportSettings = s }
      final:doExportOnCurrentTask()
      for _, r in final:renditions() do ok, path = r:waitForRender() end
      url = uploadFinal(collection, remote, target, ok, path) or url
      local wasted, extra = target:waitForRender()
      if wasted and extra and LrFileUtils.exists(extra) then LrFileUtils.delete(extra) end
    end
    LrFileUtils.delete(dir)
  end
  if url then session:recordRemoteCollectionUrl(url) end
  progress:done()
end

function provider.processRenderedPhotos(functionContext, exportContext)
  provider.publishFinals(exportContext, false)
end

--- Finals off the site, one request per 200. The proofs and the gallery stay.
local function dropFinals(remote, ids)
  for i, list in ipairs(Shoot.idLists(ids, enc, 200)) do
    -- Each request rewrites the gallery's one KV record, and KV takes about one write per second per key.
    if i > 1 then LrTasks.sleep(1.1) end
    Site.send("DELETE", ("?token=%s&final=1&ids=%s"):format(enc(remote), list))
  end
end

function provider.deletePhotosFromPublishedCollection(publishSettings, arrayOfPhotoIds, deletedCallback, localCollectionId)
  local collection = LrApplication.activeCatalog():getPublishedCollectionByLocalIdentifier(localCollectionId)
  local remote = collection and collection:getRemoteId()
  if remote and #arrayOfPhotoIds > 0 then dropFinals(remote, arrayOfPhotoIds) end
  for _, id in ipairs(arrayOfPhotoIds) do deletedCallback(id) end
end

--- Deleting the Delivery collection takes its finals off the site, never the gallery: that is the proof gallery too.
function provider.deletePublishedCollection(publishSettings, info)
  local pc = info.publishedCollection
  if not (info.remoteId and pc) then return end
  local ids = {}
  for _, pp in ipairs(pc:getPublishedPhotos()) do
    local id = pp:getRemoteId()
    if id then ids[#ids + 1] = id end
  end
  if #ids > 0 then dropFinals(info.remoteId, ids) end
end

function provider.goToPublishedCollection(publishSettings, info)
  if info.remoteUrl then LrHttp.openUrlInBrowser(info.remoteUrl) end
end

-- ── Make delivery from selects ────────────────────────────────────

--- The Client service, where new deliveries go, and every service that can already hold one:
--  the Client service and the old Client Delivery services.
local function services(catalog)
  local main, all = nil, {}
  for _, service in ipairs(catalog:getPublishServices()) do
    if Site.ofPlugin(service) then
      if Site.isProofs(service) then main = main or service end
      all[#all + 1] = service
    end
  end
  return main, all
end

local NO_SERVICE = "Add the juliangigola.com Client service first: in the Publish Services panel, click + then Go to Publishing Manager, and add juliangigola.com Client Galleries."

--- The proof galleries picked in the Library: the selected sources that are proof galleries of the Client service.
local function proofSources(catalog)
  local out = {}
  for _, src in ipairs(catalog:getActiveSources()) do
    if type(src) == "table" and src.type and src:type() == "LrPublishedCollection" and Site.isProofs(src:getService())
      and src:getRemoteId() and Site.kindOf(src) == "proof" then
      out[#out + 1] = src
    end
  end
  return out
end

function provider.makeFromSelects()
  local catalog = LrApplication.activeCatalog()
  local service, all = services(catalog)
  if not service then
    LrDialogs.message("Make delivery from selects", NO_SERVICE)
    return
  end
  local sources = proofSources(catalog)
  if #sources == 0 then
    LrDialogs.message("Make delivery from selects", "Select a proof gallery in the Publish Services panel first.")
    return
  end
  -- Deliveries made before, in the Client service or an old Client Delivery one: reused, never re-pointed.
  local byRemote, names = {}, {}
  for _, svc in ipairs(all) do
    for _, c in ipairs(svc:getChildCollections()) do
      if c:getRemoteId() and Site.kindOf(c) == "delivery" then byRemote[c:getRemoteId()] = byRemote[c:getRemoteId()] or c end
      if svc == service then names[c:getName():lower()] = true end
    end
  end
  -- Read every gallery before the catalog write: no HTTP inside withWriteAccessDo.
  local plans, lines = {}, {}
  for _, pc in ipairs(sources) do
    local remote = pc:getRemoteId()
    local p = Site.fetch(remote).proof or {}
    local items = {}
    for _, pp in ipairs(pc:getPublishedPhotos()) do items[#items + 1] = { remoteId = pp:getRemoteId(), photo = pp:getPhoto() } end
    local photos = Shoot.picked(items, p.selects)
    local selects = #(p.selects or {})
    -- The proof gallery sits in the same service, so the delivery is "<gallery> delivery";
    -- a different gallery under the same name (a repeat client) gets the gallery id on the end.
    local name = pc:getName() .. " delivery"
    if not byRemote[remote] and names[name:lower()] then name = name .. " " .. remote end
    plans[#plans + 1] = { name = name, remote = remote, url = pc:getRemoteUrl(), photos = photos, email = p.email, existing = byRemote[remote] }
    lines[#lines + 1] = ("%s: %d of %d selects%s"):format(pc:getName(), #photos, selects,
      selects > #photos and (" (%d not in this catalog)"):format(selects - #photos) or "")
  end
  catalog:withWriteAccessDo("Make delivery from selects", function()
    for _, plan in ipairs(plans) do
      local c = plan.existing or service:createPublishedCollection(plan.name, nil, false)
      if not c then error(("Could not make a delivery named %s: a collection or set already has that name."):format(plan.name), 0) end
      c:setRemoteId(plan.remote)
      if plan.url then c:setRemoteUrl(plan.url) end
      -- A new one is typed Delivery; an existing one keeps its settings unless the site has an email.
      if not plan.existing or plan.email then c:setCollectionSettings { kind = "delivery", email = plan.email } end
      if #plan.photos > 0 then c:addPhotos(plan.photos) end
    end
  end, { timeout = 30 })
  LrDialogs.message("Delivery ready to publish", table.concat(lines, "\n") ..
    "\n\nEdit the finals, then click Publish on the delivery in the Publish Services panel. Send them from /admin when they are all up.")
end

-- ── Deliver collection set ────────────────────────────────────────

--- Ready for delivery: the Green label (Julian 2026-11-19, "GREEN READY FOR DELIVERY"). An edit stacked on its raw carries its own.
local function green(photo)
  return photo:getRawMetadata("colorNameForLabel") == "green"
end

--- The normal collection set picked in the Library (PARADOX02 EDIT), or nil.
local function pickedSet(catalog)
  for _, src in ipairs(catalog:getActiveSources()) do
    if type(src) == "table" and src.type and src:type() == "LrCollectionSet" then return src end
  end
end

--- Mirrors a normal collection set into the Client service as a delivery: one published set (one gallery), one published collection
--- per child collection (one model, named as the collection), holding its Green photos. Run again after more
--- labelling: photos that lost Green leave the delivery, new ones join. His working set is never touched.
function provider.deliverSet()
  local catalog = LrApplication.activeCatalog()
  local service, all = services(catalog)
  if not service then
    LrDialogs.message("Deliver collection set", NO_SERVICE)
    return
  end
  local set = pickedSet(catalog)
  if not set then
    LrDialogs.message("Deliver collection set", "Select the shoot's collection set in the Collections panel first (the set that holds one collection per model).")
    return
  end
  local name = set:getName()
  -- A set delivered before stays where it is, in the Client service or an old Client Delivery one.
  local existing
  for _, svc in ipairs(all) do
    for _, ps in ipairs(svc:getChildCollectionSets()) do
      if ps:getName() == name and not existing then existing, service = ps, svc end
    end
  end
  -- Read everything before the catalog write: no HTTP inside withWriteAccessDo.
  local plans, lines, all = {}, {}, {}
  for _, c in ipairs(set:getChildCollections()) do
    local photos = {}
    for _, photo in ipairs(c:getPhotos()) do
      if green(photo) then
        photos[#photos + 1] = photo
        all[#all + 1] = photo
      end
    end
    lines[#lines + 1] = ("%s: %d Green"):format(c:getName(), #photos)
    if #photos > 0 then plans[#plans + 1] = { name = Shoot.modelLabel(c:getName()), photos = photos } end
  end
  if #plans == 0 then
    LrDialogs.message("Deliver collection set", ("No photo in %s has the Green label yet."):format(name))
    return
  end
  -- Checked before the site makes a gallery: a proof gallery here under the set's name would block the set.
  if not existing then
    for _, c in ipairs(service:getChildCollections()) do
      if c:getName() == name then
        LrDialogs.message("Deliver collection set", ("A gallery named %s is already in the Publish Services panel. Rename the collection set, then run this again."):format(name))
        return
      end
    end
  end
  local remote = existing and existing:getRemoteId()
  if not remote then
    -- A new gallery for the shoot, named by the set and dated by its earliest capture.
    remote = Site.send("POST", nil, { action = "create", name = name, day = Site.day(all) }).token
  end
  -- Two writes: Lightroom cannot read a collection (getPhotos) in the write that made it.
  local made = {}
  catalog:withWriteAccessDo("Deliver collection set", function()
    local ps = existing or service:createPublishedCollectionSet(name, nil, true)
    ps:setRemoteId(remote)
    for i, plan in ipairs(plans) do
      made[i] = service:createPublishedCollection(plan.name, ps, true)
      made[i]:setRemoteId(remote)
      -- In a set it is a delivery anyway (GallerySettings.kind); written so the dialog says so too.
      if Site.isProofs(service) then made[i]:setCollectionSettings { kind = "delivery" } end
    end
  end, { timeout = 30 })
  catalog:withWriteAccessDo("Deliver collection set", function()
    for i, plan in ipairs(plans) do
      local pc = made[i]
      local keep = {}
      for _, photo in ipairs(plan.photos) do keep[photo.localIdentifier] = true end
      local gone = {}
      for _, photo in ipairs(pc:getPhotos()) do
        if not keep[photo.localIdentifier] then gone[#gone + 1] = photo end
      end
      if #gone > 0 then pc:removePhotos(gone) end
      pc:addPhotos(plan.photos)
    end
  end, { timeout = 30 })
  LrDialogs.message("Delivery ready to publish", table.concat(lines, "\n") ..
    ("\n\n%s is in the Publish Services panel, one collection per model. Click Publish on it. 5 stars puts a frame on the gate wall and makes it the model's top pick."):format(name))
end

function provider.runDeliverSet()
  LrTasks.startAsyncTask(function()
    local ok, err = LrTasks.pcall(provider.deliverSet)
    if not ok then LrDialogs.message("Deliver collection set", tostring(err), "critical") end
  end)
end

--- Both Plug-in Extras menus run this.
function provider.runMake()
  LrTasks.startAsyncTask(function()
    -- LrTasks.pcall: plain pcall cannot wrap LrHttp, which yields.
    local ok, err = LrTasks.pcall(provider.makeFromSelects)
    if not ok then LrDialogs.message("Make delivery from selects", tostring(err), "critical") end
  end)
end

return provider
