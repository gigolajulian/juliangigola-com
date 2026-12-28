import Image from "next/image";
import Link from "next/link";
import { Icon } from "@/components/site/icon";
import { PageFoot } from "@/components/site/foot";
import { Doors } from "@/components/site/doors";
import { Marks } from "@/components/site/duo";
import { LogoBand } from "@/components/about/logo-band";
import { FlipTiles } from "@/components/booking/flip-tiles";
import { framesAt, type GuidePage } from "@/lib/booking/service-pages";
import { SESSIONS, type SessionSlug } from "@/lib/booking/catalog";
import { depositFor } from "@/lib/leads/deposit-terms";

/* /san-jose-photographer, its own layout (Julian approved the mock, 2026-12-06): the title and the
   full-length Aegis frame, the client marks, What I shoot as six turning tiles, the city from
   above, four sessions to book, the range, how booking works, then the doors. The lead, Where and
   Questions are `GUIDE_PAGES`' words (`lib/booking/service-pages.ts`). */

/** A place name stays whole on one line. */
const whole = (t: string) => t.replace(/San (Francisco|Jose)|Santa (Clara|Cruz)/g, (m) => m.replace(" ", " "));
const at = (dir: string, ...ns: string[]) => framesAt(ns.map((n) => `/work/${dir}/${n}.jpg`)).map((t) => t.frame);

const SHOOT = [
  {
    name: "Portraits",
    note: "Studio portraits",
    href: "/portraits",
    frames: [...at("opal", "01"), ...at("serif", "01"), ...at("aether", "11"), ...at("solitude", "01")],
  },
  { name: "Headshots", note: "For work and casting", href: "/headshots", frames: at("headshots", "01", "02", "03", "04") },
  { name: "Graduation", note: "On campus or in the studio", href: "/graduation-photos", frames: at("graduation", "01", "03", "02", "06") },
  {
    name: "Studio digitals",
    note: "Polaroids for agencies",
    href: "/model-digitals",
    frames: [...at("abril", "03"), ...at("giselle-studio-digitals", "12"), ...at("mya", "01"), ...at("zoe", "05")],
  },
  { name: "Weddings", note: "Editorial, full day", href: "/weddings", frames: at("weddings", "01", "02", "07", "25") },
  {
    name: "Editorial, brand & music",
    note: "Commissions",
    href: "/portfolio",
    frames: [...at("i-wanna-be-a-human", "02"), ...at("iris", "07"), ...at("stratus-lookbook-vol-1", "03"), ...at("paradox", "01")],
  },
];

/* The four sessions that take a deposit and a date online; price and deposit from the catalog. */
const BOOK: { slug: SessionSlug; title: string; line: string; photo: string; pos: string; cta: string }[] = [
  {
    slug: "portraits",
    title: "Portraits",
    line: "One hour in the studio or on location, two looks, 15 retouched photos, and crops for web and print.",
    photo: "/work/sonder/01.jpg",
    pos: "50% 30%",
    cta: "Book portraits",
  },
  {
    slug: "headshots",
    title: "Headshots",
    line: `Every select cropped for web and print, ready in ${SESSIONS.headshots.turnaround}.`,
    photo: "/work/headshots/05.jpg",
    pos: "50% 20%",
    cta: "Book headshots",
  },
  {
    slug: "graduation",
    title: "Graduation",
    line: "90 minutes on campus at SJSU or Santa Clara, two outfit changes, no travel fee.",
    photo: "/work/graduation/04.jpg",
    pos: "50% 30%",
    cta: "Book graduation",
  },
  {
    slug: "studio-digitals",
    title: "Studio digitals",
    line: `Clean studio frames in fitted basics, ready in ${SESSIONS["studio-digitals"].turnaround}.`,
    photo: "/work/taneka/09.jpg",
    pos: "40% 50%",
    cta: "Book digitals",
  },
];

const RANGE = framesAt(
  ["wired-magazine", "luna", "metamorphosis", "entangled", "lightbeam", "valgur", "mirage", "redtide", "true-grit", "cyber1a"].map(
    (p) => `/work/${p}/01.jpg`,
  ),
);
const [HERO] = at("aegis", "03");
const [AERIAL] = at("places", "08");

export function SanJose({ page }: { page: GuidePage }) {
  return (
    <div className="v3 contents">
      <section className="v3page" id="p-sj">
        <div className="sj-hero">
          <div className="sj-copy">
            <p className="lbl mute sj-path">Julian Gigola · Bay Area</p>
            <h1 className="sj-h1">
              <span>Photographer</span> <span>in&nbsp;San&nbsp;Jose</span>
            </h1>
            <p className="sj-lead">{whole(page.lead)}</p>
            <div className="ctas">
              <Link className="btn fill" href="/book">
                Book a session
              </Link>
              <Link className="btn" href="#shoot">
                See the work
              </Link>
            </div>
          </div>
          <figure className="sj-photo">
            <div className="frame">
              <Image
                src={HERO.src}
                alt={HERO.alt || "Aegis, by Julian Gigola"}
                fill
                priority
                sizes="(max-width: 860px) 100vw, 40vw"
                style={{ objectFit: "cover", background: HERO.color }}
              />
            </div>
            <figcaption className="lbl mute">Aegis · shot in the studio</figcaption>
          </figure>
        </div>

        <section className="ab-logos sj-logos" aria-label="Clients">
          <h2 className="lbl mute">Commissioned and published by</h2>
          <LogoBand>
            <Marks cell />
          </LogoBand>
        </section>

        <section className="sj-sec" aria-labelledby="shoot">
          <div className="sj-head">
            <h2 id="shoot">What I shoot</h2>
            <p>Studio and location, for people, artists, and brands.</p>
          </div>
          <FlipTiles tiles={SHOOT} />
        </section>

        <section className="sj-band" aria-labelledby="sj-here">
          <Image
            src={AERIAL.src}
            alt={AERIAL.alt || "San Jose from above"}
            fill
            sizes="100vw"
            style={{ objectFit: "cover", background: AERIAL.color }}
          />
          <div className="sj-band-copy">
            <h2 id="sj-here">Based in San&nbsp;Jose</h2>
            <p>The studio is here. I also cover Santa&nbsp;Clara, Sunnyvale, Campbell, Los&nbsp;Gatos, and Palo&nbsp;Alto.</p>
          </div>
        </section>

        <section className="sj-sec" aria-labelledby="book4" id="book">
          <div className="sj-head">
            <h2 id="book4">Book a time online</h2>
            <p>Four sessions take a deposit and a date on the spot. Everything else starts with a quote.</p>
          </div>
          <div className="sj-book">
            {BOOK.map((b) => {
              const s = SESSIONS[b.slug];
              return (
                <article key={b.slug}>
                  <div className="ph">
                    <Image
                      src={b.photo}
                      alt=""
                      fill
                      sizes="(max-width: 860px) 50vw, 25vw"
                      style={{ objectFit: "cover", objectPosition: b.pos }}
                    />
                  </div>
                  <div className="body">
                    <div className="top">
                      <h3>{b.title}</h3>
                      {s.from != null ? (
                        <b className="usd">
                          ${s.from}
                          <small>${depositFor(s.cal?.split("/")[1] ?? "")} deposit</small>
                        </b>
                      ) : null}
                    </div>
                    <p>{whole(b.line)}</p>
                    <Link className="go" href={`/book/${b.slug}`}>
                      {b.cta}
                      <span aria-hidden>
                        <Icon name="right" />
                      </span>
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        <section className="sj-sec" aria-labelledby="range">
          <div className="sj-head">
            <h2 id="range">More of my work</h2>
            <p>Studio, night, color, and editorial. All shot by me, most of it in the Bay Area.</p>
          </div>
          <div className="sj-strip">
            {RANGE.map((t) => (
              <Link key={t.frame.src} href={t.href}>
                <div className="ph">
                  <Image
                    src={t.frame.src}
                    alt={t.frame.alt || t.caption}
                    fill
                    sizes="(max-width: 860px) 72vw, 30vw"
                    style={{ objectFit: "cover", background: t.frame.color }}
                  />
                </div>
                <span className="lbl mute">{t.caption}</span>
              </Link>
            ))}
          </div>
          <div className="sj-strip-foot">
            <span className="lbl mute">Ten frames from ten projects</span>
            <Link className="lbl" href="/portfolio">
              See the portfolio
            </Link>
          </div>
        </section>

        <section className="sj-sec" aria-labelledby="how">
          <div className="sj-head">
            <h2 id="how">How booking works</h2>
          </div>
          <ol className="sj-steps">
            <li>
              <span className="n">1</span>
              <div>
                <h3>Pick a time</h3>
                <p>
                  Pick a session and a time on my <Link href="/book">Book a session</Link> page.
                </p>
              </div>
            </li>
            <li>
              <span className="n">2</span>
              <div>
                <h3>Hold the date</h3>
                <p>Pay the deposit by card to hold the date. I send the studio address when I confirm with you after you book.</p>
              </div>
            </li>
            <li>
              <span className="n">3</span>
              <div>
                <h3>Shoot</h3>
                <p>The balance is due after the shoot.</p>
              </div>
            </li>
          </ol>
          <p className="sj-aside">
            For weddings and commissions, book a 15-minute call or send the details through the <Link href="/contact/form">Inquire</Link>{" "}
            form.
          </p>
          <div className="sj-wq">
            <div>
              <h3 className="lbl mute">Where</h3>
              <ul className="sj-rows">
                {page.where.map((w) => (
                  <li key={w.name}>
                    <b>{whole(w.name)}</b>
                    <span className="mute">{whole(w.note)}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="lbl mute">Questions</h3>
              <div className="sj-rows">
                {page.faqs.map((f) => (
                  <details key={f.q}>
                    <summary>
                      <b>{whole(f.q)}</b>
                      <span className="plus" aria-hidden>
                        +
                      </span>
                    </summary>
                    <p>
                      {f.link ? (
                        <>
                          {whole(f.a.split(f.link.label)[0])}
                          <Link href={f.link.href}>{f.link.label}</Link>
                          {whole(f.a.split(f.link.label)[1] ?? "")}
                        </>
                      ) : (
                        whole(f.a)
                      )}
                    </p>
                  </details>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Julian's door frames for this page (mock v3), reframed in v3.css. */}
        <Doors photos={{ commissions: "/work/liminal/01.jpg", book: "/work/novocaine/01.jpg" }} oneButton />
        <PageFoot />
      </section>
    </div>
  );
}
