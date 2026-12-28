---
name: External Neon migration safety
description: Guardrails for the external Neon database, which already contains unrelated legacy tables.
---

Treat the external Neon database as shared data. Never run `drizzle-kit push --force` or an unreviewed broad push against it. A normal push attempted to drop a sequence owned by an unrelated legacy table despite a `tablesFilter`; the operation stopped before removing it, and inspection confirmed the legacy table, sequence, and records remained intact.

**Why:** The app schema shares the database with pre-existing support and Telegram data that must not be overwritten or removed.

**How to apply:** Before schema changes, compare the migration plan against existing objects. Use explicit migrations scoped to the app's `crypto_*` tables, then verify unrelated tables, sequences, and records remain intact. Do not rely on `tablesFilter` to protect sequences.

If Neon’s migration preparation response is blocked by a security scan, assume it may already have created and migrated a temporary branch. Do not repeat the write to recover the missing response.

**Why:** A successful prepare can leave a temporary branch even when its migration ID is unavailable to the agent.

**How to apply:** Check branches and table schemas with read-only calls. Ask before applying a separately scoped transaction to the main branch or deleting the temporary branch.
