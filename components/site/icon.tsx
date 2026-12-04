/* The one UI icon set (DESIGN.md, One Icon Set Rule): a 16 grid, 1.5 stroke, square ends, drawn in the text's colour.
   Decorative by default: the label next to it carries the meaning. Add a path here before drawing an icon anywhere else. */
const PATHS = {
  right: "M2 8h11.5M9 3.5 13.5 8 9 12.5",
  left: "M14 8H2.5M7 3.5 2.5 8 7 12.5",
  out: "M4 12l8-8M5.5 4H12v6.5",
  close: "M3.5 3.5l9 9M12.5 3.5l-9 9",
  check: "M2.5 8.5 6 12l7.5-8",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 16 }: { name: IconName; size?: 16 | 20 | 24 }) {
  return (
    <svg className="ic" viewBox="0 0 16 16" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      {/* pathLength 1: the Sent and Booked checks draw themselves (v3.css ok-draw, ds.css) */}
      <path d={PATHS[name]} pathLength={1} />
    </svg>
  );
}
