/** Spec work: shot for the portfolio, not hired by the brand. In a file of its own because work.ts reads it while it
    loads, and brand-blocks.ts imports work.ts. A block's own `spec` must agree (tests/lib/brand-blocks.test.ts). */
const SPEC = new Set(["oakley-x-nike", "diesel"]);

export const isSpec = (slug: string) => SPEC.has(slug);
