import { GuideView, guideMetadata } from "@/components/booking/guide";
import { SanJose } from "@/components/booking/san-jose";

/* /san-jose-photographer, its own layout (components/booking/san-jose.tsx): words in `GUIDE_PAGES` (`lib/booking/service-pages.ts`). */

export const metadata = guideMetadata("san-jose-photographer");

export default function SanJosePage() {
  return <GuideView slug="san-jose-photographer" body={(p) => <SanJose page={p} />} />;
}
