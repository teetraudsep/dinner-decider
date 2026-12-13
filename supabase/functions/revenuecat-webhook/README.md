# revenuecat-webhook: one-time setup

RevenueCat calls this function when someone subscribes, renews or stops. It switches
Premium on or off for that user. Premium you gave by hand stays as it is.

1. **Run the SQL:** Supabase → SQL Editor → paste
   `supabase/migrations/20261223000000_premium_from_revenuecat.sql` → Run.
2. **Make a password for the webhook.** Any long random text, for example from a password
   manager (40+ letters and numbers). Keep it to yourself; don't send it to Claude.
3. **Store it in Supabase:** Edge Functions → Secrets → add `REVENUECAT_WEBHOOK_SECRET`
   with that text as the value.
4. **Deploy the function:** Edge Functions → Deploy a new function → Via Editor → name it
   exactly `revenuecat-webhook` → paste `index.ts` → Deploy. Then open the function's
   **Settings** and turn **Enforce JWT verification OFF** (RevenueCat has no Supabase
   login; the password from step 2 protects it instead) → Save.
5. **Tell RevenueCat:** RevenueCat → your project → Integrations → Webhooks → Add:
   - URL: `https://YOUR-PROJECT-ID.supabase.co/functions/v1/revenuecat-webhook`
   - Authorization header value: `Bearer ` followed by the text from step 2
     (the word Bearer, one space, then the password).
   - Environment: both sandbox and production.
6. Press **Send test event**. In Supabase → Edge Functions → revenuecat-webhook → Logs you
   should see "RevenueCat test event received".
