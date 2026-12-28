/** Dollars for each photo past the included ones, in a new gallery (`DEFAULTS`, proof-model.ts; an earlier client's: terms.ts).
    Client-safe, and in its own file, since the booking page says it too. */
export const EXTRA_PHOTO = 25;

const COUNT = /^\d+ retouched photos$/;

/** The photos a session promises, from its `includes`: 15, 3, or the 25 of "25 or more edited photos". None for digitals. */
export function photoCount(includes: string[] = []): number | undefined {
  const n = includes.map((x) => /^(\d+)(?: or more)? (?:retouched|edited) photos$/.exec(x)?.[1]).find(Boolean);
  return n ? Number(n) : undefined;
}

/** Said while booking and in the confirmation (Julian, 2026-12-28), from a session's `includes`. None for a session with no
    count of retouched photos: graduation is "25 or more edited", digitals are unretouched. */
export function morePhotos(includes: string[] = []): string | undefined {
  const count = includes.find((x) => COUNT.test(x));
  return count && `${count} included. You can add more from your gallery for $${EXTRA_PHOTO} each.`;
}
