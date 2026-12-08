import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const adminUsernames = new Set(['epicmaster__', 'kimi_admin', 'zenwarrior_admin', 'darkknight_admin']);

function respond(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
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

    const adminClient = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: callerProfile, error: callerProfileError } = await adminClient
      .from('profiles').select('username').eq('id', callerData.user.id).maybeSingle();
    const callerIsAdmin =
      callerData.user.app_metadata?.role === 'admin' ||
      Boolean(callerProfile && adminUsernames.has(String(callerProfile.username).toLowerCase()));
    if (callerProfileError || !callerIsAdmin) {
      return respond(403, { error: 'Administrator access is required.' });
    }

    const body = await request.json();
    const currentUsername = typeof body.currentUsername === 'string' ? body.currentUsername.trim() : '';
    const newUsername = typeof body.newUsername === 'string' ? body.newUsername.trim() : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (!currentUsername) return respond(400, { error: 'Enter the participant’s current username.' });
    if (!newUsername && !email) return respond(400, { error: 'Enter a new username, an email, or both.' });
    if (newUsername && !/^[a-zA-Z0-9_]{3,30}$/.test(newUsername)) {
      return respond(400, { error: 'Username must be 3–30 characters and use letters, numbers, or underscores.' });
    }
    if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
      return respond(400, { error: 'Enter a valid email address.' });
    }

    const { data: target, error: targetError } = await adminClient.from('profiles')
      .select('id, username, email').ilike('username', currentUsername).maybeSingle();
    if (targetError) return respond(500, { error: 'Could not look up that account.' });
    if (!target) return respond(404, { error: 'No participant has that username.' });
    if (target.id === callerData.user.id || adminUsernames.has(String(target.username).toLowerCase())) {
      return respond(403, { error: 'Administrator accounts cannot be edited here.' });
    }

    const usernameToSave = newUsername || target.username;
    if (newUsername) {
      const { data: conflict, error } = await adminClient.from('profiles').select('id')
        .ilike('username', newUsername).neq('id', target.id).limit(1).maybeSingle();
      if (error) return respond(500, { error: 'Could not check whether that username is available.' });
      if (conflict) return respond(409, { error: 'That username is already in use.' });
    }
    const previousAuth = await adminClient.auth.admin.getUserById(target.id);
    if (previousAuth.error || !previousAuth.data.user) return respond(404, { error: 'Could not find the participant’s sign-in account.' });

    const previousEmail = previousAuth.data.user.email || '';
    const previousMetadata = previousAuth.data.user.user_metadata || {};
    const oldSynthetic = `${String(target.username).toLowerCase().replace(/[^a-z0-9]/g, '')}@contest.local`;
    const emailToSave = email || (newUsername && previousEmail.toLowerCase() === oldSynthetic
      ? `${usernameToSave.toLowerCase().replace(/[^a-z0-9]/g, '')}@contest.local`
      : previousEmail);
    if (email) {
      const { data: emailConflict, error } = await adminClient.from('profiles').select('id')
        .ilike('email', email).neq('id', target.id).limit(1).maybeSingle();
      if (error) return respond(500, { error: 'Could not check whether that email is available.' });
      if (emailConflict) return respond(409, { error: 'That email is already linked to another participant.' });
    }

    const { error: authUpdateError } = await adminClient.auth.admin.updateUserById(target.id, {
      email: emailToSave,
      email_confirm: true,
      user_metadata: { ...previousMetadata, username: usernameToSave, real_email: email || null },
    });
    if (authUpdateError) return respond(400, { error: authUpdateError.message });

    const { error: profileUpdateError } = await adminClient.from('profiles').update({
      username: usernameToSave,
      email: emailToSave,
    }).eq('id', target.id);
    if (profileUpdateError) {
      await adminClient.auth.admin.updateUserById(target.id, {
        email: previousEmail,
        email_confirm: true,
        user_metadata: previousMetadata,
      });
      return respond(500, { error: 'Profile could not be saved. The sign-in account was restored.' });
    }
    return respond(200, { username: usernameToSave });
  } catch (error) {
    console.error('admin-update-profile failed', error);
    return respond(500, { error: 'Account update failed. Please try again.' });
  }
});
