/** Dollars for each photo past the included ones, in a new gallery (`DEFAULTS`, proof-model.ts; an earlier client's: terms.ts).
    Client-safe, and in its own file, since the booking page says it too. */
export const EXTRA_PHOTO = 25;

const COUNT = /^\d+ retouched photos$/;

/** Said while booking and in the confirmation (Julian, 2026-12-28), from a session's `includes`. None for a session with no
    count of retouched photos: graduation is "25 or more edited", digitals are unretouched. */
export function morePhotos(includes: string[] = []): string | undefined {
  const count = includes.find((x) => COUNT.test(x));
  return count && `${count} included. You can add more from your gallery for $${EXTRA_PHOTO} each.`;
}
