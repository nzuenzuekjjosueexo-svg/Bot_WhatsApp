/**
 * Extraction de texte depuis images (tableaux, emplois du temps) via Tesseract.
 */

const Tesseract = require("tesseract.js");

/**
 * Extrait le texte d'une image (buffer base64).
 * @param {string} base64
 * @param {string} [_mime] — réservé pour extensions futures
 * @returns {Promise<string>}
 */
async function extractTextFromImageBase64(base64, _mime = "image/jpeg") {
  const buffer = Buffer.from(base64, "base64");
  const result = await Tesseract.recognize(buffer, "fra", {
    logger: () => {},
  });
  return (result.data?.text || "").trim();
}

/**
 * Résout le message porteur d'une image (!garder direct ou reply à une photo).
 * @returns {Promise<{ data: string, mimetype: string } | null>}
 */
async function resolveImageMediaForOcr(message) {
  let target = message;

  if (!message.hasMedia && message.hasQuotedMsg) {
    try {
      const quoted = await message.getQuotedMessage();
      if (quoted?.hasMedia) target = quoted;
    } catch (err) {
      console.warn("[ocr] Lecture message cité :", err.message);
    }
  }

  if (!target?.hasMedia) return null;

  try {
    const media = await target.downloadMedia();
    if (!media?.data || !media.mimetype?.startsWith("image/")) {
      return null;
    }
    return { data: media.data, mimetype: media.mimetype };
  } catch (err) {
    console.error("[ocr] Téléchargement image :", err.message);
    return null;
  }
}

module.exports = {
  extractTextFromImageBase64,
  resolveImageMediaForOcr,
};
