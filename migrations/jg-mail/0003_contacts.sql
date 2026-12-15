-- The Contacts tab: everyone on the desk (every lead, every person on a lead, every human who wrote to hello@),
-- with a role from the closed list in `lib/leads/reply/contacts.ts`. Like the reply desk's tables, the plain columns
-- are ids, roles, times and counts only; everything a person wrote or is (name, email, links, city, what, Julian's
-- notes and tags) is sealed with LEADS_KEY in `sealed`.
-- Apply: npx wrangler d1 migrations apply jg-mail --remote

CREATE TABLE contacts (
  person TEXT PRIMARY KEY,      -- the sealer id of their address (a lead with no address: the lead's own id), so delete-a-client finds the row
  role TEXT NOT NULL,           -- lib/leads/reply/contacts.ts ROLES
  role_by TEXT NOT NULL DEFAULT 'ai',  -- ai (keywords or the model) | you (Julian picked it: sync never changes it)
  first INTEGER NOT NULL,       -- ms since epoch, earliest sign of them
  last INTEGER NOT NULL,        -- ms since epoch, latest sign of them
  mail INTEGER NOT NULL DEFAULT 0,     -- emails seen from them
  last_in INTEGER NOT NULL DEFAULT 1,  -- 1 when the latest thing was theirs, 0 when it was Julian's reply
  hidden INTEGER NOT NULL DEFAULT 0,   -- Julian took them off the list
  lead TEXT,                    -- their lead's id, when they have one
  sealed TEXT NOT NULL          -- ContactBody: { name, email, links, city, what, notes, tags }
);
CREATE INDEX contacts_role ON contacts (role, last);
