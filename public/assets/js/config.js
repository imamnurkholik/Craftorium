// Kunci "anon/publishable" memang dirancang publik (aman di frontend); keamanan data dijaga oleh RLS di Supabase.
// Saat build di Vercel, file ini bisa ditimpa dari environment variable oleh scripts/build-config.mjs.
export const CONFIG = {
  SUPABASE_URL: "https://ewaashknkkkbanpjkzdi.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_X9j9etM65JrHBZB1oUdB1w_5z-xpc-N",
};
