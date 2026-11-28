import * as React from "react";

/* The shared page head of the design system preview (`?ds`, rule R1): a mono path line over the title,
   a meta row under it that ends in a hairline. Both stay out of sight without the flag (app/styles/ds.css). */

/** The path line: where the page sits, and a count or a note at the right. */
export const DsEye = ({ path, right }: { path: React.ReactNode; right?: React.ReactNode }) => (
  <p className="ds-eye lbl mute">
    <span>{path}</span>
    {right ? <span>{right}</span> : null}
  </p>
);

/** The meta row under the title. */
export const DsMeta = ({ children }: { children: React.ReactNode }) => <div className="ds-mt ds-hmt lbl mute">{children}</div>;
