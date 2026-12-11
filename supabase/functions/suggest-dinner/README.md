# suggest-dinner: one-time setup

The Suggestion screen calls this function with the ingredients the user confirmed.
It loads the household profile, asks Claude for ONE dinner, and checks the answer
against the household's allergies before sending it back. The Anthropic API key
stays on the server (the same `ANTHROPIC_API_KEY` secret that `detect-ingredients` uses).

## Deploy from the Supabase Dashboard (no terminal needed)

1. Supabase Dashboard → your project → **Edge Functions** → **Deploy a new function** →
   **Via Editor**.
2. Name it exactly `suggest-dinner`.
3. Delete the example code, paste the whole of `supabase/functions/suggest-dinner/index.ts`,
   and click **Deploy function**.
4. Nothing else to set up: the `ANTHROPIC_API_KEY` secret is shared by all functions.

After changing `index.ts`, paste it again and redeploy, the same way.

## Or from a terminal

`npx supabase functions deploy suggest-dinner --project-ref YOUR-PROJECT-ID`

## Dinner photos (Unsplash or Pexels, free)

The function also finds a food photo of a similar dish on a free stock-photo site.
It tries **Unsplash** first, then **Pexels**; a key for either one is enough. The keys
are secrets, like the Anthropic key: they stay in Supabase and never go into the app.

**Unsplash** (recommended; Pexels has paused new keys):
1. Sign up at https://unsplash.com/developers → **Your apps** → **New Application**,
   accept the terms, name it "Dinner Decider".
2. Copy the **Access Key** (not the Secret key).
3. Supabase Dashboard → your project → **Edge Functions** → **Secrets** → add
   `UNSPLASH_ACCESS_KEY` with that value → Save.

New Unsplash apps are in "demo" mode: 50 photo searches an hour, fine for testing.
Before launch, click **Apply for production** on the app's page (free) for 5,000 an hour;
Unsplash checks that the app shows the photographer credit, which it does.

**Pexels** (if you have a key): add it as the secret `PEXELS_API_KEY`.

Then redeploy `suggest-dinner` (paste `index.ts` again, as above).

Without any key, dinners still work: the app shows the dish name on a coloured card.
The app shows "Photo: <name> on Unsplash" (or Pexels), the credit those sites ask for.
The photo is of a *similar* dish, not the exact recipe.

## Family members

If the `family_members` table exists (`supabase/migrations/20261212000000_create_family_members.sql`),
the function also reads it:

- The allergies of **every** family member are added to the household allergies, even for
  someone who isn't eating tonight (leftovers get shared).
- The people switched on as "eating tonight" set how many to cook for, and their likes and
  "won't eat" foods go to Claude.

If that table hasn't been created yet, the function works from the household profile alone.

## Past dinners and ratings

If the `cooked_dinners` table exists (`supabase/migrations/20261213000000_create_cooked_dinners.sql`),
the function sends Claude the last 30 dinners with their stars, tags and notes. Claude avoids
anything rated badly or tagged "Not again", avoids repeating a dinner from the last 3 days,
and may bring back dinners the family loved. If the table is missing, it simply skips this.

## How allergies are enforced

1. Confirmed ingredients that match an allergy are removed before Claude sees them.
2. Claude is told the allergies are absolute, including hidden sources (pesto, soy sauce…).
3. Every word of Claude's answer (name, steps, shopping list and full ingredient list) is
   checked against each allergy and common foods that contain it. If anything matches,
   Claude is asked once for a different dinner; if that fails too, the app shows an error
   instead of an unsafe dinner. Rejections are logged (Edge Functions → suggest-dinner → Logs).

The word check is deliberately cautious, so it can occasionally reject a safe dish
(for example a "cashew cream" sauce for a dairy allergy). That only costs a retry.
It is a safety net, not a guarantee: always read the ingredients if an allergy is severe.
