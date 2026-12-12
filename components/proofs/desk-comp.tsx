"use client";
/* The gallery type, and for model digitals the comp card's words. The client's delivery offers the builder from these. */
import * as React from "react";
import { VStack, HStack } from "@astryxdesign/core/Layout";
import { Button } from "@astryxdesign/core/Button";
import { Selector } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import type { Proof } from "@/lib/proofs/proof-model";

const LABELS = ["Height", "Chest", "Waist", "Inseam", "Neck", "Suit", "Sleeve", "Shoe", "Hair", "Eyes"];

type Act = (body: Record<string, unknown>, method?: string, done?: string) => Promise<void>;

export function GalleryKind({ p, act }: { p: Pick<Proof, "kind" | "comp">; act: Act }) {
  const start = () => ({
    name: p.comp?.name ?? "",
    role: p.comp?.role ?? "Model",
    ig: p.comp?.ig ?? "",
    stats: LABELS.map((l, i) => p.comp?.stats[i] ?? ([l, ""] as [string, string])),
  });
  const [c, setC] = React.useState(start);
  const saved = JSON.stringify(start());
  const stat = (i: number, j: 0 | 1, v: string) =>
    setC((o) => ({ ...o, stats: o.stats.map((s, n) => (n === i ? (j ? [s[0], v] : [v, s[1]]) : s)) as [string, string][] }));
  return (
    <VStack gap={3}>
      <Selector
        label="Gallery type"
        size="sm"
        value={p.kind ?? "standard"}
        onChange={(v) =>
          act({ kind: v }, "PATCH", v === "digitals" ? "Model digitals: the delivery offers a comp card." : "Standard gallery.")
        }
        options={[
          { value: "standard", label: "Standard" },
          { value: "digitals", label: "Model digitals (comp card)" },
        ]}
      />
      {p.kind === "digitals" ? (
        <VStack gap={2}>
          <Text type="supporting">The comp card on the delivery. Email comes from the gallery; empty stats are left off.</Text>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 12 }}>
            <TextInput label="Name on the card" value={c.name} onChange={(v) => setC((o) => ({ ...o, name: v }))} />
            <TextInput label="Role" value={c.role} onChange={(v) => setC((o) => ({ ...o, role: v }))} />
            <TextInput label="Instagram" isOptional value={c.ig} onChange={(v) => setC((o) => ({ ...o, ig: v }))} />
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 }}>
            {c.stats.map(([k, v], i) => (
              <HStack key={i} gap={2}>
                <TextInput label={`Stat ${i + 1}`} value={k} onChange={(x) => stat(i, 0, x)} />
                <TextInput label="Value" isOptional value={v} onChange={(x) => stat(i, 1, x)} placeholder={i === 0 ? "5′9″" : undefined} />
              </HStack>
            ))}
          </div>
          {JSON.stringify(c) !== saved ? (
            <HStack gap={2}>
              <Button
                label="Save comp card"
                isDisabled={!c.name.trim()}
                clickAction={() => act({ comp: c }, "PATCH", "Comp card saved.")}
              />
            </HStack>
          ) : null}
        </VStack>
      ) : null}
    </VStack>
  );
}
