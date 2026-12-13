# delete-account: one-time setup

The **Delete account** button on the Profile screen calls this function. It deletes
the user's photos in storage, then their login. All their saved data (profile,
family, past dinners, plans, trial and Premium) is deleted with the login.

Apple requires this for any app where people can create an account.

## Deploy from the Supabase Dashboard (no terminal needed)

1. Supabase Dashboard → your project → **Edge Functions** → **Deploy a new function** →
   **Via Editor**.
2. Name it exactly `delete-account`.
3. Delete the example code, paste the whole of `supabase/functions/delete-account/index.ts`,
   and click **Deploy function**.

No secrets to add: Supabase gives every function its own server key.

## Test it safely

Make a throwaway account in the app (a different email), add a family member and a
photo, then Profile → **Delete account**. In Supabase → **Authentication → Users**,
the account should be gone. Don't test it on your real account.
