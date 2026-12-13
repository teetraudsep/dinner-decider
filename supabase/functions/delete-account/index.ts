// delete-account: deletes the signed-in user's account and everything they saved.
//
// Apple requires apps with sign-up to let people delete their account inside the
// app (App Store guideline 5.1.1(v)). The Profile screen calls this function.
//
// What it deletes, in order:
//   1. Their photos in storage: fridge photos (`pantry-photos/<user id>/...`) and
//      their own dinner photos (`dinner-photos/<user id>/...`).
//   2. Their login (the auth user). Every table row that belongs to them (profile,
//      family members, cooked dinners, meal plans, trial/Premium, dinner counts)
//      is deleted with it, because those tables use `on delete cascade`.
//
// Only the user themselves can delete their account: the function reads who they
// are from their own login token and never takes a user id from the request.

import { createClient } from 'npm:@supabase/supabase-js@2';

const BUCKETS = ['pantry-photos', 'dinner-photos'];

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

/** Every file path under `folder` in a bucket, including subfolders. */
async function listAll(bucket: string, folder: string): Promise<string[]> {
  const paths: string[] = [];
  const pageSize = 1000;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await admin.storage.from(bucket).list(folder, { limit: pageSize, offset });
    if (error) {
      // A bucket that was never created has nothing to delete.
      if (/not found/i.test(error.message)) return paths;
      throw error;
    }
    for (const item of data ?? []) {
      const path = `${folder}/${item.name}`;
      // Folders have no id; files do.
      if (item.id) paths.push(path);
      else paths.push(...(await listAll(bucket, path)));
    }
    if (!data || data.length < pageSize) return paths;
  }
}

/** Delete all of one user's files in one bucket. */
async function deleteFolder(bucket: string, userId: string) {
  const paths = await listAll(bucket, userId);
  for (let i = 0; i < paths.length; i += 100) {
    const { error } = await admin.storage.from(bucket).remove(paths.slice(i, i + 100));
    if (error) throw error;
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return reply(405, { error: 'Use POST.' });

  // 1. Who is asking? Only from their own login token.
  const authHeader = req.headers.get('Authorization');
  if (!authHeader) return reply(401, { error: 'Please sign in.' });
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) return reply(401, { error: 'Please sign in.' });
  const userId = userData.user.id;

  try {
    // 2. Photos first: storage files are not removed with the user.
    for (const bucket of BUCKETS) await deleteFolder(bucket, userId);

    // 3. The login itself. All their table rows are deleted with it (cascade).
    const { error } = await admin.auth.admin.deleteUser(userId);
    if (error) throw error;
  } catch (e) {
    console.error('Could not delete account', userId, e);
    return reply(500, { error: 'Could not delete your account right now. Please try again, or email us.' });
  }

  console.log('Deleted account', userId);
  return reply(200, { deleted: true });
});
