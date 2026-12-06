/**
 * CORTEX — mémoire sémantique des cours (Section 8).
 *
 * Ingère images, PDF, Word, Excel, PowerPoint et fichiers texte :
 * extraction → analyse Llama → stockage dans cours_cortex.
 */

const { appelGroq } = require("./brain");
const db = require("./db");
const messages = require("../messages");
const {
  extractTextFromMessage,
  resolveDocumentMedia,
} = require("../utils/documentParser");
const { trackBotMessageSent } = require("../stats");

/** Longueur minimale de texte exploitable extrait d'un document. */
const MIN_CONTENU_LEN = 50;

/** Réponse + tracking (fire-and-forget sur le compteur). */
async function repondre(message, texte) {
  await message.reply(messages.formaterPourWhatsApp(texte));
  trackBotMessageSent();
}

/**
 * Vérifie si un message (ou un fichier cité) porte un document ingestible par CORTEX.
 * @param {Object} message
 * @returns {Promise<boolean>}
 */
async function aDocumentIngestible(message) {
  const media = await resolveDocumentMedia(message);
  return Boolean(media);
}

/**
 * Ingère un document de cours : extraction multi-format → analyse Llama → stockage.
 * @param {Object} message - message whatsapp-web.js (média direct ou citation)
 */
async function ingerer(message) {
  try {
    await repondre(message, messages.cortexLectureEnCours());

    let extrait;
    try {
      extrait = await extractTextFromMessage(message);
    } catch (err) {
      if (err.message === "AUCUN_MEDIA") {
        await repondre(message, messages.cortexAucunFichier());
        return;
      }
      if (err.message === "FORMAT_NON_SUPPORTE") {
        await repondre(message, messages.cortexFormatNonSupporte(err.supported));
        return;
      }
      throw err;
    }

    const { text: contenuBrut, label, filename } = extrait;

    if (!contenuBrut || contenuBrut.trim().length < MIN_CONTENU_LEN) {
      const hint =
        label === "Image (OCR)"
          ? "Photo illisible ou scan de mauvaise qualité — essayez un PDF texte ou une photo plus nette."
          : "Document vide ou sans texte extractible (ex. PDF scanné sans couche texte).";
      await repondre(message, messages.cortexTexteIllisible(hint));
      return;
    }

    const promptAnalyse = `
Analyse ce document académique et réponds UNIQUEMENT en JSON valide, sans markdown, sans backticks.
Format exact : {"titre":"...","resume":"...","mots_cles":["...","...","..."]}
Le résumé doit faire max 100 mots. Les mots_cles doivent être 5 termes clés du document.
Document : ${contenuBrut.substring(0, 3000)}
    `.trim();

    let meta;
    try {
      const reponseJson = await appelGroq(
        [
          {
            role: "system",
            content:
              "Tu es un assistant qui analyse des documents académiques. Tu réponds uniquement en JSON valide.",
          },
          { role: "user", content: promptAnalyse },
        ],
        undefined,
        { temperature: 0.2 }
      );
      meta = JSON.parse(extraireJson(reponseJson));
    } catch (err) {
      console.warn("[CORTEX] Analyse Llama échouée, métadonnées par défaut :", err.message);
      meta = {
        titre: filename || "Document sans titre",
        resume: contenuBrut.substring(0, 200),
        mots_cles: [],
      };
    }

    await db.insererCortex({
      titre: meta.titre || filename || "Document sans titre",
      contenu_indexable: contenuBrut,
      resume: meta.resume || contenuBrut.substring(0, 200),
      mots_cles: Array.isArray(meta.mots_cles) ? meta.mots_cles : [],
      enregistre_par: (message.author || message.from).replace(
        /@c\.us|@g\.us|@lid/g,
        ""
      ),
    });

    const total = await db.compterCortex();
    const motsCles = Array.isArray(meta.mots_cles) ? meta.mots_cles.join(", ") : "—";

    await repondre(
      message,
      messages.cortexIngestionOk({
        titre: meta.titre,
        label,
        filename,
        motsCles,
        total,
      })
    );
  } catch (err) {
    console.error("[CORTEX] Erreur ingestion :", err.message);
    await repondre(message, messages.cortexErreurIngestion());
  }
}

/**
 * Commande !ask [question] — interroge la base CORTEX via Llama.
 */
async function ask(message, question) {
  try {
    const cours = await db.coursRecents(5);

    if (!cours || cours.length === 0) {
      await repondre(message, messages.cortexAucunCours());
      return;
    }

    const contexte = cours
      .map((c) => `[${c.titre}]\n${(c.contenu_indexable || "").substring(0, 800)}`)
      .join("\n---\n");

    const reponse = await appelGroq(
      [
        {
          role: "system",
          content: `Tu es BROOK, assistant académique. Réponds UNIQUEMENT à partir des documents fournis.
Si la réponse n'est pas dans les documents, dis-le clairement.
Cite toujours le document source entre parenthèses. Réponds en français. Sois concis.
Format WhatsApp uniquement : *gras*, _italique_, \`code\`. Pas d'ASCII art, pas de blocs \`\`\`, pas de tableaux.`,
        },
        {
          role: "user",
          content: `Documents disponibles :\n${contexte}\n\nQuestion : ${question}`,
        },
      ],
      undefined,
      { temperature: 0.4 }
    );

    await repondre(message, messages.cortexReponse({ question, reponse }));
  } catch (err) {
    console.error("[CORTEX] Erreur ask :", err.message);
    await repondre(message, messages.cortexErreurAsk());
  }
}

/** Commande !cours — liste tous les documents en mémoire. */
async function listerCours(message) {
  try {
    const cours = await db.listerCortex();

    if (!cours || cours.length === 0) {
      await repondre(message, messages.cortexListeVide());
      return;
    }

    await repondre(message, messages.cortexListeCours(cours));
  } catch (err) {
    console.error("[CORTEX] Erreur listerCours :", err.message);
    await repondre(message, messages.cortexErreurListe());
  }
}

function extraireJson(texte) {
  const t = String(texte || "").trim();
  const debut = t.indexOf("{");
  const fin = t.lastIndexOf("}");
  if (debut >= 0 && fin > debut) return t.slice(debut, fin + 1);
  return t;
}

module.exports = {
  aDocumentIngestible,
  ingerer,
  ask,
  listerCours,
};
