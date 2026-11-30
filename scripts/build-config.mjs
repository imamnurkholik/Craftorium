// Dijalankan Vercel saat build: menulis public/assets/js/config.js dari environment variable.
import { writeFileSync } from "node:fs";

const url = process.env.SUPABASE_URL || "";
const key = process.env.SUPABASE_ANON_KEY || "";

if (!url || !key) {
  // Env tidak diisi: pertahankan config.js yang sudah ada di repo.
  console.log("[build-config] env kosong, memakai public/assets/js/config.js apa adanya.");
  process.exit(0);
}

writeFileSync(
  new URL("../public/assets/js/config.js", import.meta.url),
  `// Dibuat otomatis oleh scripts/build-config.mjs\nexport const CONFIG = ${JSON.stringify({ SUPABASE_URL: url, SUPABASE_ANON_KEY: key }, null, 2)};\n`
);
console.log("[build-config] config.js ditulis.");
