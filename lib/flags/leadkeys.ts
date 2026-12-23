/* Keyboard triage on Today (J, K, Enter, E, H, Z and /) and filters in the desk's search (`stage:quoted source:ig is:late`).
   On a lead's page E is then Done and H is Snooze; Archive stays in its menu.
   Off by default: NEXT_PUBLIC_LEAD_KEYS=1 at build time turns it on. Phones get the search only: their swipes stay as they are.
   Local test: NEXT_PUBLIC_LEAD_KEYS=1 in .env.local, then restart `next dev`. Tests flip it with vi.mock. */
export const LEAD_KEYS = process.env.NEXT_PUBLIC_LEAD_KEYS === "1";
