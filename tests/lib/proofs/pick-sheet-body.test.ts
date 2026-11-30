import { describe, expect, it } from "vitest";
import { pickSheetBody } from "@/lib/proofs/proof-desk";
import { cleanSettings } from "@/lib/proofs/proof-model";

const finals = [
  { id: "86616252", w: 4000 },
  { id: "86615815", w: 3200 },
];

describe("pickSheetBody", () => {
  it("turns the pick sheet's Copy values into covers, stars and the link-preview card", () => {
    const text = JSON.stringify({ g1: { covers: { "01": ["86615815"] }, stars: ["86616252"], preview: "86615815" } });
    const body = pickSheetBody(text, finals);
    expect(body).toEqual({ covers: { "01": ["86615815"] }, stars: ["86616252"], card: { id: "86615815", x: 0, y: 0, w: 3200 } });
    expect(cleanSettings(body!).card).toEqual({ id: "86615815", x: 0, y: 0, w: 3200 });
  });

  it("leaves the card alone without a preview, or when the preview is not a final", () => {
    expect(pickSheetBody(JSON.stringify({ g1: { covers: {}, stars: [] } }), finals)).not.toHaveProperty("card");
    expect(pickSheetBody(JSON.stringify({ g1: { stars: [], preview: "99999999" } }), finals)).not.toHaveProperty("card");
  });

  it("sends only the keys the paste has, so a preview alone keeps the saved covers and stars", () => {
    expect(pickSheetBody(JSON.stringify({ g1: { preview: "86616252" } }), finals)).toEqual({ card: { id: "86616252", x: 0, y: 0, w: 4000 } });
    expect(pickSheetBody(JSON.stringify({ g1: { stars: ["86616252"] } }), finals)).toEqual({ stars: ["86616252"] });
  });

  it("takes a bare {model: [ids]} as covers, and refuses text that is not JSON", () => {
    expect(pickSheetBody('{"01":["86615815"]}', finals)).toEqual({ covers: { "01": ["86615815"] } });
    expect(pickSheetBody("not json", finals)).toBeNull();
  });
});
