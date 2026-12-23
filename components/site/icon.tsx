/* The one UI icon set (DESIGN.md, One Icon Set Rule): a 16 grid, 1.5 stroke, square ends, drawn in the text's colour.
   Decorative by default: the label next to it carries the meaning. Add a path here before drawing an icon anywhere else.
   An icon of two parts lists them apart: the second (class "k") is the part that moves (lock shackle, download arrow).
   Motion lives in app/styles/icons.css, keyed on data-ic. */
const PATHS = {
  right: ["M2 8h11.5M9 3.5 13.5 8 9 12.5"],
  left: ["M14 8H2.5M7 3.5 2.5 8 7 12.5"],
  out: ["M4 12l8-8M5.5 4H12v6.5"],
  close: ["M3.5 3.5l9 9M12.5 3.5l-9 9"],
  check: ["M2.5 8.5 6 12l7.5-8"],
  search: ["M11.25 7a4.25 4.25 0 1 1-8.5 0 4.25 4.25 0 0 1 8.5 0ZM10.1 10.1l3.65 3.65"],
  lock: ["M3 7.25h10V14H3Z", "M5.25 7.25V5a2.75 2.75 0 0 1 5.5 0v2.25"],
  download: ["M2.5 10.5v3h11v-3", "M8 2v8M4.5 6.5 8 10l3.5-3.5"],
  down: ["M3.5 6 8 10.5 12.5 6"],
  // the booking's views: one calendar page holding one day, a row of days, a grid of days
  day: ["M2 3.5h12V14H2ZM2 6.25h12M5 1.5v2M11 1.5v2", "M5 9.4h6M5 10.9h6"],
  week: ["M2 3.5h12V14H2ZM2 6.25h12M5 1.5v2M11 1.5v2", "M5 8.4v3.5M8 8.4v3.5M11 8.4v3.5"],
  month: ["M2 3.5h12V14H2ZM2 6.25h12M5 1.5v2M11 1.5v2", "M4.25 8.75h1.5M7.25 8.75h1.5M10.25 8.75h1.5M4.25 11.5h1.5M7.25 11.5h1.5M10.25 11.5h1.5"],
  heart: ["M8 13.25 2.75 8A3.2 3.2 0 0 1 8 4.4a3.2 3.2 0 0 1 5.25 3.6Z"],
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 16 }: { name: IconName; size?: 16 | 20 | 24 }) {
  return (
    <svg className="ic" data-ic={name} viewBox="0 0 16 16" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      {/* pathLength 1: the Sent and Booked checks draw themselves (v3.css ok-draw, ds.css) */}
      {PATHS[name].map((d, i) => (
        <path key={i} className={i ? "k" : undefined} d={d} pathLength={1} />
      ))}
    </svg>
  );
}

/* The header menu button's mark: two lines that close to the middle, then turn into the close icon's X (icons.css).
   Each line sits in its own group so it can move first and turn second, which keeps the X even. */
export function BurgerIcon() {
  return (
    <svg className="ic ic-burger" viewBox="0 0 16 16" width={20} height={20} fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <g className="rt">
        <path className="t" d="M1.65 5.5h12.7" />
      </g>
      <g className="rb">
        <path className="b" d="M1.65 10.5h12.7" />
      </g>
    </svg>
  );
}
