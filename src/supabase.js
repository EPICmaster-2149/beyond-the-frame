import { createClient } from '@supabase/supabase-js';

export const SUPABASE_URL = 'https://tjsnjtzcaannryzsxhnf.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_s-aZhk_Msoe9q7-cZLGqmg_z487kGIH';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    storage: window.localStorage
  }
});
