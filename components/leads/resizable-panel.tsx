"use client";

/**
 * The Leads desk's right panel with a draggable, remembered width: the open lead on the list (400)
 * and the Timeline rail on a lead (360). Astryx useResizable drags it, persists it and sets the
 * separator's aria; this file adds what the desk wants on top: 24 px arrow steps, double-click back
 * to the default, and a ceiling that leaves the column beside it at least 280 px. Wide only, so
 * phones never see it.
 */
import * as React from "react";
import { LayoutPanel } from "@astryxdesign/core/Layout";
import { ResizeHandle, useResizable } from "@astryxdesign/core/Resizable";

export const PANEL_MIN = 320;
export const COLUMN_MIN = 280;
export const KEY_STEP = 24;

/** The widest the panel may be in a row this wide, leaving the column beside it COLUMN_MIN. */
export const panelMax = (row: number, handle = 1) => Math.max(PANEL_MIN, row - handle - COLUMN_MIN);

export function ResizablePanel({
  id,
  width,
  label,
  children,
}: {
  /** localStorage key suffix, one per screen. */
  id: string;
  /** The default width, back on double-click. */
  width: number;
  label: string;
  children: React.ReactNode;
}) {
  const [max, setMax] = React.useState(Number.POSITIVE_INFINITY);
  const r = useResizable({ defaultSize: width, minSize: PANEL_MIN, maxSize: max, autoSaveId: `leads-panel:${id}` });
  const handle = React.useRef<HTMLDivElement>(null);

  // Re-clamps whenever the row changes width (window resize, the desk rail folding).
  React.useLayoutEffect(() => {
    const row = handle.current?.parentElement;
    if (!row) return;
    // A row not laid out (hidden, or measuring 0) sets no ceiling, so it never squeezes a saved width.
    const fit = () => setMax(row.clientWidth ? panelMax(row.clientWidth, handle.current?.offsetWidth ?? 1) : Number.POSITIVE_INFINITY);
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(row);
    return () => ro.disconnect();
  }, []);

  return (
    <>
      <ResizeHandle
        ref={handle}
        resizable={r}
        isReversed
        hasDivider
        label={`Resize ${label.toLowerCase()} panel`}
        onDoubleClick={() => r.resize(width)}
        // Astryx steps 10 px; the desk steps 24. Stopped in capture so its own step never runs.
        onKeyDownCapture={(e) => {
          if ((e.key !== "ArrowLeft" && e.key !== "ArrowRight") || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return;
          e.preventDefault();
          e.stopPropagation();
          // The panel sits on the right: the bar moving left makes it wider.
          r.resize(r.size + (e.key === "ArrowLeft" ? KEY_STEP : -KEY_STEP));
        }}
      />
      {/* The handle draws the line; padding keeps the inset a divided panel had (no divider collapses it). */}
      <LayoutPanel resizable={r} label={label} padding={4}>
        {children}
      </LayoutPanel>
    </>
  );
}
