/**
 * Test du flux média via Supabase Storage (bucket class-media + colonne media_path).
 * Usage: node scripts/test-storage-flow.js
 * Codes de sortie : 0 = OK, 1 = erreur, 2 = colonne media_path absente (migration requise).
 */
require("dotenv").config({ path: require("path").join(__dirname, "..", ".env") });
const { createClient } = require("@supabase/supabase-js");

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const TABLE = "class_infos";
const BUCKET = "class-media";
const TEST_KEY = "__storage_flow_test__";
const TEST_PATH = "__storage_flow_test__.png";

if (!url || !key) {
  console.error("FAIL: SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY manquant");
  process.exit(1);
}

const supabase = createClient(url, key, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const TINY_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

async function cleanup() {
  await supabase.from(TABLE).delete().eq("cle", TEST_KEY);
  await supabase.storage.from(BUCKET).remove([TEST_PATH]);
}

async function main() {
  console.log("=== Test flux média Supabase Storage ===\n");

  // 1. Bucket
  const { error: bucketError } = await supabase.storage.createBucket(BUCKET, {
    public: false,
  });
  if (bucketError && !/already exists/i.test(bucketError.message)) {
    console.error("FAIL — création bucket :", bucketError.message);
    process.exit(1);
  }
  console.log(
    bucketError
      ? `OK — bucket ${BUCKET} déjà existant`
      : `OK — bucket ${BUCKET} créé (privé)`
  );

  // 2. Upload / download / comparaison
  const buffer = Buffer.from(TINY_PNG_BASE64, "base64");
  const { error: uploadError } = await supabase.storage
    .from(BUCKET)
    .upload(TEST_PATH, buffer, { contentType: "image/png", upsert: true });
  if (uploadError) {
    console.error("FAIL — upload test :", uploadError.message);
    process.exit(1);
  }
  console.log("OK — upload fichier test (", buffer.length, "octets )");

  const { data: blob, error: downloadError } = await supabase.storage
    .from(BUCKET)
    .download(TEST_PATH);
  if (downloadError || !blob) {
    console.error("FAIL — download test :", downloadError?.message || "blob vide");
    await cleanup();
    process.exit(1);
  }
  const downloaded = Buffer.from(await blob.arrayBuffer());
  if (!downloaded.equals(buffer)) {
    console.error("FAIL — le fichier téléchargé diffère de l'original");
    await cleanup();
    process.exit(1);
  }
  console.log("OK — download + comparaison binaire identique");

  // 3. Colonne media_path
  const probe = await supabase.from(TABLE).select("media_path").limit(1);
  if (probe.error) {
    console.error("\nFAIL — colonne media_path absente :", probe.error.message);
    console.log("→ Exécutez schema_migration_storage.sql dans Supabase SQL Editor.");
    console.log("  (Le bot retombera sur le stockage base64 en attendant.)");
    await cleanup();
    process.exit(2);
  }
  console.log("OK — colonne media_path présente");

  // 4. Ligne de test avec media_path
  const { error: upsertError } = await supabase.from(TABLE).upsert(
    {
      cle: TEST_KEY,
      contenu: "Test automatique flux Storage",
      media_mime: "image/png",
      media_path: TEST_PATH,
      created_by: "test-script",
      updated_by: "test-script",
    },
    { onConflict: "cle" }
  );
  if (upsertError) {
    console.error("FAIL — upsert ligne test :", upsertError.message);
    await cleanup();
    process.exit(1);
  }
  console.log("OK — écriture ligne test (media_path)");

  const { data: row, error: readError } = await supabase
    .from(TABLE)
    .select("cle, media_mime, media_path")
    .eq("cle", TEST_KEY)
    .maybeSingle();
  if (readError || row?.media_path !== TEST_PATH) {
    console.error("FAIL — lecture ligne test :", readError?.message || "media_path incorrect");
    await cleanup();
    process.exit(1);
  }
  console.log("OK — lecture ligne test (media_path =", row.media_path, ")");

  // 5. Nettoyage
  await cleanup();
  console.log("OK — nettoyage (ligne + fichier test supprimés)");

  console.log("\n✅ Flux Storage opérationnel — médias !garder / !info via bucket class-media.");
  process.exit(0);
}

main().catch(async (err) => {
  console.error("FAIL unexpected:", err.message);
  await cleanup().catch(() => {});
  process.exit(1);
});
