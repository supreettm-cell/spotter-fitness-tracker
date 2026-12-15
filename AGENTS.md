<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `get_connector_setup_url` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Spotter rules
- Tracker pages are public under src/routes/_app/ with no auth gate, and / is the public landing page (src/routes/index.tsx) linking to /log; why: guest tracking must start immediately and judges need a pitch page.
- The texting number is read only through getLinqPhoneNumber and links are built only with buildSmsStartHref, both in src/lib/sms.ts; why: one source for the number, never hardcoded.
- Cloud data uses the browser Supabase client with RLS for anonymous or email sessions; when anonymous auth is unavailable, src/lib/tracker-store.ts persists the same operations in localStorage; why: immediate tracking must work in either mode.
- App tables store user_id as plain uuid defaulting to auth.uid(), no FK to auth.users; why: platform rule for app tables.
- "Today" means since local midnight (src/lib/day.ts); why: matches what the student sees on their phone.
- Workout logging saves one row per set (sets = 1) in workouts; older rows with sets > 1 are expanded via src/lib/workout-log.ts expandSets; why: no extra workout tables allowed.
