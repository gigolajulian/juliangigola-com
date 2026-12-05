/** What the admin's CSV export can download (`lib/admin/export.ts`). Kept apart so the browser's picker never loads the server side. */
export const DATASETS = [
  "leads",
  "people",
  "invoices",
  "quotes",
  "payments",
  "galleries",
  "gallery-activity",
  "bookings",
  "enquiries",
  "tasks",
] as const;
export type Dataset = (typeof DATASETS)[number];
export const isDataset = (s: string): s is Dataset => (DATASETS as readonly string[]).includes(s);
