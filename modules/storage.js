/**
 * Stockage des médias via Supabase Storage (remplace le base64 en colonne DB).
 * Un fichier de 16 Mo reste 16 Mo côté Storage : il ne transite plus
 * intégralement par la RAM/PostgreSQL à chaque !info.
 */

const { supabase, BROOK_MEDIA_BUCKET } = require("../config");

const BUCKET = BROOK_MEDIA_BUCKET;

/** true = bucket prêt ; null = pas encore vérifié (réessai au prochain upload). */
let bucketReady = null;

/** Crée le bucket s'il n'existe pas (ignore l'erreur « already exists »). */
async function ensureBucket() {
  if (bucketReady === true) return true;
  try {
    const { error } = await supabase.storage.createBucket(BUCKET, {
      public: true,
    });
    if (error && !/already exists/i.test(error.message)) {
      console.warn(`[Storage] Création bucket ${BUCKET} :`, error.message);
      return false;
    }
    bucketReady = true;
    return true;
  } catch (err) {
    console.warn(`[Storage] Création bucket ${BUCKET} :`, err.message);
    return false;
  }
}

/**
 * Upload un média (Buffer) dans Supabase Storage.
 * @param {Buffer} buffer - contenu du fichier
 * @param {string} nomFichier - nom unique (ex: "cours-reseaux.pdf")
 * @param {string} mimeType - type MIME
 * @returns {Promise<{ url: string, path: string }>}
 */
async function uploadMedia(buffer, nomFichier, mimeType) {
  await ensureBucket();

  const path = `uploads/${Date.now()}_${nomFichier}`;
  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(path, buffer, { contentType: mimeType, upsert: false });

  if (error) throw new Error(`[Storage] Upload échoué : ${error.message}`);

  const { data } = supabase.storage.from(BUCKET).getPublicUrl(path);
  return { url: data.publicUrl, path };
}

/**
 * Supprime un fichier du bucket.
 * @param {string} storagePath
 */
async function supprimerMedia(storagePath) {
  if (!storagePath) return;
  const { error } = await supabase.storage.from(BUCKET).remove([storagePath]);
  if (error) {
    console.warn("[Storage] Suppression échouée :", error.message);
  }
}

/**
 * Télécharge un fichier en Buffer pour l'envoyer sur WhatsApp.
 * @param {string} storagePath
 * @returns {Promise<Buffer>}
 */
async function downloadMedia(storagePath) {
  const { data, error } = await supabase.storage
    .from(BUCKET)
    .download(storagePath);
  if (error) throw new Error(`[Storage] Download échoué : ${error.message}`);
  return Buffer.from(await data.arrayBuffer());
}

module.exports = {
  BUCKET,
  ensureBucket,
  uploadMedia,
  supprimerMedia,
  downloadMedia,
};
