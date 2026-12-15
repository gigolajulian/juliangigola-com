// jsdom lacks the browser APIs the site's components touch on mount.
import { afterAll, afterEach, vi } from "vitest";
import { cleanup } from "@testing-library/react";
import { loadGsap } from "@/lib/motion/gsap-lazy";

afterEach(cleanup);
// The picker warms gsap with a dynamic import; settle it before jsdom is torn down, or CI fails with EnvironmentTeardownError.
afterAll(() => loadGsap());

class Observer {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
}
Object.assign(globalThis, { IntersectionObserver: Observer, ResizeObserver: Observer });

// jsdom 31.2 ships a real matchMedia (light scheme, fine pointer and hover true, listener methods on the prototype). The suite assumes
// every query is false and the list is a plain object that tests can spread, so always install the stub.
{
  window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addListener() {},
      removeListener() {},
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent: () => false,
    }) as MediaQueryList;
}
window.scrollTo = () => {};
// The home's motion engine and the header's ink run on every client mount.
if (!document.fonts) Object.defineProperty(document, "fonts", { value: { ready: Promise.resolve() }, configurable: true });
if (!document.elementsFromPoint) document.elementsFromPoint = () => [];
HTMLCanvasElement.prototype.getContext = (() => null) as never;
// Cloudflare's Turnstile never loads in jsdom, and it is on for every form (components/turnstile.tsx): a stand-in that passes
// unseen at once, as it does for a normal visitor, so a form sends with a token.
{
  let pass: ((token: string) => void) | undefined;
  window.turnstile = {
    render: (_el, o) => ((pass = o.callback as typeof pass), "w1"),
    execute: () => queueMicrotask(() => pass?.("test-token")),
    reset: () => {},
    remove: () => {},
  };
}

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push() {}, replace() {}, back() {}, forward() {}, refresh() {}, prefetch() {} }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
  redirect() {},
  notFound() {},
}));
