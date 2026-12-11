# detect-ingredients: one-time setup

The Capture screen uploads photos to the private `pantry-photos` bucket, then the
Confirm screen calls this function. It asks Claude what food is in the photos and
deletes the photos afterwards. The Anthropic API key stays on the server.

Do these once, in order:

1. **Create the photo bucket.** Supabase Dashboard → SQL Editor → New query → paste
   `supabase/migrations/20261211000000_create_pantry_photos_bucket.sql` → Run.
2. **Get an Anthropic API key** at https://console.anthropic.com → API Keys.
3. **Store the key as a Supabase secret** (never in `.env` or the app). Either
   Dashboard → Edge Functions → Secrets → add `ANTHROPIC_API_KEY`, or in a terminal:
   `npx supabase secrets set ANTHROPIC_API_KEY=sk-ant-... --project-ref YOUR-PROJECT-ID`
4. **Deploy the function** from the project folder:
   `npx supabase functions deploy detect-ingredients --project-ref YOUR-PROJECT-ID`
   (The first time, `npx supabase login` opens a browser to sign in.)
5. **Make a new development build**, because expo-image-picker adds native code:
   `npx eas-cli@latest build --profile development --platform ios`
   (Expo Go also includes expo-image-picker, so it works there too for quick tests.)

## Free trial and weekly limit

This function checks the user's dinner allowance on the server before calling Claude:
a 7-day free trial (everything unlocked, starting with their first dinner), then
1 free dinner a week, or unlimited with Premium. A "dinner" covers up to 3 photo scans
and 6 "Something else" ideas within 6 hours, so retries don't count twice but can't be
used to get around the limit. If Claude fails, the try is given back.

1. Run `supabase/migrations/20261214000000_create_dinner_allowance.sql` in the SQL Editor
   **first**. Until it exists, the function works without any limit.
2. Redeploy this function (paste `index.ts` again).

The function uses the server-only secret key that Supabase gives every Edge Function
automatically. Nothing to set up, and that key never goes into the app.

## Which Claude model reads the photos

By default this function uses **Claude Sonnet 5.5**, about half the price of Opus.
To try another model, you don't need to change any code. Supabase Dashboard →
**Edge Functions** → **Secrets** → add `DETECT_MODEL` with one of these values:

- `claude-haiku-5-5`: the cheapest by far (about 20 times cheaper than Sonnet). Try it on a few real fridge photos and check that nothing obvious is missed.
- `claude-opus-5-5`: the most capable, and the most expensive.

Delete the secret to go back to Sonnet. A new secret is picked up within a minute or so,
with no redeploy needed. If it isn't, redeploy the function once.
