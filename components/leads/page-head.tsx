"use client";

/* ── One page head for every Leads desk screen ────────────────────
 * Title (the menu word), one mono line under it, the tabs under that, and
 * the actions on the right, bottom-aligned. The desk's section tabs
 * (Calendar / Hours, Stripe / Invoices / Licences, ...) arrive through
 * `SectionTabs` and sit in the same place on every page of the section.
 * ─────────────────────────────────────────────────────────────── */

import * as React from "react";
import { HStack, LayoutHeader, StackItem, VStack } from "@astryxdesign/core/Layout";
import { Heading, Text } from "@astryxdesign/core/Text";

/** The tab row of the section a page belongs to; the desk sets it, the page head draws it. */
export const SectionTabs = React.createContext<React.ReactNode>(null);

/** Daylight (lib/flags/daylight.ts) is on: pages that draw their own head or grid read it here. */
export const Daylit = React.createContext(false);

/** The mono line under a title: sentence case, no letter-spacing. */
export function Meta({ children }: { children: React.ReactNode }) {
  return (
    <Text type="code" size="xsm" color="secondary" weight="medium">
      {children}
    </Text>
  );
}

/** `tabs`: this page's own row, under the section's row if there is one. `actions`: right side, bottom-aligned. */
export function PageHead({
  title,
  meta,
  tabs,
  actions,
}: {
  title: React.ReactNode;
  meta?: React.ReactNode;
  tabs?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  const section = React.useContext(SectionTabs);
  if (React.useContext(Daylit))
    return (
      <LayoutHeader>
        <div className="jgp">
          <div className="jgp-t">
            <h1>{title}</h1>
            {meta ? <div className="jgp-m">{meta}</div> : null}
          </div>
          {actions ? <div className="jgp-a">{actions}</div> : null}
          {section || tabs ? (
            <div className="jgp-r">
              {section}
              {tabs}
            </div>
          ) : null}
        </div>
      </LayoutHeader>
    );
  return (
    <LayoutHeader>
      <VStack gap={3}>
        <HStack gap={3} vAlign="end">
          <StackItem size="fill" style={{ minWidth: 0 }}>
            <VStack gap={0}>
              <Heading level={1} weight="bold">
                {title}
              </Heading>
              {typeof meta === "string" ? <Meta>{meta}</Meta> : meta}
            </VStack>
          </StackItem>
          {actions ? (
            <HStack gap={2} vAlign="center">
              {actions}
            </HStack>
          ) : null}
        </HStack>
        {section || tabs ? (
          <VStack gap={2}>
            {section}
            {tabs}
          </VStack>
        ) : null}
      </VStack>
    </LayoutHeader>
  );
}
