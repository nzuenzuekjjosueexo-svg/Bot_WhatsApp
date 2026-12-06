/**
 * Extraction de texte depuis les pièces jointes WhatsApp (images, PDF, Office, texte).
 * Utilisé par CORTEX et réutilisable pour !garder / OCR.
 */

const pdfParse = require("pdf-parse");
const mammoth = require("mammoth");
const XLSX = require("xlsx");
const { extractTextFromImageBase64 } = require("../ocr");

/** Limite de caractères indexables (évite de saturer Llama / Supabase). */
const MAX_TEXTE_LEN = 50000;

const MIME_IMAGE = /^image\//i;
const MIME_PDF = /^application\/pdf$/i;
const MIME_DOCX =
  /^application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document$/i;
const MIME_XLSX =
  /^application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet$/i;
const MIME_PPTX =
  /^application\/vnd\.openxmlformats-officedocument\.presentationml\.presentation$/i;
const MIME_TEXT = /^text\//i;

/** Extensions reconnues si le MIME WhatsApp est vague (octet-stream). */
const EXTENSIONS = {
  ".pdf": "pdf",
  ".txt": "text",
  ".md": "text",
  ".csv": "text",
  ".json": "text",
  ".docx": "docx",
  ".xlsx": "xlsx",
  ".xls": "xlsx",
  ".pptx": "pptx",
  ".png": "image",
  ".jpg": "image",
  ".jpeg": "image",
  ".webp": "image",
  ".gif": "image",
};

/**
 * Déduit le type logique depuis MIME + nom de fichier.
 * @returns {"image"|"pdf"|"docx"|"xlsx"|"pptx"|"text"|null}
 */
function detectType(mimeType, filename) {
  const mime = String(mimeType || "").toLowerCase();
  if (MIME_IMAGE.test(mime)) return "image";
  if (MIME_PDF.test(mime)) return "pdf";
  if (MIME_DOCX.test(mime)) return "docx";
  if (MIME_XLSX.test(mime) || mime === "application/vnd.ms-excel") return "xlsx";
  if (MIME_PPTX.test(mime)) return "pptx";
  if (MIME_TEXT.test(mime)) return "text";

  const ext = extensionFromFilename(filename);
  return EXTENSIONS[ext] || null;
}

function extensionFromFilename(filename) {
  if (!filename) return "";
  const dot = filename.lastIndexOf(".");
  if (dot < 0) return "";
  return filename.slice(dot).toLowerCase();
}

function labelType(type) {
  const labels = {
    image: "Image (OCR)",
    pdf: "PDF",
    docx: "Word (.docx)",
    xlsx: "Excel",
    pptx: "PowerPoint (.pptx)",
    text: "Texte",
  };
  return labels[type] || type;
}

/**
 * Extrait le texte d'un buffer selon son type.
 * @param {Buffer} buffer
 * @param {string} mimeType
 * @param {string} [filename]
 * @returns {Promise<{ text: string, type: string, label: string }>}
 */
async function extractTextFromBuffer(buffer, mimeType, filename) {
  const type = detectType(mimeType, filename);
  if (!type) {
    const err = new Error("FORMAT_NON_SUPPORTE");
    err.supported =
      "images (JPG, PNG…), PDF, Word (.docx), Excel (.xlsx), PowerPoint (.pptx), fichiers texte (.txt, .csv, .md)";
    throw err;
  }

  let text = "";

  switch (type) {
    case "image": {
      const base64 = buffer.toString("base64");
      text = await extractTextFromImageBase64(base64, mimeType);
      break;
    }
    case "pdf": {
      const data = await pdfParse(buffer);
      text = data?.text || "";
      break;
    }
    case "docx": {
      const result = await mammoth.extractRawText({ buffer });
      text = result?.value || "";
      break;
    }
    case "xlsx": {
      const workbook = XLSX.read(buffer, { type: "buffer" });
      const parts = [];
      for (const sheetName of workbook.SheetNames) {
        const sheet = workbook.Sheets[sheetName];
        const csv = XLSX.utils.sheet_to_csv(sheet, { blankrows: false });
        if (csv.trim()) {
          parts.push(`[Feuille: ${sheetName}]\n${csv}`);
        }
      }
      text = parts.join("\n\n");
      break;
    }
    case "pptx": {
      text = await extractTextFromPptx(buffer);
      break;
    }
    case "text": {
      text = buffer.toString("utf8");
      break;
    }
    default:
      throw new Error("FORMAT_NON_SUPPORTE");
  }

  text = normaliserTexte(text);
  if (text.length > MAX_TEXTE_LEN) {
    text = `${text.slice(0, MAX_TEXTE_LEN)}\n\n[… document tronqué …]`;
  }

  return { text, type, label: labelType(type) };
}

/**
 * PPTX : archive ZIP de slides XML — extraction légère via JSZip (dépendance mammoth).
 */
async function extractTextFromPptx(buffer) {
  const JSZip = require("jszip");
  const zip = await JSZip.loadAsync(buffer);
  const textes = [];

  for (const [name, file] of Object.entries(zip.files)) {
    if (!/^ppt\/slides\/slide\d+\.xml$/i.test(name) || file.dir) continue;
    const xml = await file.async("string");
    const matches = xml.match(/<a:t[^>]*>([^<]*)<\/a:t>/g) || [];
    const ligne = matches
      .map((m) => m.replace(/<[^>]+>/g, ""))
      .join(" ")
      .trim();
    if (ligne) textes.push(ligne);
  }

  return textes.join("\n");
}

function normaliserTexte(text) {
  return String(text || "")
    .replace(/\r\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Télécharge le média d'un message (ou du message cité) si le format est supporté.
 * @param {Object} message - message whatsapp-web.js
 * @returns {Promise<{ buffer: Buffer, mimetype: string, filename: string|null, type: string, label: string } | null>}
 */
async function resolveDocumentMedia(message) {
  let target = message;

  if (!message.hasMedia && message.hasQuotedMsg) {
    try {
      const quoted = await message.getQuotedMessage();
      if (quoted?.hasMedia) target = quoted;
    } catch (err) {
      console.warn("[documentParser] Lecture message cité :", err.message);
    }
  }

  if (!target?.hasMedia) return null;

  try {
    const media = await target.downloadMedia();
    if (!media?.data) return null;

    const mimetype = media.mimetype || "";
    const filename = media.filename || null;
    const type = detectType(mimetype, filename);

    if (!type) return null;

    const buffer = Buffer.from(media.data, "base64");
    return {
      buffer,
      mimetype,
      filename,
      type,
      label: labelType(type),
    };
  } catch (err) {
    console.error("[documentParser] Téléchargement :", err.message);
    return null;
  }
}

/**
 * Point d'entrée : message WhatsApp → texte extrait.
 * @param {Object} message
 * @returns {Promise<{ text: string, type: string, label: string, filename: string|null }>}
 */
async function extractTextFromMessage(message) {
  const media = await resolveDocumentMedia(message);
  if (!media) {
    const err = new Error("AUCUN_MEDIA");
    err.supported =
      "images, PDF, .docx, .xlsx, .pptx, .txt, .csv, .md — ou réponds à un fichier avec le tag #cours";
    throw err;
  }

  const { text, type, label } = await extractTextFromBuffer(
    media.buffer,
    media.mimetype,
    media.filename
  );

  return { text, type, label, filename: media.filename };
}

module.exports = {
  detectType,
  extractTextFromBuffer,
  extractTextFromMessage,
  resolveDocumentMedia,
  labelType,
  MAX_TEXTE_LEN,
};
