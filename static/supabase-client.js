// Public browser configuration only. Never place service_role keys here.
const ROADGUARD_SUPABASE_URL = "https://oripgipqrmertgzuanjm.supabase.co";
const ROADGUARD_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_H2P3nIWhIUwqSCQPRJ5vMw_sA4T3vgJ";

if (!window.supabase || !window.supabase.createClient) {
  throw new Error("Supabase client library did not load.");
}
window.roadGuardSupabase = window.supabase.createClient(
  ROADGUARD_SUPABASE_URL,
  ROADGUARD_SUPABASE_PUBLISHABLE_KEY,
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true
    }
  }
);
