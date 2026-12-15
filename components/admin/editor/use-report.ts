"use client";

import * as React from "react";

/**
 * Calls `cb` when `key` changes, never for the first value. A host that is
 * handed the editor's starting state back would otherwise overwrite its own.
 */
export function useReport<T>(key: string | boolean, value: T, cb?: (v: T) => void) {
  const latest = React.useRef({ value, cb });
  React.useEffect(() => {
    latest.current = { value, cb };
  });
  const last = React.useRef(key);
  React.useEffect(() => {
    if (last.current === key) return;
    last.current = key;
    latest.current.cb?.(latest.current.value);
  }, [key]);
}
