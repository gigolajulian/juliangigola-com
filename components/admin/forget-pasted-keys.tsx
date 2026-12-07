"use client";

import * as React from "react";
import { forgetPastedKeys } from "@/lib/admin/admin-github";

/** Clears an admin key or GitHub token an older /admin kept in this browser. Cloudflare Access is the only sign-in now. */
export function ForgetPastedKeys() {
  React.useEffect(forgetPastedKeys, []);
  return null;
}
