/** What the DO keeps its records in: its own storage, or a Map in tests. */
export type Store = {
  get<T>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
  list<T>(opts: { prefix: string }): Promise<Map<string, T>>;
};

/** `take`: the day's count for `key`, one more if under `cap`. Called inside the lock's queue, so two never race. */
export async function takeQuota(store: Store, key: string, day: string, cap: number) {
  const k = `quota:${key}`;
  const held = await store.get<{ day: string; count: number }>(k);
  const count = held?.day === day ? held.count : 0;
  if (count >= cap) return { ok: false, count };
  await store.put(k, { day, count: count + 1 });
  return { ok: true, count };
}
