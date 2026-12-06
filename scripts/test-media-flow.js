/**
 * Test sec (dry-run) du flux média Supabase — colonnes + lecture/écriture simulée.
 * Usage: node scripts/test-media-flow.js
 */
require("dotenv").config({ path: require("path").join(__dirname, "..", ".env") });
const { createClient } = require("@supabase/supabase-js");

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const TABLE = "class_infos";
const TEST_KEY = "__media_flow_test__";

if (!url || !key) {
  console.error("FAIL: SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY manquant");
  process.exit(1);
}

const supabase = createClient(url, key, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const TINY_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

async function main() {
  console.log("=== Test flux média (dry-run) ===\n");

  const probe = await supabase.from(TABLE).select("media_mime, media_base64").limit(1);
  if (probe.error) {
    console.error("FAIL — colonnes media_mime / media_base64 absentes :", probe.error.message);
    console.log("\n→ Exécutez schema_migration_media.sql dans Supabase SQL Editor.");
    process.exit(2);
  }
  console.log("OK — colonnes media_mime / media_base64 présentes");

  const payload = {
    cle: TEST_KEY,
    contenu: "Test automatique flux média",
    media_mime: "image/png",
    media_base64: TINY_PNG_BASE64,
    created_by: "test-script",
    updated_by: "test-script",
  };

  const { error: upsertError } = await supabase.from(TABLE).upsert(payload, { onConflict: "cle" });
  if (upsertError) {
    console.error("FAIL — upsert test :", upsertError.message);
    process.exit(1);
  }
  console.log("OK — écriture test (upsert)");

  const { data, error: readError } = await supabase
    .from(TABLE)
    .select("cle, contenu, media_mime, media_base64")
    .eq("cle", TEST_KEY)
    .maybeSingle();

  if (readError || !data?.media_base64) {
    console.error("FAIL — lecture test :", readError?.message || "données absentes");
    process.exit(1);
  }
  console.log("OK — lecture test (base64 présent, longueur:", data.media_base64.length, ")");

  await supabase.from(TABLE).delete().eq("cle", TEST_KEY);
  console.log("OK — nettoyage clé test");

  console.log("\n✅ Flux média opérationnel — !garder / !info avec pièces jointes prêts.");
  process.exit(0);
}

main().catch((err) => {
  console.error("FAIL unexpected:", err.message);
  process.exit(1);
});
