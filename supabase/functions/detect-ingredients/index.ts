// Supabase Edge Function: detect-ingredients
//
// The app sends the storage paths of the photos it just uploaded. This function
// checks who is asking, downloads those photos (only that user's own), asks
// Claude which food is in them, and returns a list the Confirm screen can show.
//
// Each scan counts toward the user's dinner allowance (free trial, then 1 free
// dinner a week). The app sends the dinner it is in the middle of as "decision",
// so a re-scan of the same dinner doesn't count twice (up to 3 scans).
//
// The Anthropic API key lives ONLY here, as a Supabase secret:
//   npx supabase secrets set ANTHROPIC_API_KEY=sk-ant-...
// Deploy:
//   npx supabase functions deploy detect-ingredients

import Anthropic from 'npm:@anthropic-ai/sdk@^1.20.0';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { encodeBase64 } from 'jsr:@std/encoding@1/base64';

const BUCKET = 'pantry-photos';
const MAX_PHOTOS = 10;
const MAX_BYTES = 5 * 1024 * 1024; // Claude accepts images up to 5 MB each
const MAX_TOTAL_BYTES = 22 * 1024 * 1024; // keeps the whole request under Claude's 32 MB limit

const apiKey = Deno.env.get('ANTHROPIC_API_KEY');
const anthropic = apiKey ? new Anthropic({ apiKey }) : null;

// Which Claude model reads the photos. Sonnet is about half the price of Opus and
// good at spotting food. To try another model without changing code, add the
// Supabase secret DETECT_MODEL (for example claude-haiku-5-5, about 20 times
// cheaper than Sonnet, or claude-opus-5-5); delete the secret to go back.
const MODEL = Deno.env.get('DETECT_MODEL')?.trim() || 'claude-sonnet-5-5';
// Haiku has no server-side fallback, so only send that option to other models.
const FALLBACK = MODEL.startsWith('claude-haiku')
  ? {}
  : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const };

const SYSTEM = `You look at photos of a family's fridge, pantry and kitchen shelves and list the food you can see, so a busy parent can decide what to cook tonight.

- List each distinct ingredient once, even if it shows up in several photos.
- Use short everyday names a parent would use ("Chicken thighs", "Cheddar", "Cherry tomatoes"), not brand names.
- Give a rough quantity when you can tell ("~500 g", "1 head", "half block", "6", "a handful"); otherwise use an empty string.
- Set "maybe" to true when you are not sure what an item is or whether it is food (for example an opaque carton or jar).
- Skip non-food items, drinks other than milk or cream, and condiments that are only a few drops.
- If the photos show no food at all, return an empty list.`;

const OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    ingredients: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          qty: { type: 'string' },
          maybe: { type: 'boolean' },
        },
        required: ['name', 'qty', 'maybe'],
        additionalProperties: false,
      },
    },
  },
  required: ['ingredients'],
  additionalProperties: false,
};

type Ingredient = { name: string; qty: string; maybe: boolean };

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function reply(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}

/** Read the first bytes of the file to learn its real type. */
function imageType(bytes: Uint8Array): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg';
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) return 'image/webp';
  return null;
}

// ---------- Free trial and weekly limit ----------
//
// Counting happens in the database (see the dinner_allowance migration) with the
// server-only secret key, which Supabase gives every Edge Function. The app
// can read its allowance but never change it. If the "dinner_decisions" table
// isn't created yet, the limit is skipped so the app keeps working.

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

type Use = { ok: true; decision: string | null } | { ok: false; response: Response };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Use one KIND try of this dinner, or say no if the user has none left. */
async function useAllowance(userId: string, decision: unknown, kind: 'scan' | 'suggestion'): Promise<Use> {
  const { data, error } = await admin.rpc('use_dinner_allowance', {
    p_user: userId,
    p_decision: typeof decision === 'string' && UUID.test(decision) ? decision : null,
    p_kind: kind,
  });
  if (error) {
    if (error.code === 'PGRST202' || error.code === '42883') {
      console.warn('The dinner allowance SQL has not been run yet: no limit applied.');
      return { ok: true, decision: null };
    }
    console.error('Could not check the dinner allowance', error);
    return { ok: false, response: reply(500, { error: 'Something went wrong. Please try again.' }) };
  }
  if (data?.ok) return { ok: true, decision: data.decision_id };
  const message = data?.reason === 'daily_cap'
    ? "That's a lot of dinners for one day! Please try again tomorrow."
    : "You've used your free dinner for this week.";
  return { ok: false, response: reply(402, { error: message, limit: data?.reason ?? 'limit', allowance: data?.allowance }) };
}

/** Claude failed: give the try back so an error never costs the user a dinner. */
async function refundAllowance(userId: string, decision: string | null, kind: 'scan' | 'suggestion') {
  if (!decision) return;
  const { error } = await admin.rpc('refund_dinner_allowance', { p_user: userId, p_decision: decision, p_kind: kind });
  if (error) console.error('Could not refund the dinner allowance', error);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return reply(405, { error: 'Use POST.' });
  if (!anthropic) {
    console.error('The ANTHROPIC_API_KEY secret is not set. Add it under Edge Functions → Secrets.');
    return reply(500, { error: 'Photo reading is not set up yet. Please try again later.' });
  }

  // 1. Who is asking? Use their own login, so storage rules apply to them.
  const authHeader = req.headers.get('Authorization');
  if (!authHeader) return reply(401, { error: 'Please sign in.' });

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_ANON_KEY')!,
    { global: { headers: { Authorization: authHeader } } },
  );
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) return reply(401, { error: 'Please sign in.' });
  const userId = userData.user.id;

  // 2. Which photos? Only paths inside this user's own folder.
  let paths: unknown;
  let decision: unknown;
  try {
    ({ paths, decision } = await req.json());
  } catch {
    return reply(400, { error: 'Send { "paths": [...] }.' });
  }
  if (
    !Array.isArray(paths) || paths.length === 0 || paths.length > MAX_PHOTOS ||
    !paths.every((p) => typeof p === 'string' && p.startsWith(`${userId}/`) && !p.includes('..'))
  ) {
    return reply(400, { error: `Send between 1 and ${MAX_PHOTOS} of your own photos.` });
  }

  // 3. Download the photos and turn them into image blocks for Claude.
  const images: Anthropic.Beta.BetaImageBlockParam[] = [];
  let totalBytes = 0;
  for (const path of paths as string[]) {
    const { data: file, error } = await supabase.storage.from(BUCKET).download(path);
    if (error || !file) return reply(404, { error: 'A photo could not be found. Please try again.' });

    const bytes = new Uint8Array(await file.arrayBuffer());
    const mediaType = imageType(bytes);
    if (!mediaType) {
      console.error('Unsupported image format', path, Array.from(bytes.slice(0, 12)));
      return reply(400, { error: 'Photos must be JPEG, PNG or WebP.' });
    }
    if (bytes.length > MAX_BYTES) return reply(400, { error: 'A photo is too large (max 5 MB).' });
    totalBytes += bytes.length;
    if (totalBytes > MAX_TOTAL_BYTES) {
      return reply(400, { error: 'These photos are too large together. Please try with fewer photos.' });
    }

    images.push({ type: 'image', source: { type: 'base64', media_type: mediaType, data: encodeBase64(bytes) } });
  }

  // 4. Does the user have a dinner left? (Checked on the server, so the app can't skip it.)
  const use = await useAllowance(userId, decision, 'scan');
  if (!use.ok) return use.response;
  const failed = async (status: number, body: unknown) => {
    await refundAllowance(userId, use.decision, 'scan');
    return reply(status, body);
  };

  // 5. Ask Claude.
  let response: Anthropic.Beta.BetaMessage;
  try {
    response = await anthropic.beta.messages.create({
      model: MODEL,
      max_tokens: 4000,
      // If Claude declines a request, the API retries it on a fallback model.
      ...FALLBACK,
      output_config: {
        effort: 'low', // spotting food is quick work; keeps each scan cheap and fast
        format: { type: 'json_schema', schema: OUTPUT_SCHEMA },
      },
      system: SYSTEM,
      messages: [
        {
          role: 'user',
          content: [
            ...images,
            { type: 'text', text: `Here ${images.length === 1 ? 'is 1 photo' : `are ${images.length} photos`} of our kitchen. What food do we have?` },
          ],
        },
      ],
    });
  } catch (err) {
    console.error('Claude request failed', err);
    return failed(502, { error: 'Could not read the photos right now. Please try again.' });
  }

  if (response.stop_reason === 'refusal') {
    return failed(422, { error: 'Could not read these photos. Try taking them again.' });
  }

  const text = response.content.find((b) => b.type === 'text');
  let ingredients: Ingredient[];
  try {
    ingredients = JSON.parse(text && text.type === 'text' ? text.text : '').ingredients;
  } catch {
    console.error('Unexpected reply', response.stop_reason, response.content);
    return failed(502, { error: 'Could not read the photos right now. Please try again.' });
  }

  // 6. The photos are not needed any more: delete them (best effort).
  await supabase.storage.from(BUCKET).remove(paths as string[]);

  return reply(200, { ingredients, decision: use.decision });
});
