/**
 * Test connexion Supabase — lecture table class_infos.
 * Usage: node scripts/test-supabase.js
 */
require("dotenv").config({ path: require("path").join(__dirname, "..", ".env") });
const { createClient } = require("@supabase/supabase-js");

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !key) {
  console.error("FAIL: SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY manquant");
  process.exit(1);
}

const supabase = createClient(url, key, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function main() {
  const minimal = await supabase
    .from("class_infos")
    .select("cle, contenu")
    .limit(3);

  if (minimal.error) {
    console.error("FAIL minimal select:", minimal.error.message, minimal.error.code);
    process.exit(1);
  }
  console.log("OK minimal select — rows:", minimal.data?.length ?? 0);

  const withMedia = await supabase
    .from("class_infos")
    .select("cle, media_mime, media_base64")
    .limit(1);

  if (withMedia.error) {
    console.error("FAIL media columns:", withMedia.error.message);
    console.log("→ Exécutez schema_migration_media.sql dans Supabase SQL Editor");
    process.exit(2);
  }
  console.log("OK media columns present");
  process.exit(0);
}

main().catch((err) => {
  console.error("FAIL unexpected:", err.message);
  process.exit(1);
});
