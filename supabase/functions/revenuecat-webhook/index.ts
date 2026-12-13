// revenuecat-webhook: RevenueCat calls this when a subscription starts, renews,
// changes or ends. It switches Premium on or off in public.entitlements.
//
// The app signs in to RevenueCat with the Supabase user id, so RevenueCat's
// app_user_id is our user id. Premium given by hand (premium_source = 'manual')
// is never changed here.
//
// Security: RevenueCat sends the Authorization header you set in its dashboard.
// It must equal "Bearer " + the REVENUECAT_WEBHOOK_SECRET secret, or nothing happens.
// This function must be deployed with "Enforce JWT verification" OFF, because
// RevenueCat has no Supabase login.

import { createClient } from 'npm:@supabase/supabase-js@2';

const ENTITLEMENT = 'premium';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The server-only secret key: the new SUPABASE_SECRET_KEYS, or the legacy service role key. */
function serverKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}');
    const key = keys.default ?? Object.values(keys)[0];
    if (typeof key === 'string' && key) return key;
  } catch {
    // fall through to the legacy key
  }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || 'missing-secret-key';
}

const admin = createClient(Deno.env.get('SUPABASE_URL')!, serverKey(), {
  auth: { persistSession: false, autoRefreshToken: false },
});

function reply(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

/** Compare without leaking how many characters matched. */
function sameText(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

type RcEvent = {
  type?: string;
  app_user_id?: string;
  original_app_user_id?: string;
  aliases?: string[];
  entitlement_ids?: string[] | null;
  expiration_at_ms?: number | null;
  environment?: string;
  transferred_from?: string[];
  transferred_to?: string[];
};

/** Our user ids (Supabase UUIDs) among the ids RevenueCat knows this customer by. */
function userIds(ids: (string | undefined)[]): string[] {
  return [...new Set(ids.filter((id): id is string => !!id && UUID.test(id)))];
}

/** Turn Premium on or off for one user, unless their Premium was given by hand. */
async function setPremium(userId: string, on: boolean, until: string | null) {
  const { data: current, error: readError } = await admin
    .from('entitlements')
    .select('premium_source')
    .eq('user_id', userId)
    .maybeSingle<{ premium_source: string | null }>();
  if (readError) throw readError;
  if (current?.premium_source === 'manual') {
    console.log('Premium was given by hand; leaving it as it is', userId);
    return;
  }
  const { error } = await admin.from('entitlements').upsert(
    {
      user_id: userId,
      is_premium: on,
      premium_source: on ? 'revenuecat' : null,
      premium_until: until,
    },
    { onConflict: 'user_id' },
  );
  if (error) throw error;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return reply(405, { error: 'Use POST.' });

  const secret = Deno.env.get('REVENUECAT_WEBHOOK_SECRET');
  if (!secret) {
    console.error('The REVENUECAT_WEBHOOK_SECRET secret is not set.');
    return reply(500, { error: 'Not set up.' });
  }
  if (!sameText(req.headers.get('Authorization') ?? '', `Bearer ${secret}`)) {
    return reply(401, { error: 'Unauthorized.' });
  }

  let event: RcEvent;
  try {
    ({ event } = await req.json());
  } catch {
    return reply(400, { error: 'Bad JSON.' });
  }
  if (!event?.type) return reply(400, { error: 'No event.' });

  try {
    switch (event.type) {
      case 'TEST':
        console.log('RevenueCat test event received');
        break;

      case 'TRANSFER':
        // The purchase moved to another account (for example after Restore purchases
        // on a different login). The old account loses Premium; the new one gets an
        // ordinary event from RevenueCat as well.
        for (const id of userIds(event.transferred_from ?? [])) await setPremium(id, false, null);
        break;

      case 'EXPIRATION':
        if (!event.entitlement_ids || event.entitlement_ids.includes(ENTITLEMENT)) {
          for (const id of userIds([event.app_user_id, event.original_app_user_id, ...(event.aliases ?? [])])) {
            await setPremium(id, false, null);
          }
        }
        break;

      default: {
        // INITIAL_PURCHASE, RENEWAL, PRODUCT_CHANGE, UNCANCELLATION, CANCELLATION
        // (still Premium until the period ends), BILLING_ISSUE, and so on:
        // Premium is on while the period hasn't ended.
        if (!event.entitlement_ids?.includes(ENTITLEMENT)) break;
        const ends = event.expiration_at_ms ?? null;
        const on = ends === null || ends > Date.now();
        const until = ends === null ? null : new Date(ends).toISOString();
        for (const id of userIds([event.app_user_id, event.original_app_user_id, ...(event.aliases ?? [])])) {
          await setPremium(id, on, on ? until : null);
        }
      }
    }
  } catch (e) {
    // A 500 makes RevenueCat try again later.
    console.error('Could not update Premium', event.type, e);
    return reply(500, { error: 'Could not update Premium.' });
  }

  console.log('Handled', event.type, event.environment ?? '');
  return reply(200, { ok: true });
});
