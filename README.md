# Spotter

**A gym buddy you text** — built for hostel and PG students who want to log sets, track protein, and follow a workout plan without opening an app.

Live app: [spotter-fitness-tracker.vercel.app](https://spotter-fitness-tracker.vercel.app)

## How to Try It

- **Texting (SMS/iMessage):** Text `START` to **+1 620 683 9270** (Linq sandbox; approved test numbers).
- **Web tester:** Open [spotter-fitness-tracker.vercel.app](https://spotter-fitness-tracker.vercel.app) and try the interactive tester right below `Text START`.
- **Web app:** Tap **Open app** to go straight to `/log` in guest mode (no sign-up required).

## Text Commands

- `START` — Welcome message + 6-character link code for app sync.
- `squat 3x8 50kg` (or `bench 60kg x8`) — Log sets, reps, and weight.
- `2 eggs and dal` or `chicken biryani 30p 700cal` — Log meals and macros.
- `TODAY` — Today's sets and food totals (IST).
- `PROTEIN` — Today's protein & calories vs 120g goal.
- `LAST <exercise>` — Last logged set for an exercise + +2.5kg progression tip.
- `WEEK` — Workouts and total sets in the last 7 days.
- `LINK` — Get your 6-character link code.
- `HELP` — Short list of every command.

## Features

- **Log (`/log`):** Set-by-set workout logging, rest timer, exercise library by muscle group (`Chest`, `Back`, `Shoulders`, `Biceps`, `Triceps`, `Legs`, `Abs`) with search & custom exercises, and active workout session persistence across tabs.
- **Diet (`/diet`):** Meal logging with protein and calorie macros, daily target progress, and Indian-gym friendly food parsing.
- **Plan (`/plan`):** 3 starter splits (`Full Body`, `Upper/Lower`, `Push Pull Legs`) plus a custom plan builder to create, edit, reorder, and delete days and exercises.
- **Progress (`/progress`):** Weekly volume, protein adherence, and lift history charts.
- **Text-to-App Sync:** Link your phone texts to the web app with a 6-character code (`Link texts`).

## Architecture

- **Frontend & SSR:** TanStack Start (React, Vite, Tailwind CSS) deployed on **Vercel**.
- **App Data:** **Lovable Cloud** (Supabase with RLS for anonymous or email sessions, with `localStorage` fallback in guest mode).
- **Texting Store:** Separate **Supabase** instance (`text_users`, `chat_turns`) for SMS/iMessage state.
- **Messaging:** **Linq** webhooks + outbound SMS/iMessage API.

### Linq Proof Endpoints

- `GET /api/health` — Service health & configuration check.
- `GET /api/turns` — Recent redacted `chat_turns` for verification.
- `POST /api/brain` — Web tester endpoint (same parser & read-back logic).
- `POST /api/linq-webhook` — Inbound Linq webhook handler.

## Security

- **Webhook verification:** Standard Webhooks signature verification with a **300s replay guard**.
- **Privacy:** Phone numbers are hashed with **HMAC-SHA256** (`SENDER_HASH_SECRET`) before storage; turns are redacted in public proof endpoints; no raw phone numbers or message bodies are logged.
- **Rate limiting:** 20 req/min/IP on `/api/text-sync` and `/api/text-sync/ack`.
- **Security headers:** `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`.

## Versions

- **v1:** Core workout & diet tracker with guest mode and Lovable Cloud sync.
- **v2:** Linq SMS/iMessage webhook, text parser, and web tester on `/`.
- **v3:** Text-to-app sync with 6-character link codes and `/api/text-sync`.
- **v4:** Starter workout plans (`Full Body`, `Upper/Lower`, `Push Pull Legs`), rest timer, and progress charts.
- **v5:** Active workout session persistence across tabs, exercise library by muscle, custom plan builder, and mobile polish.
- **v6:** Read-back text commands (`TODAY`, `PROTEIN`, `LAST`, `WEEK`, `HELP`), README, TypeScript & security hardening.

## Tools & AI Used

Lovable, Antigravity, Gemini, ChatGPT, Hark, Linq, Supabase, Vercel.

## Local Setup

1. Clone the repo and install dependencies:
   ```bash
   npm ci
   ```
2. Copy `.env.example` to `.env` and fill in your values.
3. Run the dev server or tests:
   ```bash
   npm run dev
   npm test -- --run
   ```

Required environment variable names (see `.env.example`):
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`
- `VITE_LINQ_PHONE_NUMBER`
- `TEXT_SUPABASE_URL`
- `TEXT_SUPABASE_SERVICE_ROLE_KEY`
- `LINQ_API_TOKEN`
- `LINQ_WEBHOOK_SECRET`
- `SENDER_HASH_SECRET`
- `CRON_SECRET`
