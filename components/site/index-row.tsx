import * as React from "react";
import { pad } from "@/lib/utils";

/** The one index row of the design system preview (`?ds`, rule R3): a two-digit counter from 01, the
    title, a label at the right. Three spans, so it sits inside a link, a button or a list item. */
export const IndexRow = ({ n, title, right, on }: { n: number; title: React.ReactNode; right?: React.ReactNode; on?: boolean }) => (
  <span className={on ? "ds-ir on" : "ds-ir"}>
    <span className="i">{pad(n)}</span>
    <span className="t">{title}</span>
    {right ? <span className="r">{right}</span> : null}
  </span>
);
