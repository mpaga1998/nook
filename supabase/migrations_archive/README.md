# Archived migrations

These files are the incremental changes applied to the production database
between March and July 2026, mostly by hand in the Supabase SQL editor. They
are kept for history only.

On 2026-12-03 the full live schema was captured in
`supabase/migrations/20260301173925_remote_schema.sql`, which supersedes all of
them. Do not move these back into `supabase/migrations/`: they would be applied
a second time on top of the baseline and fail.

New schema changes go in `supabase/migrations/` as new timestamped files.
