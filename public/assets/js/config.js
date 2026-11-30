// Kunci "anon/publishable" memang dirancang publik (aman di frontend); keamanan data dijaga oleh RLS di Supabase.
// Saat build di Vercel, file ini bisa ditimpa dari environment variable oleh scripts/build-config.mjs.
export const CONFIG = {
  SUPABASE_URL: "https://elllhrozbkiezjljqflz.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_D5PaaA7Xqc90XjPDBoaVLg_6dC7Purh",
};
