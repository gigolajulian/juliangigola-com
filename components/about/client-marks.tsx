import { LensEdges } from "@/components/effects/edges";
import { LogoBand } from "@/components/about/logo-band";
import { Marks } from "@/components/site/duo";

/* The client marks off the homepage (mock "Client logos", 2026-12-27). Server only: the marks' data stays out of the
   client bundle, so a client page (/brand-inquiry) takes them as children. Styles: v3.css `.cg`, v4pages.css `.ab-logos`. */

const LABEL = "Commissioned and published by";

/** Still, in ink: five across, two on a phone. `row`: one line of them, for beside a form. */
export function ClientGrid({ row }: { row?: boolean }) {
  return (
    <section className={row ? "cg cg-row" : "cg"} aria-label="Clients">
      <h2 className="lbl">{LABEL}</h2>
      <div className="lg">
        <Marks cell />
      </div>
    </section>
  );
}

/** The drifting bar, under a city page's opening. */
export function ClientBar() {
  return (
    <section className="ab-logos" aria-label="Clients">
      <h2 className="lbl">{LABEL}</h2>
      <LensEdges kind="logos">
        <LogoBand>
          <Marks cell />
        </LogoBand>
      </LensEdges>
    </section>
  );
}
