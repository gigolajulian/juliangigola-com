import Link from "next/link";
import { PageFoot } from "@/components/site/foot";
import { DISCIPLINES } from "@/lib/home/data";
import { Marks } from "@/components/site/duo";
import { AboutGallery } from "@/components/about/about-gallery";
import { LogoBand } from "@/components/about/logo-band";

/* JG V3 About (/about): portrait gallery, the justified bio, facts,
   What I do, the two CTAs, and the client marks as a grid. */

/* Locked copy (DESIGN.md, Bio). No soft hyphens: words stay whole, and the place names carry
   no-break spaces so they never split. */
const BIO =
  "I’m Julian Gigola, a photographer and creative director based in San Jose, California, specializing in editorial, commercial, and lifestyle photography. Since 2014 I’ve shot and directed fashion editorials, brand campaigns, cover art, and music videos. My work has been published in Wired. I’m Assyrian and came to the US from Iran, and living between cultures and seeing different parts of the world shaped how I look at people and how I photograph them. On most shoots I lead the creative direction, including casting and styling, and handle the retouching and color grading myself. I’m available for commissions worldwide.";

export function About() {
  return (
    <div className="v3 contents">
      <section className="v3page" id="p-about">
        <div className="about">
          <header className="ab-top">
            <h1 className="pg-t ab-say">Julian Gigola</h1>
          </header>
          <AboutGallery />
          <div className="ab-text">
            <p className="ab-bio">{BIO}</p>
            <dl className="facts">
              <div>
                <dt className="lbl mute">Based in</dt>
                <dd>SF Bay Area</dd>
              </div>
              <div>
                <dt className="lbl mute">Shooting</dt>
                <dd>12 years</dd>
              </div>
              <div>
                <dt className="lbl mute">Travel</dt>
                <dd>Worldwide</dd>
              </div>
            </dl>
            <div className="ab-block">
              <h2 className="lbl mute">What I do</h2>
              <ol className="svc">
                {DISCIPLINES.map((d, i) => (
                  <li key={d}>
                    <span className="lbl mute">{String(i + 1).padStart(2, "0")}</span>
                    {d}
                  </li>
                ))}
              </ol>
            </div>
            <div className="ctas">
              <Link className="btn fill" href="/contact/form">
                Inquire
              </Link>
              <Link className="btn" href="/portfolio">
                See the work
              </Link>
              <Link className="btn v4-m2p" href="/bts">
                Behind the scenes
              </Link>
            </div>
          </div>
        </div>
        <section className="ab-logos">
          <h2 className="lbl mute">Commissioned and published by</h2>
          <LogoBand>
            <Marks cell />
          </LogoBand>
        </section>
        <PageFoot />
      </section>
    </div>
  );
}
