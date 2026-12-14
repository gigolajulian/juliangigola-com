import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { GiftBuy } from "@/components/booking/gift";
import { PageFoot } from "@/components/site/foot";
import { giftsUi } from "@/lib/flags/gifts";

/* Give a session (review A3): Stripe test mode only, and no page at all while gifts are off (lib/flags/gifts.ts). */
export const metadata: Metadata = {
  title: "Give a session",
  robots: { index: false },
};

export default function GiftPage() {
  if (!giftsUi()) notFound();
  return (
    <div className="v3 contents">
      <section className="v3page bk" id="p-flow">
        <GiftBuy />
      </section>
      <PageFoot bare />
    </div>
  );
}
