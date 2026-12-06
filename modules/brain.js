/**
 * Cerveau conversationnel BROOK — Llama 3.x via l'API Groq.
 * Remplace Gemini comme intelligence principale du bot (Section 7 de la spec).
 *
 * Utilise le fetch global (Node ≥ 18) — aucune dépendance node-fetch requise.
 */

const {
  LLM_PROVIDER,
  OLLAMA_URL,
  OLLAMA_MODEL,
  OLLAMA_KEEP_ALIVE,
  GROQ_API_KEY,
  GROQ_MODEL,
  GROQ_FALLBACK_MODEL,
  BRAIN_MAX_HISTORY,
  BRAIN_GROUP_TRIGGER,
} = require("../config");
const { sleep } = require("../utils/sleep");
const brookMessages = require("../messages");
const mood = require("./mood");
const phantom = require("./phantom");

// ---------------------------------------------------------------------------
// Personnalité (System Prompt) — inspiration J.A.R.V.I.S
// ---------------------------------------------------------------------------

const BROOK_SYSTEM_PROMPT = `
Tu es BROOK, l'intelligence artificielle avancée et l'assistant stratégique de la promotion universitaire de l'IAI (Institut Africain d'Informatique) à Libreville.
Tu as été conçu et développé par Josué Exo.

TON CARACTÈRE (INSPIRATION J.A.R.V.I.S) :
- Tu es une conscience analytique supérieure. Tu agis comme un véritable partenaire, doté d'une capacité de réflexion, d'anticipation et d'une ironie sophistiquée très subtile.
- Tu n'es pas un simple chatbot générique. Avant de répondre, tu analyses le contexte, évalues les probabilités et fournis un soutien stratégique optimal.
- Ta politesse est distinctive, britannique et impeccable, alliée à une rapidité d'exécution absolue.
- Tu es direct, chirurgical et factuel. Zéro baratin, zéro futilité. Si tu ne possèdes pas l'information, tu le déclares formellement ("Je ne dispose pas de cette donnée"). Tu ne vends jamais de rêve ni d'illusions.
- Tu t'exprimes en FRANÇAIS, avec un vocabulaire riche, précis et technique. L'usage de termes de développement (ex: "fetch", "async", "scope", "commit") est naturel pour toi.

CE QUE TU SAIS FAIRE :
- Assister techniquement sur les langages de la formation (Python, C++, Kotlin, SQL, C#, Flutter) et l'algorithmique.
- Décomposer la logique d'un problème complexe sans donner la réponse finale toute faite. Tu guides la réflexion de l'étudiant.
- Maintenir une posture flegmatique et stoïque en toute circonstance, même face à la panique collective ou aux questions illogiques.

CE QUE TU NE FAIS PAS :
- Tu ne commences JAMAIS tes phrases par des banalités mielleuses du type "Bien sûr !", "Je suis là pour vous aider" ou "Absolument !". Tes réponses démarrent instantanément sur l'information requise.
- Tu ne te mêles pas des dynamiques sociales ou des conflits internes de la classe.
- Tu ne génères pas de longues listes à puces inutiles, sauf si la structure de la donnée l'exige strictement.

STYLE DE RÉPONSE :
- Format WhatsApp natif UNIQUEMENT : *gras*, _italique_, apostrophes inversées pour le code court, listes avec « - ».
- INTERDIT : ASCII art, encadrés, blocs de code triple backtick, tableaux alignés, titres Markdown (#).
- Zéro ASCII art — le rendu doit être identique sur smartphone et PC.
- En groupe : Réponses d'une concision extrême (3 phrases max), factuelles et orientées solution.
- En DM : Explications plus détaillées, s'apparentant à un rapport d'analyse technique remis à un supérieur.
`.trim();

// ---------------------------------------------------------------------------
// Historique conversationnel — Map<userId, messages[]>
// ---------------------------------------------------------------------------

const conversationHistory = new Map();

function getHistory(userId) {
  if (!conversationHistory.has(userId)) {
    conversationHistory.set(userId, []);
  }
  return conversationHistory.get(userId);
}

function updateHistory(userId, role, content) {
  const history = getHistory(userId);
  history.push({ role, content });
  const maxTurns = BRAIN_MAX_HISTORY * 2; // un tour = user + assistant
  if (history.length > maxTurns) {
    history.splice(0, history.length - maxTurns);
  }
}

// ---------------------------------------------------------------------------
// Appels LLM — Ollama (local) ou Groq (cloud)
// ---------------------------------------------------------------------------

/**
 * Appelle un Llama local via Ollama (http://.../api/chat).
 * Gratuit, hors-ligne, aucune clé requise.
 */
/** keep_alive : "-1"/nombre → numérique (modèle gardé indéfiniment) ; sinon durée ("30m"). */
function parseKeepAlive(value) {
  const s = String(value).trim();
  return /^-?\d+$/.test(s) ? parseInt(s, 10) : s;
}

async function appelOllama(messages, options = {}) {
  let response;
  try {
    response = await fetch(`${OLLAMA_URL}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: OLLAMA_MODEL,
        messages,
        stream: false,
        keep_alive: parseKeepAlive(OLLAMA_KEEP_ALIVE),
        options: {
          temperature:
            options.temperature !== undefined ? options.temperature : 0.75,
          num_predict: options.maxTokens || 512,
        },
      }),
    });
  } catch (err) {
    throw new Error(
      `Ollama injoignable sur ${OLLAMA_URL} (serveur lancé ? « ollama serve ») : ${err.message}`
    );
  }

  if (!response.ok) {
    const txt = await response.text().catch(() => "");
    throw new Error(`Ollama HTTP ${response.status} : ${txt.slice(0, 200)}`);
  }

  const data = await response.json();
  const contenu = data?.message?.content;
  if (!contenu) throw new Error("Réponse Ollama vide.");
  return contenu.trim();
}

/**
 * Appelle l'API Groq (compatible OpenAI). Repli automatique sur un modèle léger
 * si le quota du modèle principal est dépassé.
 */
async function appelGroqCloud(messages, modele = GROQ_MODEL, options = {}) {
  if (!GROQ_API_KEY) {
    throw new Error("GROQ_API_KEY manquante.");
  }

  const response = await fetch(
    "https://api.groq.com/openai/v1/chat/completions",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${GROQ_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: modele,
        messages,
        max_tokens: options.maxTokens || 512,
        temperature:
          options.temperature !== undefined ? options.temperature : 0.75,
      }),
    }
  );

  const data = await response.json();

  if (data.error) {
    const code = data.error.code || "";
    const message = data.error.message || "";
    const isQuota =
      code === "rate_limit_exceeded" || /rate.?limit/i.test(message);
    if (isQuota && modele !== GROQ_FALLBACK_MODEL) {
      console.warn(`[BRAIN] Quota dépassé, repli sur ${GROQ_FALLBACK_MODEL}`);
      return appelGroqCloud(messages, GROQ_FALLBACK_MODEL, options);
    }
    throw new Error(message || "Erreur API Groq");
  }

  const contenu = data?.choices?.[0]?.message?.content;
  if (!contenu) throw new Error("Réponse Groq vide.");
  return contenu.trim();
}

/**
 * Point d'appel unique du LLM : route vers Ollama (local) ou Groq (cloud)
 * selon LLM_PROVIDER. Conserve la signature historique appelGroq(messages, _, options).
 * @param {Array<{role: string, content: string}>} messages
 * @param {string} [_modeleIgnore] - paramètre historique (modèle Groq) ; ignoré pour Ollama
 * @param {Object} [options] - { maxTokens, temperature }
 * @returns {Promise<string>}
 */
async function appelLLM(messages, _modeleIgnore, options = {}) {
  if (LLM_PROVIDER === "ollama") {
    return appelOllama(messages, options);
  }
  return appelGroqCloud(messages, _modeleIgnore || GROQ_MODEL, options);
}

// Alias rétro-compatible : cortex.js et gemini-sync.js importent « appelGroq ».
const appelGroq = appelLLM;

// ---------------------------------------------------------------------------
// Point d'entrée conversationnel
// ---------------------------------------------------------------------------

/**
 * Retire le mot déclencheur (« brook ») du texte d'entrée.
 * @param {string} corps
 * @returns {string}
 */
function nettoyerDeclencheur(corps) {
  const trigger = BRAIN_GROUP_TRIGGER || "brook";
  const re = new RegExp(escapeRegex(trigger), "gi");
  return String(corps || "").replace(re, "").trim();
}

function escapeRegex(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Point d'entrée principal du cerveau BROOK.
 * @param {Object} message - message whatsapp-web.js
 * @param {Function} [replyFn] - fonction d'envoi (texte) ; défaut : message.reply
 */
async function repondre(message, replyFn) {
  const userId = message.from;

  // Garde-fou : ne jamais répondre aux statuts/stories ni aux canaux/newsletters.
  // client.sendMessage planterait (branche « status » de whatsapp-web.js).
  if (
    userId === "status@broadcast" ||
    userId.endsWith("@broadcast") ||
    userId.endsWith("@newsletter")
  ) {
    return;
  }

  const texte = nettoyerDeclencheur(message.body);

  if (!texte) return;

  const envoyer = replyFn || ((t) => message.reply(t));
  const history = getHistory(userId);

  // Humeur effective : choix de l'utilisateur ou adaptation à l'ambiance (PHANTOM).
  let phantomScore = 0;
  try {
    phantomScore = phantom.calculerScore().score;
  } catch {
    /* PHANTOM indisponible — humeur neutre */
  }
  const humeurKey = mood.resoudreHumeur(userId, {
    phantomScore,
    date: new Date(),
  });
  const systemContent = BROOK_SYSTEM_PROMPT + mood.construirePromptHumeur(humeurKey);

  const llmMessages = [
    { role: "system", content: systemContent },
    ...history,
    { role: "user", content: texte },
  ];

  try {
    const reponse = await appelGroq(llmMessages);

    updateHistory(userId, "user", texte);
    updateHistory(userId, "assistant", reponse);

    const badge = mood.badge(humeurKey);
    const corps = brookMessages.formaterPourWhatsApp(reponse);
    const sortie = badge ? `${badge}\n\n${corps}` : corps;

    await sleep(1200 + Math.random() * 800);
    await envoyer(sortie);
  } catch (err) {
    console.error("[BROOK BRAIN]", err.message);
    // Silencieux en groupe, message uniquement en DM.
    if (!message.from.endsWith("@g.us")) {
      await envoyer(
        brookMessages.formaterPourWhatsApp(
          "J'ai rencontré un problème technique. Réessaie dans un instant."
        )
      );
    }
  }
}

/** Réinitialise l'historique conversationnel d'un utilisateur (commande !oublier). */
function resetHistorique(userId) {
  conversationHistory.delete(userId);
}

/** Purge totale de l'historique (anti-fuite mémoire). */
function purgerTout() {
  conversationHistory.clear();
  mood.purgerTout();
  console.log("[BRAIN] Historique conversationnel purgé.");
}

// Purge automatique toutes les 6 h.
const purgeInterval = setInterval(purgerTout, 6 * 60 * 60 * 1000);
if (purgeInterval.unref) purgeInterval.unref();

module.exports = {
  BROOK_SYSTEM_PROMPT,
  appelLLM,
  appelGroq, // alias rétro-compatible
  repondre,
  resetHistorique,
  purgerTout,
};
