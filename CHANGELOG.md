# Changelog

## v6
- Added read-back text commands (`TODAY`, `PROTEIN`, `LAST <exercise>`, `WEEK`, `HELP`) using IST (`Asia/Kolkata`) and `chat_turns`.
- Added read-back chips to the web tester and updated the `START` welcome message.
- Replaced `README.md` with project documentation, added `.env.example`, and replaced `roadmap.md` with `CHANGELOG.md`.
- Removed duplicate `src/routes/api/webhooks/linq.ts`, fixed TypeScript errors, added rate limiting to `POST /api/text-sync/ack`, and added security headers.

## v5
- Persisted active workout sessions in `localStorage` across tab switches with a global "Workout in progress, Resume" bar.
- Added `src/lib/exercises.ts` exercise library by muscle group with search and custom exercise support.
- Added custom plan builder on `/plan` with day/exercise reordering and editing.
- Polished mobile UI (390px) and added feature cards on `/`.

## v4
- Added starter workout plans (`Full Body`, `Upper/Lower`, `Push Pull Legs`), rest timer, and progress charts.

## v3
- Added text-to-app sync with 6-character link codes (`/api/text-sync`).

## v2
- Added Linq SMS/iMessage webhook, workout/food text parser, and web tester on `/`.

## v1
- Initial release: workout & diet tracker with guest mode and Lovable Cloud sync.
