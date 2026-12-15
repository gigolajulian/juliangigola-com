import type { Metadata } from "next";
import { shareOg } from "@/lib/og/share";
import { Contact } from "@/components/contact/inquire";

export const metadata: Metadata = {
  title: "Inquire about a shoot",
  description: "Start a project or book a consultation. Campaigns, editorial, cover art, and press kits, in the San Francisco Bay Area.",
  alternates: { canonical: "/contact" },
  ...shareOg("Inquire", "Start a project or book a consultation: campaigns, editorial, cover art, and press kits in the Bay Area."),
};

export default function ContactPage() {
  return <Contact />;
}
