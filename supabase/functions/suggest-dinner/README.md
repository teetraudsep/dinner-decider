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
