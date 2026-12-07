return {
  LrSdkVersion = 12.0,
  LrSdkMinimumVersion = 6.0,
  LrToolkitIdentifier = "com.juliangigola.export",
  LrPluginName = "juliangigola.com",
  -- Website: File > Export into a portfolio project. Client Galleries: one
  -- publish service, each collection a Proof gallery or a Delivery (its Type).
  -- The old Client Delivery service stays only for deliveries published before
  -- the merge (2026-12-07); new ones go in Client Galleries.
  -- Append only: Lightroom numbers services by order, and Client Galleries must stay ".2", the old delivery ".3".
  LrExportServiceProvider = {
    { title = "juliangigola.com", file = "ExportServiceProvider.lua" },
    { title = "Client Galleries", file = "ProofsServiceProvider.lua" },
    { title = "Client Delivery (old, use Client Galleries)", file = "DeliveryServiceProvider.lua" },
  },
  -- Library and File > Plug-in Extras, and a button in Plug-in Manager: pull client picks without publishing.
  LrLibraryMenuItems = {
    { title = "Sync with proof", file = "CheckPicks.lua" },
    { title = "Make delivery from selects", file = "MakeDelivery.lua" },
    { title = "Deliver collection set", file = "DeliverSet.lua" },
    { title = "Sync galleries with site", file = "SyncGalleries.lua" },
  },
  LrExportMenuItems = {
    { title = "Sync with proof", file = "CheckPicks.lua" },
    { title = "Make delivery from selects", file = "MakeDelivery.lua" },
    { title = "Deliver collection set", file = "DeliverSet.lua" },
    { title = "Sync galleries with site", file = "SyncGalleries.lua" },
  },
  -- Client fields on each photo (Client gallery, pick, note), filled by Sync with proof.
  LrMetadataProvider = "Metadata.lua",
  LrMetadataTagsetFactory = "Tagset.lua",
  -- lightroom://com.juliangigola.export/sync?token=<gallery> from the /admin Proofs desk.
  URLHandler = "Link.lua",
  LrPluginInfoProvider = "PluginInfo.lua",
  -- Updates itself from the repo at each start (Update.lua).
  LrInitPlugin = "Init.lua",
  -- Bump revision with every plugin change: Update.lua only installs a higher version.
  VERSION = { major = 1, minor = 2, revision = 19, build = 0 },
}
