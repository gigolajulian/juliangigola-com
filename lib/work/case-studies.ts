/* The case studies: text sections set between a project's photos. Every word is Julian's and approved (2026-12-22 and 23): change none
   of it without his ok. A project's opening line is its Brief (lib/work/case-notes.ts). */
export type CaseSection = {
  /** How many of the page's photo blocks come before it (lib/work/spreads.ts). */
  after: number;
  title: string;
  text: string;
  /** Draws the lighting setup beside the text (components/portfolio/light-plan.tsx). */
  plan?: boolean;
};

export const CASE_STUDIES: Record<string, CaseSection[]> = {
  "wired-magazine": [
    {
      after: 0,
      title: "What they wanted",
      text: "WIRED’s photo department wrote to me in May 2024. They had new merch set to launch on May 15, and they wanted office life shot around the Bay Area, in places you wouldn’t expect a desk. It had to feel like the early internet era and a little surreal, with exaggerated angles, forced perspective, and pets. The pet was Zoey, a dog who wore one of the totes. They pulled photos from my Instagram to show me the look they wanted.",
    },
    {
      after: 1,
      title: "The idea",
      text: "I split the day between WIRED HQ and the sidewalks downtown. I picked downtown for how the skyscrapers look from the sidewalk. The rooftop at HQ was for the desk. I asked for a computer monitor and a keyboard up there to get the early internet feel, and we covered the table in office stuff. The models were WIRED staff, and they were amazing. They took direction, helped out, and were fun to work with.",
    },
    {
      after: 3,
      title: "The light",
      text: "Flash was my key light, both on the street and on the rooftop. The sun was the backlight, and it lit the rest of the scene too. Mark Tsui assisted me on the lighting.",
    },
  ],
  valgur: [
    {
      after: 0,
      title: "The idea",
      text: "Valgur already had a medieval look, and I photographed it the way I would one of my own editorials. The set designers built a custom platform for the two of them to stand on. Behind them, clouds drift across the background, an animation by our 3D designer, Nikoo Sheybani.",
    },
    {
      after: 1,
      title: "The light",
      text: "The clouds were projected onto the background. For the backlight, we hung a mirror above the pair and bounced an Aputure 1200x off it from beside the camera, which gives the beam you can see in the cover photo. I added a key on their left and a side light on their right. Phil Nguyen was the gaffer, with Ryan Yen as grip.",
      plan: true,
    },
  ],
  sago: [
    {
      after: 0,
      title: "The shoot",
      text: "SAGO Studio needed photos to promote their moto jacket on social media and in their online store. I wanted a lifestyle editorial look, so I photographed the jacket outdoors, in tall grass at sunset. I used a location I had already scouted, and I lit it with one key light. Tristan directed a video alongside the photos, with Seanie Tsunami as camera operator.",
    },
  ],
  paranoia: [
    {
      after: 0,
      title: "The light",
      text: "We worked through several lighting setups. The approach was colored light with a key on him, keeping the shadows contoured. I also projected the project’s title onto his cheek.",
    },
  ],
};

/** The case study after this one, in a loop. */
export const nextCase = (slug: string): string | undefined => {
  const all = Object.keys(CASE_STUDIES);
  const i = all.indexOf(slug);
  return i < 0 ? undefined : all[(i + 1) % all.length];
};
