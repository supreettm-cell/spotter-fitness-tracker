# Spotter Fitness Tracker

​Build Spotter, a mobile-first gym and protein tracker for college students (18–24). Tagline: "Text your sets, hit your protein." Use a dark slate/zinc theme with an energetic lime-green (#84CC16) accent, rounded cards, and friendly typography.

​Auth: Email/password signup and login using the connected Supabase Auth. Protect all app routes; include a logout button in the top header.

 ​Navigation: Mobile-first container (max-w-md mx-auto) with a sticky bottom navigation bar featuring 4 tabs: Log, Diet, Progress, and Plan.

 ​Supabase Schema & RLS: Create three tables with Row Level Security enabled (auth.uid() = user_id for all CRUD policies):

 ​workouts: id (uuid, pk), user_id (uuid, fk to auth.users), exercise_name (text), sets (int), reps (int), weight_kg (numeric), created_at (timestamptz, default now).

 ​meals: id (uuid, pk), user_id (uuid, fk to auth.users), meal_name (text), protein_grams (int), created_at (timestamptz, default now).

 ​user_settings: user_id (uuid, pk, fk to auth.users), daily_protein_goal (int, default 120).

 ​Log Tab: Form to add exercise_name, sets, reps, and weight_kg. List today’s logged workouts below with a delete icon button per item.

 ​Diet Tab: Editable daily protein goal input (upserts user_settings), a visual progress bar showing today's total protein_grams vs. goal, a form to add meal_name and protein_grams, and today's meal list with delete buttons.

​Progress & Plan Tabs: Clean "Coming Soon" placeholder cards for workout charts (Progress) and AI workout plans (Plan).

 ​States & Exclusions: Include loading spinners and helpful empty states. Do not include AI features, photo uploads, payments, SMS/texting, or push notifications.

This project was built with [Lovable](https://lovable.dev).

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/712db16f-1cda-412a-aa6e-b3d8712126f8).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
