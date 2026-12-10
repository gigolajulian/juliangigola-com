-- The reply desk's store (D1 `jg-mail`, bound as MAIL_DB). Every person's words are sealed with LEADS_KEY
-- (`lib/seal.ts`) before they reach a row: the plain columns are ids, categories, states and times only.
-- Apply: npx wrangler d1 migrations apply jg-mail --remote

-- One email to hello@ (or one site enquiry) waiting for, or past, a reply.
CREATE TABLE mail (
  id TEXT PRIMARY KEY,          -- Gmail message id, or the enquiry's KV key
  thread TEXT,                  -- Gmail thread id, null for a site enquiry
  person TEXT NOT NULL,         -- the sender's sealer id (HMAC of the address), so delete-a-client finds every row
  category TEXT NOT NULL,       -- lib/leads/reply/sort.ts CATEGORIES
  state TEXT NOT NULL,          -- new | drafted | replied | not_lead
  received INTEGER NOT NULL,    -- ms since epoch
  sealed TEXT NOT NULL,         -- { from, name, subject, text }
  draft TEXT                    -- sealed { text, learned, price? }, once drafted
);
CREATE INDEX mail_state ON mail (state, received);
CREATE INDEX mail_person ON mail (person);

-- A past exchange the drafts learn from: what they wrote and what Julian answered.
CREATE TABLE examples (
  id TEXT PRIMARY KEY,
  person TEXT,                  -- sealer id when known, null for anonymised iCloud mail
  source TEXT NOT NULL,         -- hello (his hello@ replies) | sent (sent from the desk) | icloud (older personal mail)
  category TEXT NOT NULL,
  at INTEGER NOT NULL,
  sealed TEXT NOT NULL,         -- { incoming, reply, subject }
  vec TEXT NOT NULL             -- sealed embedding, number[]
);
CREATE INDEX examples_category ON examples (category, at);
CREATE INDEX examples_person ON examples (person);

-- Workers AI neurons spent per UTC day: the hard cap stops at 9,000 of the free 10,000.
CREATE TABLE meter (
  day TEXT PRIMARY KEY,
  neurons INTEGER NOT NULL
);
