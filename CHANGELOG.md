# Changelog

> Note: Git tag `v7` corresponds to portal release `v5`.

## v5.1 — 18 Dec 2026
- Linq texting performance: immediate HTTP 200 webhook ack with `waitUntil` background processing, rule-based parser first (skipping Gemini when handled), 6 s Gemini timeout with no 503 retries, single Linq send per turn, module-level client reuse, parallelized DB reads, Vercel region/maxDuration config, and per-turn timings (`parseMs`, `dbMs`, `aiMs`, `sendMs`)
- Auth sign-up & guest upgrade: session-aware redirect to `/log`, separate `updateUser` email/password calls, reauth fallback, and friendly error messages

## v5 — 18 Dec 2026
- Linq SMS/RCS texting backend (`/api/linq/webhook`, `/api/turns`, `/api/health`, `/api/text-sync`, `/api/text-sync/ack`, `/api/brain`)
- Natural-language parser + Gemini AI intent classification with 6 s AI timeout and 12 s total deadline
- Exercise name normalization, fuzzy typo matching, Indian food lookup, and gram/ml scaling
- `TODAY`, `PROTEIN`, `LAST`, `WEEK`, `GOAL`, `UNDO`, `DELETE LAST`, `LINK`, `HELP`, and `STOP` opt-out
- Custom workout plans, exercise library, per-set/exercise delete with 6 s Undo toasts, and Supabase-backed rate limits

## v4 — 15 Dec 2026
- Public landing page (`/`) with Text `START` CTA and web tester
- Rest timer and workout session resume bar

## v3 — 14 Dec 2026
- Progress charts (workouts, protein, calories) and per-set logger

## v2 — 13 Dec 2026
- Guest mode (`localStorage`) alongside Lovable Cloud sync

## v1 — 13 Dec 2026
- Initial workout and meal tracker
