import type { AdminEditorProps } from "@/components/admin/editor/props";

/** What the Pages and work list draws: small, so the desk page carries it, not the editor's whole props. */
export type PagesWorkList = {
  projects: { slug: string; name: string; cover: string; color: string; frames: number; hidden: boolean }[];
  pages: { id: "home" | "clients" | "sessions" | "testimonials" | "contact"; label: string; meta: string }[];
};

const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** The list column's rows, from the editor's props: published state, as the last build has it. */
export function pagesWorkList({ projects, published, initial: c }: AdminEditorProps): PagesWorkList {
  const hidden = new Set(published.hidden);
  return {
    projects: projects.map((p) => ({
      slug: p.slug,
      name: p.name,
      cover: p.cover.src,
      color: p.cover.color,
      frames: p.images.length,
      hidden: hidden.has(p.slug),
    })),
    pages: [
      { id: "home", label: "Home", meta: `${n(c.featured.length, "selected project")}` },
      { id: "clients", label: "Clients", meta: `${c.clientsHome.length} on the homepage` },
      { id: "sessions", label: "Sessions", meta: n(c.sessions.length, "session type") },
      { id: "testimonials", label: "Quotes", meta: c.testimonials.length ? n(c.testimonials.length, "quote") : "None yet" },
      { id: "contact", label: "Contact", meta: c.bookingUrl ? "Booking link set" : "No booking link" },
    ],
  };
}
