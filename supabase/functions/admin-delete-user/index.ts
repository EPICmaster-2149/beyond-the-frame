import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const adminUsernames = new Set([
  'epicmaster__',
  'kimi_admin',
  'zenwarrior_admin',
  'darkknight_admin',
]);

const STORAGE_BUCKETS = ['submission-backups', 'contest-photos', 'avatars'] as const;

function respond(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function escapeLike(value: string): string {
  return value.replace(/[%_\\]/g, '\\$&');
}

function extractCloudinaryAsset(
  url: string | null | undefined,
  explicitPublicId: string | null | undefined,
  fallbackCloudName: string,
): { cloudName: string; publicId: string } | null {
  let cloudName = fallbackCloudName;
  let parsedPublicId = '';

  if (url && typeof url === 'string') {
    const match = url.match(/^https?:\/\/res\.cloudinary\.com\/([^/]+)\/image\/upload\/(.*)$/i);
    if (match) {
      cloudName = match[1];
      let tail = match[2];
      // Strip optional transformation segments before version or asset path
      tail = tail.replace(/^(?:(?:[a-z]{1,3}_[^/,]+(?:,[^/]+)*)\/)+/i, '');
      tail = tail.replace(/^v\d+\//, '');
      tail = tail.split('?')[0];
      parsedPublicId = tail.replace(/\.[a-z0-9]+$/i, '');
    }
  }

  const publicId = (explicitPublicId || parsedPublicId || '').trim();
  if (!publicId || !cloudName) return null;
  return { cloudName, publicId };
}

async function sha1Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const hashBuffer = await crypto.subtle.digest('SHA-1', bytes);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function destroyCloudinaryAsset(
  cloudName: string,
  publicId: string,
  apiKey: string,
  apiSecret: string,
): Promise<void> {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signaturePayload = `invalidate=true&public_id=${publicId}&timestamp=${timestamp}${apiSecret}`;
  const signature = await sha1Hex(signaturePayload);

  const form = new FormData();
  form.append('public_id', publicId);
  form.append('api_key', apiKey);
  form.append('timestamp', timestamp);
  form.append('invalidate', 'true');
  form.append('signature', signature);

  const res = await fetch(
    `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/destroy`,
    { method: 'POST', body: form },
  );
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(payload?.error?.message || `Cloudinary destroy failed (${res.status}) for ${publicId}.`);
  }
  if (payload?.result !== 'ok' && payload?.result !== 'not found') {
    throw new Error(`Cloudinary did not confirm deletion for ${publicId} (result: ${String(payload?.result || 'unknown')}).`);
  }
}

async function listBucketPathsForUser(
  adminClient: ReturnType<typeof createClient>,
  bucket: string,
  prefix: string,
): Promise<string[]> {
  const collected: string[] = [];
  let offset = 0;
  const limit = 100;

  while (true) {
    const { data, error } = await adminClient.storage.from(bucket).list(prefix, { limit, offset });
    if (error || !data || data.length === 0) break;

    for (const item of data) {
      const fullPath = prefix ? `${prefix}/${item.name}` : item.name;
      if (item.id === null) {
        const nested = await listBucketPathsForUser(adminClient, bucket, fullPath);
        collected.push(...nested);
      } else {
        collected.push(fullPath);
      }
    }

    if (data.length < limit) break;
    offset += limit;
  }

  return collected;
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return respond(405, { error: 'Method not allowed.' });

  try {
    const url = Deno.env.get('SUPABASE_URL');
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!url || !anonKey || !serviceKey) return respond(500, { error: 'Server configuration is incomplete.' });

    const authorization = request.headers.get('Authorization');
    if (!authorization) return respond(401, { error: 'Sign in as an administrator first.' });

    const callerClient = createClient(url, anonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: callerData, error: callerError } = await callerClient.auth.getUser();
    if (callerError || !callerData.user) return respond(401, { error: 'Your session is invalid. Sign in again.' });

    const adminClient = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: callerProfile, error: callerProfileError } = await adminClient
      .from('profiles')
      .select('username')
      .eq('id', callerData.user.id)
      .maybeSingle();

    const callerIsAdmin =
      callerData.user.app_metadata?.role === 'admin' ||
      Boolean(callerProfile && adminUsernames.has(String(callerProfile.username).toLowerCase()));

    if (callerProfileError || !callerIsAdmin) {
      return respond(403, { error: 'Administrator access is required.' });
    }

    const body = await request.json().catch(() => ({}));
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    if (!username) return respond(400, { error: 'Enter the participant’s username.' });

    const { data: candidates, error: targetError } = await adminClient
      .from('profiles')
      .select('id, username, email, avatar_url, avatar_path, cloudinary_public_id')
      .ilike('username', escapeLike(username))
      .limit(5);

    if (targetError) return respond(500, { error: 'Could not look up that account.' });

    const target = (candidates ?? []).find(
      (p) => String(p.username).toLowerCase() === username.toLowerCase(),
    );
    if (!target) return respond(404, { error: 'No participant has that username.' });

    if (
      target.id === callerData.user.id ||
      adminUsernames.has(String(target.username).toLowerCase())
    ) {
      return respond(403, { error: 'Administrator accounts cannot be deleted here.' });
    }

    const { data: submissions, error: subErr } = await adminClient
      .from('submissions')
      .select('id, image_url, image_path, cloudinary_public_id')
      .eq('user_id', target.id);

    if (subErr) return respond(500, { error: 'Could not fetch participant submissions.' });
    const userSubmissions = submissions ?? [];

    // 1. Collect and destroy all Cloudinary assets BEFORE removing Supabase rows
    const fallbackCloudName = Deno.env.get('CLOUDINARY_CLOUD_NAME') || 'm1at1qk3';
    const cloudinaryMap = new Map<string, { cloudName: string; publicId: string }>();

    const avatarAsset = extractCloudinaryAsset(
      target.avatar_url,
      target.cloudinary_public_id,
      fallbackCloudName,
    );
    if (avatarAsset) {
      cloudinaryMap.set(`${avatarAsset.cloudName}::${avatarAsset.publicId}`, avatarAsset);
    }

    for (const sub of userSubmissions) {
      const subAsset = extractCloudinaryAsset(
        sub.image_url,
        sub.cloudinary_public_id,
        fallbackCloudName,
      );
      if (subAsset) {
        cloudinaryMap.set(`${subAsset.cloudName}::${subAsset.publicId}`, subAsset);
      }
    }

    const cloudinaryAssets = Array.from(cloudinaryMap.values());
    if (cloudinaryAssets.length > 0) {
      const apiKey = Deno.env.get('CLOUDINARY_API_KEY') || '';
      const apiSecret = Deno.env.get('CLOUDINARY_API_SECRET') || '';
      if (!apiKey || !apiSecret) {
        return respond(500, {
          error:
            'Cloudinary deletion requires CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET to be configured in Supabase Edge Function secrets.',
        });
      }
      for (const asset of cloudinaryAssets) {
        await destroyCloudinaryAsset(asset.cloudName, asset.publicId, apiKey, apiSecret);
      }
    }

    // 2. Remove all Supabase Storage objects belonging to the user
    const bucketPaths: Record<string, Set<string>> = {
      'submission-backups': new Set<string>(),
      'contest-photos': new Set<string>(),
      avatars: new Set<string>(),
    };

    const addExplicitPath = (rawPath: string | null | undefined, defaultBucket: string) => {
      if (!rawPath || typeof rawPath !== 'string') return;
      const clean = rawPath.replace(/^\/+/, '');
      for (const bucket of STORAGE_BUCKETS) {
        if (clean.startsWith(`${bucket}/`)) {
          bucketPaths[bucket].add(clean.slice(bucket.length + 1));
          return;
        }
      }
      bucketPaths[defaultBucket].add(clean);
    };

    addExplicitPath(target.avatar_path, 'avatars');
    for (const sub of userSubmissions) {
      addExplicitPath(sub.image_path, 'submission-backups');
    }

    let deletedStorageFiles = 0;
    for (const bucket of STORAGE_BUCKETS) {
      const listed = await listBucketPathsForUser(adminClient, bucket, target.id);
      for (const path of listed) bucketPaths[bucket].add(path);

      const paths = Array.from(bucketPaths[bucket]);
      for (let i = 0; i < paths.length; i += 100) {
        const batch = paths.slice(i, i + 100);
        const { error: removeErr } = await adminClient.storage.from(bucket).remove(batch);
        if (!removeErr) deletedStorageFiles += batch.length;
      }
    }

    // 3. Delete relational records & Auth account
    await adminClient.from('likes').delete().eq('user_id', target.id);
    await adminClient.from('submission_likes').delete().eq('user_id', target.id);
    await adminClient.from('password_reset_requests').delete().eq('user_id', target.id);
    await adminClient.from('submissions').delete().eq('user_id', target.id);
    await adminClient.from('profiles').delete().eq('id', target.id);

    const { error: deleteAuthErr } = await adminClient.auth.admin.deleteUser(target.id);
    if (deleteAuthErr) {
      return respond(500, { error: deleteAuthErr.message || 'Could not remove authentication account.' });
    }

    return respond(200, {
      deletedUsername: target.username,
      deletedSubmissions: userSubmissions.length,
      deletedCloudinaryAssets: cloudinaryAssets.length,
      deletedStorageFiles,
    });
  } catch (error) {
    console.error('admin-delete-user failed', error);
    const message = error instanceof Error ? error.message : 'User deletion failed. Please try again.';
    return respond(500, { error: message });
  }
});
