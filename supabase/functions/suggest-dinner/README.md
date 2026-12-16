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

## Dinner photos (Unsplash, free)

The function also finds a food photo of a similar dish on [Unsplash](https://unsplash.com),
a free stock-photo site. Week-plan dinners get photos too. The Unsplash key is a secret,
like the Anthropic key: it stays in Supabase and never goes into the app.

1. Sign in (or sign up, free) at https://unsplash.com/developers → **Your apps** →
   **New Application**. Tick the API guideline boxes, name it e.g. "Dinner Decider"
   (don't put "Unsplash" in the name), add a one-line description.
2. On the app's page, scroll to **Keys** and copy the **Access Key**
   (not the Secret Key).
3. Supabase Dashboard → your project → **Edge Functions** → **Secrets** → add
   `UNSPLASH_ACCESS_KEY` with that key as the value → Save.
4. Redeploy `suggest-dinner` (paste `index.ts` again, as above).

A new Unsplash app starts in "demo" mode: 50 requests an hour, plenty for testing
(each dinner uses one or two searches). Before launch, press **Apply for production**
on the Unsplash app page to get 5,000 an hour; they check the app follows their
guidelines, which this code does:
- the app shows the photo straight from Unsplash's image link (hotlinking);
- it shows "Photo by <photographer> on Unsplash", linking to the photographer's
  profile and to Unsplash (with `utm_source=dinner_decider&utm_medium=referral`);
- the function tells Unsplash each time a photo is used (the "download" endpoint).

Pexels still works as a second choice: if you ever get a Pexels key, add it as the
secret `PEXELS_API_KEY`. Unsplash is tried first, then Pexels.

Without either secret, dinners still work: the app shows the dish name on a coloured card.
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

## Recipe measurements

The Household screen has a metric / US setting (`profiles.units`, added by
`supabase/migrations/20261219000000_add_recipe_units.sql`). The function tells Claude to
write every amount, shopping-list item and oven temperature in those units. Before that
SQL has been run, everyone gets metric. "Cook it again" reuses the saved recipe as it was.

## Today's preferences and Premium's three ideas

The Confirm screen can send `minutes`, `cuisines` (empty = any) and `adventure` (0-4) for
this dinner only; they replace the Household settings for that one request.
Premium users (`entitlements.is_premium`) get three different dinners at once in
`dinners` (and the first one in `dinner`). Each is allergy-checked; together they count
as one dinner. Free users get one.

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

## Free trial and weekly limit

This function checks the user's dinner allowance on the server before calling Claude:
a 14-day free trial (1 dinner a day, starting with their first dinner), then
1 free dinner a week, or unlimited with Premium. A "dinner" covers up to 3 photo scans
and 15 "Something else" ideas within 6 hours, so retries don't count twice but can't be
used to get around the limit. If Claude fails, the try is given back.

1. Run `supabase/migrations/20261214000000_create_dinner_allowance.sql` in the SQL Editor
   **first**. Until it exists, the function works without any limit.
2. Redeploy this function (paste `index.ts` again).

The function uses the server-only secret key that Supabase gives every Edge Function
automatically. Nothing to set up, and that key never goes into the app.

## Which Claude model picks the dinner

By default this function uses **Claude Haiku 5.5**, about 20 times cheaper than Sonnet.
To try another model without changing code: Supabase Dashboard → **Edge Functions** →
**Secrets** → add `SUGGEST_MODEL` with `claude-sonnet-5-5` (better recipes, 20 times the
price) or `claude-opus-5-5` (the most capable, and the most expensive). Delete the secret
to go back to Haiku.
The allergy checks above run the same way whichever model you choose.

## Weekly planner (Premium)

With `{ "ingredients": [...], "week": true, "days": 3-7 }` the function plans that many
dinners plus one combined shopping list, for Premium users only (others get a 402 with
`limit: "premium"`). It works in two quick steps: a short outline first, then every
recipe at the same time, each with the usual allergy check. `{ "swap": { "plan", "day" } }`
replaces one night's dinner and rebuilds the shopping list. Plans live in `meal_plans`.

To switch it on, run these in the SQL Editor (in order, once each), then redeploy this
function (paste `index.ts` again):

1. `supabase/migrations/20261216000000_create_meal_plans.sql`
2. `supabase/migrations/20261218000000_meal_plans_server_access.sql`
3. `supabase/migrations/20261220000000_meal_plans_days_swap_done.sql`
