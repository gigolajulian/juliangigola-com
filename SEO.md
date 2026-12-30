# SEO checklist

The running list for juliangigola.com, read by the `seo-next` skill. Research
and reasoning are in `HANDOFF-seo.md`. One line per item.

Robots policy: **Googlebot-Image allowed** (Julian, 2026-10-23, 191e46e6:
photos show in Google Images; the terms still bar training on them),
**Google-Extended allowed** (so Gemini can recommend the site). AI search
crawlers allowed, training crawlers blocked.

## Done

- /portraits title and description name the Bay Area; h1 unchanged (commit "Name the Bay Area in the /portraits title and description")
- BreadcrumbList on /portfolio/<slug>, /portfolio and /book, plus a CollectionPage on /portfolio (commit "Breadcrumb and CollectionPage JSON-LD")
- /contact/form is in the sitemap (indexable, self-canonical) (commit "Add /contact/form to the sitemap")
- Footer session links point at the landing pages (/portraits, /headshots, /graduation-photos, /model-digitals); the homepage Sessions screen already did (commit "Footer session links go to the landing pages")
- Booking pages for headshots, graduation, portraits, model digitals, music, brand, with title, description, FAQ, Service and Offer data (PR #5, f70fe63)
- Weddings booking page, /weddings (362a1b3)
- Booking pages render on a cache miss instead of 404 on Cloudflare (c78a863)
- robots.txt: Google-Extended allowed, Googlebot-Image blocked; terms updated (9c0242a)
- Hero line: "Based in the SF Bay Area. Available to travel worldwide" (3899399)
- Alt text on booking-page photos and homepage cover (PR #8, ef645fa, 8f5774f)
- Alt text everywhere else from discipline and credits, generated (8f5774f)
- Homepage: session links carry each booking page's heading (97d7d96, 7a932e6)
- Homepage meta description in Julian's words (4e545f2)
- About: sessions sentence in Julian's words (c9d43ad)
- Client logos: the company name as text in each logo link (975e7f4)
- Video stills: "Still from <title>" alt text (PR #13, 04551d1)
- Written alt text for every gallery frame, in `lib/work/work-data.ts` (jg-CONTENT) and `lib/work/alt-text.ts`, neutral wording, reviewed frame by frame (#104, #107, #108). Live check 2026-10-10: 109 /portfolio/ pages plus /headshots, 0 empty alts, 0 gendered words. Rules: one sentence, 8 to 18 words, what the frame shows only (the site appends project, discipline and credits), no skin or body.
- Live check 2026-10-02: 119 sitemap URLs all 200; www and http 301 to apex; real 404s; one h1, canonical and description on every checked page; no empty alts on home, booking pages or /portfolio
- Footer's hidden city text gone; the site description names only the SF Bay Area, the cities live in JSON-LD `areaServed` (lib/og/seo.ts) and San Jose has its own pages (checked 2026-11-21)
- Search numbers in /admin Traffic (Google) and the Agentic OS dashboard (Google and Bing), 2026-10-05
- Campus guide: "Best spots for SJSU grad photos" at /graduation-photos/sjsu, linked from /graduation-photos, in the sitemap, FAQ and breadcrumb data; copy signed off by Julian 2026-11-03. Uses only the SJSU frames (01-04, 13-15); 05-11 are USF and Sac State
- /book/<session> canonical points at its landing page (/book/headshots -> /headshots, graduation, studio digitals -> /model-digitals, portraits, weddings); sessions without one keep their own. Homepage "More about this session" goes to the landing page too (Julian 2026-11-29)

- Search Console check 2026-12-02 (2026-09-25 to 2026-11-30, the property's whole history): 17 clicks, 65 impressions; queries anonymized, so no query-level competing pages can be measured. Zero-click pages in the top 10 got new titles: project pages now "<NAME>, <kind>" with who made it in the description; Cover Art, Events and Automotive use their discipline titles (`DISCIPLINE_SEO`, orphaned since the discipline page was removed); /about is "About Julian Gigola | Photographer, SF Bay Area". Closes the old "portfolio titles are one formula" item.

- Structured data based in San Jose: the business `addressLocality` and the Person `homeLocation` are San Jose; San Francisco stays in `areaServed`. Julian: "i can travel to san francisco upon request, travel fees and extra charges apply" (2026-12-06)
- /portfolio/weddings out of the sitemap; its canonical /weddings is listed (2026-12-06)
- /graduation-photos booking photo: the written SJSU alt in place of "Graduation sample frame". The 4 empty alts there are the two door cards' photos (commissions, sessions), decorative beside their own headings and links, so they stay empty (2026-12-06)
- /graduation-photos/sjsu: Service node, provider the business, areaServed San Jose (2026-12-06)
- Google Business Profile verified (seen 2026-12-30): the listing is in the business `sameAs` (`GOOGLE_PROFILE`, lib/reviews.ts), and "Leave a review" is in the footer and in the client gallery after a download

## Next (code)

1. Campus guides: SCU and SF State, as data in `lib/graduation/campus-guides.ts` (SJSU is done). Live before January for spring commencement. Copy needs Julian's sign-off. No photos of mine at either yet.
2. Add Yelp to the business `sameAs` once there is a listing.
3. Session links wrap under "Book a session" at 1280px wide (layout, not ranking).

From the claude-seo audit, 2026-11-29 (each one measured on the live site the same day):

9. Service `areaServed` on /headshots, /portraits, /weddings lists Los Angeles and New York beside the Bay Area cities. Keep if the travel line is wanted there; otherwise Bay Area only.
12. Re-check Search Console around 2027-01-15 for /about, /portfolio/wired-magazine and /portfolio/coverart (titles changed 2026-12-02). Judge on clicks, not CTR: the whole site had 65 impressions from 2026-09-25 to 2026-11-30.
14. Lab only, check on a real phone before acting: main-thread blocking on mobile /portfolio (3.7 s) and /headshots (1.6 s) under 4x CPU slowdown. LCP and CLS are fine everywhere.

Checked and clean on 2026-11-29: 157 sitemap URLs all 200, redirects, canonicals, one h1 per page, security headers, server-rendered HTML, JSON-LD valid with no broken @id, /book controls all named. Optional and unproven, not planned: llms.txt, Content-Signal in robots.txt, Markdown delivery, WebMCP.

## Julian only

- Ask 5 to 10 past clients for Google reviews: the same words to everyone, nothing offered in return.
- Prices: headshots ($400) and portraits ($650) done, as are graduation ($400) and model digitals ($300): each Service Offer carries them as `minPrice` ("starting at") only, never a plain `price`. Julian: "i sell packages and upcharge clients based on what they want and thats a base price" (2026-12-06). Weddings stay quoted on request.
- Sitemaps done: Google read it 2026-10-05, 119 URLs, success; Bing has it: 119 URLs, crawled 2026-10-03; IndexNow on via Cloudflare Crawler Hints, 2026-10-05).
- Bing Places (import from Google), Apple Business Connect, Yelp.
- Directories: Thumbtack, Expertise.com, Peerspace, Wonderful Machine, ProductionHub, WeddingWire.
- Decide on photos for the Google profile (they help ranking; conflicts with keeping photos away from Google).
- Confirm copy Claude wrote: team headshots, campus spots, travel lines, weddings text (`lib/booking.ts`).
- AI scrapers blocked at the edge (done 2026-10-07): AI Crawl Control blocks the named training crawlers, and a custom rule "Block other scrapers" returns 403 to Diffbot, omgili, ImagesiftBot, img2dataset, AI2Bot, PanguBot, ICC-Crawler, Scrapy and python-requests. Checked with `curl -A`; Googlebot, Bingbot, OAI-SearchBot, PerplexityBot and browsers still get 200. Claude-User is also set to Block in AI Crawl Control.
- Cloudflare AI Crawl Control: checked 2026-11-29 with each user agent from this PC. OAI-SearchBot, ChatGPT-User, Claude-SearchBot, Claude-User, Bingbot, Googlebot: 200. **PerplexityBot: 403**, blocked by Cloudflare's managed rule "Block AI training crawlers for Bot Preference Sync disallow" (any request with that user agent). Fixed 2026-11-30: custom rule 2 "Allow Perplexity search (published IPs)" skips managed and Super Bot Fight Mode rules for PerplexityBot from the IPs in perplexity.ai/perplexitybot.json (list dated 2026-11-18). A fake PerplexityBot from any other IP is still blocked. If Perplexity adds IPs, update the rule. Check AI Crawl Control > Security for "Allowed" on PerplexityBot after its next visit.
- Search results for "headshot / graduation / wedding photographer san jose" are mostly directories (Thumbtack, Bark, Snappr, Zola, The Knot). Listings there do more than page changes for those searches (audit 2026-11-29, not live Google).
- /weddings shows no price while the FAQ asks what a wedding photographer costs. A "from" price is Julian's call.
- Monthly: Search Console, Bing AI Performance report, and ask ChatGPT, Gemini and Perplexity "best headshot photographer in San Jose".
