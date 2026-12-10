-- One plain value per job: the sent-mail backfill's Gmail page token ("done" when finished). Kept in D1, not KV,
-- so a weeks-long backfill spends none of KV's 1,000 free writes a day.
CREATE TABLE cursor (
  job TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
