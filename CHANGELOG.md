# Changelog

> Note: Git tag `v7` corresponds to portal release `v5`.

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
