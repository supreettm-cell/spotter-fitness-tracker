# Spotter: a gym buddy you text

A no-friction workout and protein tracker for hostel and PG students — text what you lifted or ate, or open the app to see charts and plans.

**Merry Shipmas 2026 · Main Challenge: Linq · One Text Away**

## Try it

- **Text:** `START` to **+1 620 683 9270**
- **Web tester & app:** https://spotter-fitness-tracker.vercel.app
- **Demo video:** `VIDEO_LINK`

## 30-second judge check

1. Tap **Text START** on the landing page (or text `START` to `+1 620 683 9270`).
2. Send `squat 3x8 60kg`, then `PROTEIN`.
3. Inspect `/api/turns`, `/api/health`, and try the web tester on `/`.

## Text commands

| Command / Example | What it does |
| --- | --- |
| `START` | Opt in and get your 6-char link code |
| `squat 3x8 60kg` / `bench 3x8 40kg 45kg 50kg` | Log sets, reps, weight (supports natural language & typos) |
| `2 eggs 12p` / `ate 200g chicken breast` / `200 ml milk` | Log food & macros (Indian foods + gram/ml scaling) |
| `TODAY` | Today's sets grouped by exercise + food totals |
| `PROTEIN` | Today's protein vs your daily goal |
| `LAST squat` | Most recent logged set for that exercise |
| `WEEK` | 7-day workout & protein summary |
| `GOAL 150` | Set your daily protein goal (default `120g`) |
| `UNDO` | Void the last logged workout or meal |
| `DELETE LAST bench` | Void the most recent set of that exercise |
| `LINK` | Get your 6-char link code to sync texts to the app |
| `HELP` | Short command reference |
| `STOP` | Unsubscribe (`STOPALL`, `UNSUBSCRIBE`, `CANCEL`, `END`, `QUIT`) |

## Architecture

```text
Linq SMS/RCS
   │
   ▼
Vercel (/api/linq/webhook) ──► Rule Parser + Gemini AI ──► Texting Supabase (chat_turns, text_users, rate_limits)
                                                                       │
                                                                 6-char link code
                                                                       ▼
App (/log, /diet, /progress, /plan) ◄────────────────────────── Lovable Cloud (workouts, meals, plans)
```

## Linq proof endpoints & security

- **Endpoints:** `POST /api/linq/webhook`, `GET /api/turns`, `GET /api/health`, `GET /api/text-sync`, `POST /api/text-sync/ack`, `POST /api/brain`
- **Webhook verification:** Standard Webhooks HMAC signature with 300 s replay window.
- **Privacy:** HMAC-SHA256 sender hashes (`u_...`), redacted `/api/turns`, no raw phone numbers or message text in logs.
- **Abuse & opt-out:** Supabase-backed rate limits (20/min per IP on `/api/brain`, `/api/text-sync`, `/api/text-sync/ack`; 30/min per sender on webhook) and `STOP` opt-out (`text_users.opted_out`).

## Versions (portal)

- **v1:** Core workout & meal tracker
- **v2:** Guest mode (localStorage) + cloud sync
- **v3:** Progress charts and per-set logger
- **v4:** Public landing page, Text `START`, and rest timer
- **v5:** Linq texting backend, natural-language & Gemini AI replies, text-to-app sync, custom plans, exercise library, and QA fixes
- **v6:** AI question routing with fallback, sign-in and guest upgrade fixes, mixed workout + food texts, protein GOAL sync, deploy fixes
## Tools & AI used

Lovable · Antigravity · ChatGPT · Hark · Gemini API · Linq · Supabase · Vercel

## Known limits

- **Linq sandbox:** US numbers are supported officially; international numbers via RCS may be unreliable.
- **Free-tier Gemini:** Can occasionally be busy or rate-limited; the rule parser and built-in tips fall back automatically within the 12 s request deadline.
