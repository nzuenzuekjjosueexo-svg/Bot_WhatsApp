/**
 * Templates de réponses BROOK — rendu natif WhatsApp uniquement.
 * *gras* · _italique_ · `code` · listes « - » · lignes vides entre sections.
 * Zéro ASCII art, zéro blocs ``` — lisible identiquement sur mobile et PC.
 */

// ---------------------------------------------------------------------------
// Moteur de rendu central
// ---------------------------------------------------------------------------

/**
 * Génère une carte de réponse native WhatsApp.
 * @param {Object} config
 * @param {string} config.titre - Titre avec emoji — rendu en gras
 * @param {Array<{emoji?: string, label: string, valeur: string, code?: boolean}>} [config.champs]
 * @param {string} [config.footer] - Ligne finale en italique
 */
function genererCarte({ titre, champs = [], footer, footerItalique = true } = {}) {
  const lignes = [`*${titre}*`, ""];

  for (const champ of champs) {
    const valeur = champ.code ? `\`${champ.valeur}\`` : champ.valeur;
    const prefixe = champ.emoji ? `${champ.emoji} ` : "";
    lignes.push(`${prefixe}*${champ.label} :* ${valeur}`);
  }

  if (footer) {
    lignes.push("");
    lignes.push(footerItalique ? `_${footer}_` : footer);
  }

  return lignes.join("\n");
}

/** Erreur générique. */
function erreurCarte(messageErreur) {
  return [
    "*❌ ERREUR*",
    "",
    `_${messageErreur}_`,
    "_Tape_ `!aide` _pour la liste des commandes._",
  ].join("\n");
}

/** Liste à puces sous un titre. */
function genererListe({ titre, lignes = [], footer } = {}) {
  const parts = [`*${titre}*`, ""];
  for (const line of lignes) parts.push(`- ${line}`);
  if (footer) {
    parts.push("");
    parts.push(`_${footer}_`);
  }
  return parts.join("\n");
}

/** Supprime ASCII art et Markdown incompatible WhatsApp (réponses IA brutes). */
function nettoyerReponseIA(texte) {
  if (!texte) return "";
  let t = String(texte);

  t = t.replace(/[┌┐└┘├┤┬┴┼─│═║╚╔╩╦╠╬╧╨╤╥╙╘╒╓╫╪█▄▌▐▀░▒▓╡╢╖╕╣╗╝╜╛┐]/g, "");
  t = t.replace(/\*\*(.+?)\*\*/g, "*$1*");
  t = t.replace(/__(.+?)__/g, "_$1_");
  t = t.replace(/^#{1,6}\s+(.+)$/gm, "*$1*");
  t = t.replace(/```[\w]*\n?([\s\S]*?)```/g, (_, code) => {
    const trimmed = code.trim();
    if (!trimmed) return "";
    if (trimmed.length <= 100 && !trimmed.includes("\n")) return `\`${trimmed}\``;
    return trimmed;
  });
  t = t.replace(/```/g, "");
  t = t.replace(/\n{3,}/g, "\n\n");

  return t.trim();
}

/** Tous les messages sortants passent par ce filtre (texte statique + IA). */
function formaterPourWhatsApp(texte) {
  return nettoyerReponseIA(texte);
}

// ---------------------------------------------------------------------------
// CORTEX
// ---------------------------------------------------------------------------

function cortexLectureEnCours() {
  return genererCarte({
    titre: "🧠 CORTEX",
    champs: [{ emoji: "⏳", label: "Statut", valeur: "Lecture du document en cours…" }],
    footer: "PDF, image, Word, Excel, PPT ou texte.",
  });
}

function cortexAucunFichier() {
  return [
    genererCarte({
      titre: "📄 CORTEX",
      champs: [{ emoji: "⚠️", label: "Résultat", valeur: "Aucun fichier détecté" }],
      footer: "Joignez un document ou répondez à un fichier avec `#cours`.",
    }),
    "",
    "_Formats : images, PDF, .docx, .xlsx, .pptx, .txt, .csv, .md_",
  ].join("\n");
}

function cortexFormatNonSupporte(supported) {
  return genererCarte({
    titre: "📄 CORTEX",
    champs: [
      {
        emoji: "⚠️",
        label: "Format",
        valeur: `non pris en charge — acceptés : ${supported || "images, PDF, Office, texte"}`,
      },
    ],
  });
}

function cortexTexteIllisible(hint) {
  return genererCarte({
    titre: "📄 CORTEX",
    champs: [{ emoji: "⚠️", label: "Lecture", valeur: "Texte trop court ou illisible" }],
    footer: hint,
  });
}

function cortexIngestionOk({ titre, label, filename, motsCles, total }) {
  const champs = [
    { emoji: "📘", label: "Titre", valeur: titre || "Document sans titre" },
    { emoji: "📄", label: "Type", valeur: label },
  ];
  if (filename) champs.push({ emoji: "📎", label: "Fichier", valeur: filename });
  champs.push(
    { emoji: "🏷️", label: "Mots-clés", valeur: motsCles || "—" },
    { emoji: "🔍", label: "Chercher", valeur: "!ask [ta question]", code: true },
    { emoji: "📚", label: "Total en mémoire", valeur: `${total} document(s)` }
  );
  return genererCarte({
    titre: "🧠 COURS INGÉRÉ PAR CORTEX",
    champs,
    footer: "Cortex a tout retenu. Pose tes questions.",
  });
}

function cortexErreurIngestion() {
  return erreurCarte("Erreur lors de la lecture du document. Réessaie avec un autre format.");
}

function cortexAucunCours() {
  return genererCarte({
    titre: "🧠 CORTEX",
    champs: [
      {
        emoji: "📭",
        label: "Mémoire",
        valeur: "Aucun cours enregistré — envoie un document avec `#cours`",
      },
    ],
  });
}

function cortexReponse({ question, reponse }) {
  const corps = nettoyerReponseIA(reponse);
  return [
    "*🧠 CORTEX — RÉPONSE*",
    "",
    `💡 *Question :* ${question}`,
    "",
    corps,
    "",
    "_Tape_ `!ask [autre question]` _pour continuer._",
  ].join("\n");
}

function cortexErreurAsk() {
  return erreurCarte("Erreur lors de la recherche CORTEX. Réessaie.");
}

function cortexListeCours(cours) {
  const liste = cours
    .map((c, i) => {
      const date = new Date(c.enregistre_le).toLocaleDateString("fr-FR");
      return `${i + 1}. ${c.titre} _(${date})_`;
    })
    .join("\n");

  return [
    `*📚 COURS EN MÉMOIRE (${cours.length})*`,
    "",
    liste,
    "",
    "_Tape_ `!ask [question]` _pour interroger la base._",
  ].join("\n");
}

function cortexListeVide() {
  return genererCarte({
    titre: "📚 CORTEX",
    champs: [{ emoji: "📭", label: "Mémoire", valeur: "Aucun document enregistré" }],
  });
}

function cortexErreurListe() {
  return erreurCarte("Erreur de lecture de la base CORTEX.");
}

function cortexAskSyntax() {
  return erreurCarte("Usage : `!ask [ta question]`");
}

// ---------------------------------------------------------------------------
// PHANTOM
// ---------------------------------------------------------------------------

function phantomVibe({ score, niveau, emoji, conseil }) {
  return genererCarte({
    titre: "📊 PHANTOM — APERÇU",
    champs: [
      { emoji: "🌡️", label: "Score actuel", valeur: `${score}/100` },
      { emoji: emoji || "📊", label: "Niveau", valeur: niveau },
      { emoji: "💡", label: "Conseil", valeur: conseil },
    ],
    footer: "Rapport complet publié automatiquement chaque lundi à 8h.",
  });
}

function phantomRapportHebdo({ score, niveau, emoji, conseil, metrics, dateLabel }) {
  return [
    `*📊 BAROMÈTRE PHANTOM — ${dateLabel}*`,
    "",
    `🌡️ *Score de stress collectif :* ${score}/100`,
    `${emoji} *Niveau :* ${niveau}`,
    "",
    "*📈 Indicateurs anonymes :*",
    `- Messages nocturnes (22h–5h) : ${metrics.nightMessages}`,
    `- Questions posées : ${metrics.questionsCount}`,
    `- Signaux de stress : ${metrics.stressKeywordHits}`,
    "",
    `💡 *Conseil :* ${conseil}`,
    "",
    "_Aucun message personnel n'est stocké ni lu. 🔒_",
    "_Ces données sont effacées automatiquement chaque lundi._",
  ].join("\n");
}

function phantomAlerte({ score, seuil, detecteLe }) {
  return genererCarte({
    titre: "🚨 ALERTE PHANTOM",
    champs: [
      { emoji: "📊", label: "Score", valeur: `${score}/100 (seuil : ${seuil})` },
      { emoji: "📅", label: "Détecté le", valeur: detecteLe },
    ],
    footer:
      "Aucun message privé n'est lisible. Alerte basée sur des métriques agrégées.",
  });
}

// ---------------------------------------------------------------------------
// Cerveau — reset mémoire
// ---------------------------------------------------------------------------

function brainResetOk() {
  return genererCarte({
    titre: "🧠 MÉMOIRE EFFACÉE",
    champs: [{ emoji: "✅", label: "Statut", valeur: "Historique conversationnel réinitialisé" }],
    footer: "On repart de zéro.",
  });
}

// ---------------------------------------------------------------------------
// Humeurs de BROOK (!humeur)
// ---------------------------------------------------------------------------

/**
 * Carte d'état d'humeur + liste des modes disponibles.
 * @param {Object} opts
 * @param {string} opts.choisie     - clé d'humeur choisie ("auto" possible)
 * @param {string} opts.effective   - clé d'humeur réellement appliquée
 * @param {Array}  opts.humeurs     - [{ key, emoji, label, description }]
 */
function humeurActuelle({ choisie, effective, humeurs = [] }) {
  const infoChoisie = humeurs.find((h) => h.key === choisie);
  const infoEffective = humeurs.find((h) => h.key === effective);

  const parts = ["*🎭 HUMEUR DE BROOK*", ""];

  if (infoChoisie) {
    parts.push(`${infoChoisie.emoji} *Mode :* ${infoChoisie.label}`);
  }
  if (choisie === "auto" && infoEffective) {
    parts.push(`${infoEffective.emoji} *Ressenti actuel :* ${infoEffective.label}`);
  }

  parts.push("", "*Modes disponibles :*");
  for (const h of humeurs) {
    parts.push(`- \`!humeur ${h.key}\` ${h.emoji} *${h.label}* — ${h.description}`);
  }

  parts.push("", "_Astuce : `!humeur auto` laisse BROOK ressentir l'ambiance de la promo._");
  return parts.join("\n");
}

/** Confirmation de changement d'humeur. */
function humeurChangee({ key, emoji, label, description }) {
  return genererCarte({
    titre: "🎭 HUMEUR MISE À JOUR",
    champs: [
      { emoji: emoji || "🎭", label: "Nouveau mode", valeur: label },
      { emoji: "📝", label: "Ton", valeur: description },
    ],
    footer:
      key === "auto"
        ? "BROOK s'adaptera désormais à l'ambiance de la promo."
        : "Reviens à l'adaptation automatique avec `!humeur auto`.",
  });
}

/** Humeur demandée inconnue → liste des modes valides. */
function humeurInconnue(demande, humeurs = []) {
  return genererListe({
    titre: "🎭 HUMEUR INCONNUE",
    lignes: humeurs.map((h) => `\`!humeur ${h.key}\` ${h.emoji} ${h.label}`),
    footer: `« ${demande} » n'existe pas. Choisis un mode ci-dessus.`,
  });
}

// ---------------------------------------------------------------------------
// Utilitaires
// ---------------------------------------------------------------------------

function formatRelativeTimeFrench(isoDate) {
  if (!isoDate) return "date inconnue";
  const date = new Date(isoDate);
  const now = new Date();
  const diffMin = Math.floor((now - date) / 60000);
  const diffHours = Math.floor((now - date) / 3600000);
  if (diffMin < 1) return "à l'instant";
  if (diffMin < 60) return `il y a ${diffMin} min`;
  if (diffHours < 24) return `il y a ${diffHours}h`;
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (
    date.getDate() === yesterday.getDate() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getFullYear() === yesterday.getFullYear()
  ) {
    return "hier";
  }
  const day = String(date.getDate()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  return `le ${day}/${month}`;
}

function maskGroupId(groupId) {
  if (!groupId) return "(inconnu)";
  const at = groupId.indexOf("@");
  if (at < 0) return groupId;
  const local = groupId.slice(0, at);
  const domain = groupId.slice(at);
  if (local.length <= 10) return groupId;
  return `${local.slice(0, 6)}…${local.slice(-3)}${domain}`;
}

const FRENCH_DAYS = [
  "dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi",
];

function extractDayHint(text) {
  if (!text) return null;
  const lower = text.toLowerCase();
  for (const day of FRENCH_DAYS) {
    if (new RegExp(`\\b${day}\\b`, "i").test(lower)) {
      return day.charAt(0).toUpperCase() + day.slice(1);
    }
  }
  const dateMatch = lower.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  if (dateMatch) {
    return `le ${dateMatch[1].padStart(2, "0")}/${dateMatch[2].padStart(2, "0")}`;
  }
  return null;
}

function previewContent(text, max = 60) {
  if (!text) return "(fichier joint)";
  const oneLine = text.replace(/\s+/g, " ").trim();
  if (oneLine.length <= max) return oneLine;
  return `${oneLine.slice(0, max - 1)}…`;
}

// ---------------------------------------------------------------------------
// !garder
// ---------------------------------------------------------------------------

function garderCarte({ cle, isPublic, fileName = null }) {
  const champs = [{ emoji: "🔑", label: "Clé", valeur: cle, code: true }];
  champs.push({
    emoji: isPublic ? "📢" : "🔒",
    label: "Visibilité",
    valeur: isPublic
      ? "Publique — accessible à toute la promo"
      : "Privée — visible par toi uniquement",
  });
  if (fileName) champs.push({ emoji: "📎", label: "Fichier", valeur: fileName });
  champs.push({ emoji: "📖", label: "Consulter", valeur: `!info ${cle}`, code: true });
  return genererCarte({
    titre: "✅ INFORMATION ENREGISTRÉE",
    champs,
    footer: isPublic ? "Enregistré avec succès." : "Personne d'autre n'y a accès.",
  });
}

function garderSuccess(cle) {
  return garderCarte({ cle, isPublic: true });
}

function garderSuccessWithMedia(cle, mime) {
  const typeLabel = mime?.startsWith("image/") ? "image" : "document";
  return garderCarte({ cle, isPublic: true, fileName: typeLabel });
}

function garderSyntaxError() {
  return genererCarte({
    titre: "⚠️ SYNTAXE !GARDER",
    champs: [
      { emoji: "📚", label: "Usage", valeur: "!garder [clé] [texte]", code: true },
      { emoji: "💡", label: "Exemple", valeur: "!garder math_tp Exercice 3 p.45", code: true },
    ],
    footer: "PDF, Word, Excel ou image en pièce jointe possible.",
  });
}

function garderAccessDenied() {
  return erreurCarte("Accès refusé pour cette clé. Consulte avec !info ou !index.");
}

function garderEmptyContent() {
  return erreurCarte("Contenu vide. Ajoute du texte ou une pièce jointe.");
}

function garderMediaTooLarge() {
  return erreurCarte("Fichier trop volumineux (> 16 Mo). Compresse ou partage un lien.");
}

function garderMediaDownloadError() {
  return erreurCarte("Téléchargement du fichier échoué. Réessaie.");
}

function garderSupabaseError() {
  return erreurCarte("Enregistrement impossible. Réessaie plus tard.");
}

function garderOcrProcessing() {
  return genererCarte({
    titre: "⏳ LECTURE EN COURS",
    champs: [{ emoji: "📄", label: "Statut", valeur: "Extraction du texte…" }],
    footer: "Compte 2 à 10 secondes selon le document.",
  });
}

function garderOcrSuccess(cle) {
  return garderCarte({ cle, isPublic: true, fileName: "texte extrait (OCR)" });
}

function garderOcrFailed() {
  return erreurCarte("Texte illisible. Photo plus nette ou saisie manuelle.");
}

function garderOcrEmpty() {
  return erreurCarte("Aucun texte détecté dans l'image.");
}

function garderMediaSchemaMissing() {
  return erreurCarte("Médias désactivés — exécute schema_migration_media.sql puis redémarre.");
}

function mesInfosCarte(rows) {
  if (!rows || rows.length === 0) {
    return genererCarte({
      titre: "🗂️ MES INFORMATIONS",
      champs: [{ emoji: "📭", label: "Total", valeur: "aucune clé enregistrée" }],
      footer: "Crée-en une avec !garder [clé] [texte].",
    });
  }
  const lignes = [`*🗂️ MES INFORMATIONS (${rows.length})*`, ""];
  for (const row of rows) {
    const visi = row.is_public ? "📢 publique" : "🔒 privée";
    lignes.push(`- \`${row.cle}\` — ${visi}`);
  }
  lignes.push("", "_Consulter : `!info [clé]` · Supprimer : `!supprimer [clé]`_");
  return lignes.join("\n");
}

function supprimerCarte(cle) {
  return genererCarte({
    titre: "🗑️ SUPPRESSION",
    champs: [{ emoji: "✅", label: "Clé supprimée", valeur: cle, code: true }],
    footer: "Suppression définitive effectuée.",
  });
}

function accesProtege(estPublique) {
  return estPublique
    ? "🔒 *Clé protégée* — Seul un admin peut modifier une info publique."
    : "🔒 *Clé privée* — Elle appartient à quelqu'un d'autre.";
}

// ---------------------------------------------------------------------------
// !oublier (legacy admin — conservé pour compatibilité)
// ---------------------------------------------------------------------------

function oublierSuccess(cle) {
  return supprimerCarte(cle);
}

function oublierAccessDenied() {
  return erreurCarte("!oublier réservé aux admins. Utilise !supprimer pour tes clés.");
}

function oublierSyntaxError() {
  return erreurCarte("Usage : !supprimer [clé] — ou !oublier pour effacer la mémoire du cerveau.");
}

function oublierNotFound(cle, suggestions = []) {
  const champs = [{ emoji: "🔍", label: "Recherché", valeur: cle, code: true }];
  if (suggestions.length > 0) {
    champs.push({
      emoji: "💡",
      label: "Similaires",
      valeur: suggestions.map((k) => `\`${k}\``).join(", "),
    });
  }
  return genererCarte({
    titre: "🔍 CLÉ INTROUVABLE",
    champs,
    footer: "Consulte !index pour la liste des clés.",
  });
}

function oublierSupabaseError() {
  return erreurCarte("Suppression impossible. Réessaie plus tard.");
}

// ---------------------------------------------------------------------------
// !info
// ---------------------------------------------------------------------------

function infoFound(cle, contenu, { approximate = false } = {}) {
  const champs = [];
  if (approximate) {
    champs.push({ emoji: "🔍", label: "Correspondance", valeur: "approximative" });
  }
  champs.push(
    { emoji: "🔑", label: "Clé", valeur: cle, code: true },
    { emoji: "📄", label: "Contenu", valeur: contenu }
  );
  return genererCarte({
    titre: `📋 ${cle.toUpperCase()}`,
    champs,
    footer: "Contacte un admin si l'info est obsolète.",
  });
}

function infoMediaCaption(cle, contenu, { approximate = false } = {}) {
  const text = contenu?.trim() || `Ressource : ${cle}`;
  const champs = [];
  if (approximate) {
    champs.push({ emoji: "🔍", label: "Correspondance", valeur: "approximative" });
  }
  champs.push(
    { emoji: "🔑", label: "Clé", valeur: cle, code: true },
    { emoji: "📎", label: "Fichier", valeur: "voir pièce jointe ci-dessous" },
    { emoji: "📄", label: "Légende", valeur: text }
  );
  return genererCarte({ titre: `📋 ${cle.toUpperCase()}`, champs });
}

function infoQuizMasked(cle, question, { approximate = false } = {}) {
  const tag = cle.startsWith("quiz_") ? cle.slice("quiz_".length) : cle;
  const champs = [];
  if (approximate) {
    champs.push({ emoji: "🔍", label: "Correspondance", valeur: "approximative" });
  }
  champs.push(
    { emoji: "🔑", label: "Clé", valeur: cle, code: true },
    { emoji: "❓", label: "Question", valeur: question },
    { emoji: "🔒", label: "Réponse", valeur: "masquée — lance !quiz" },
    { emoji: "🧠", label: "Jouer", valeur: `!quiz ${tag}`, code: true }
  );
  return genererCarte({ titre: "🧠 MODE QUIZ", champs });
}

function infoNotFound(cle) {
  return infoFuzzyNone(cle);
}

function infoFuzzyMultiple(keys) {
  return genererListe({
    titre: "🔍 CORRESPONDANCES",
    lignes: keys.map((k) => `\`${k}\` → \`!info ${k}\``),
    footer: `Pas de match exact — essaie !info ${keys[0]}`,
  });
}

function infoFuzzyNone(cle) {
  return genererCarte({
    titre: "🔍 INTROUVABLE",
    champs: [
      { emoji: "🔑", label: "Recherché", valeur: cle, code: true },
      { emoji: "📚", label: "Aide", valeur: "!index ou !aide", code: true },
    ],
  });
}

function infoSyntaxError() {
  return erreurCarte("Usage : !info [clé] — Exemple : !info math_tp");
}

function infoSupabaseError() {
  return erreurCarte("Base inaccessible. Réessaie plus tard.");
}

function suggestInfoContextual() {
  return genererCarte({
    titre: "🤖 SUGGESTION",
    champs: [
      { emoji: "📌", label: "Détecté", valeur: "évaluation / livrable" },
      { emoji: "📚", label: "Consulter", valeur: "!info [matière]", code: true },
    ],
    footer: "Exemple : !info math_tp",
  });
}

// ---------------------------------------------------------------------------
// Système / config
// ---------------------------------------------------------------------------

function cooldown() {
  return genererCarte({
    titre: "⌛ PATIENCE",
    champs: [{ emoji: "⏳", label: "Cooldown", valeur: "quelques secondes" }],
    footer: "Réessaie dans un instant.",
  });
}

function groupeIdInGroup(groupId) {
  return genererCarte({
    titre: "📋 ID DU GROUPE",
    champs: [
      { emoji: "📝", label: "À coller dans .env", valeur: `CLASS_GROUP_ID=${groupId}`, code: true },
    ],
    footer: "Redémarre le bot après modification.",
  });
}

function groupeIdPrivateNeedGroup() {
  return genererListe({
    titre: "📋 OBTENIR L'ID DU GROUPE",
    lignes: [
      "Ouvre le *groupe de classe*",
      "Envoie `!groupeid` *dans ce groupe*",
      "Copie `CLASS_GROUP_ID=…` dans `.env`",
      "Redémarre le bot",
    ],
    footer: "Le bot doit être membre du groupe.",
  });
}

function groupeIdPrivateConfigured(classGroupId) {
  return genererCarte({
    titre: "✅ GROUPE CONFIGURÉ",
    champs: [
      { emoji: "📋", label: "CLASS_GROUP_ID", valeur: maskGroupId(classGroupId), code: true },
    ],
    footer: "Modifier : !groupeid dans le groupe.",
  });
}

function aide(options = {}) {
  const {
    indexedCount = 0,
    versionLabel = "—",
    isAdmin = false,
    inGroup = false,
    mediaEnabled = null,
  } = options;

  const parts = [
    "*🤖 BROOK — AIDE*",
    "",
    `📊 *Données :* ${indexedCount} clé${indexedCount !== 1 ? "s" : ""} · v${versionLabel}`,
    "",
    "*Commandes :*",
    "- `!info [clé]` — Consulter",
    "- `!index` — Liste des clés",
    "- `!mes-infos` — Tes clés",
    "- `!garder [clé] [texte]` — Enregistrer",
    "- `!supprimer [clé]` — Supprimer",
    "- `!ask [question]` — CORTEX",
    "- `!cours` — Documents mémorisés",
    "- `!vibe` — Baromètre promo",
    "- `!humeur [mode]` — Humeur de BROOK",
    "- `!quiz [tag]` — Quiz 60 s",
    "- `!anonyme [question]` — _(DM uniquement)_",
    "- `!oublier` — Reset mémoire cerveau",
  ];

  if (isAdmin) {
    parts.push("", "*Admin :*", "- `!admin` · `!setup` · `!groupeid`");
  }
  if (mediaEnabled === false) {
    parts.push("", "_Pièces jointes off — migration Supabase requise._");
  }
  if (inGroup && !isAdmin) {
    parts.push("", "_Mentionne « brook » en groupe ou écris en DM._");
  }

  return parts.join("\n");
}

function setupReport(classGroupId, cronTimezone, {
  isAdmin = false,
  mediaEnabled = null,
  versionLabel = null,
  adminCount = 0,
} = {}) {
  const champs = [
    { emoji: "✅", label: "Supabase", valeur: "connecté" },
    { emoji: "⌛", label: "Fuseau", valeur: cronTimezone, code: true },
  ];
  if (versionLabel) champs.push({ emoji: "📦", label: "Version", valeur: versionLabel });
  if (mediaEnabled === true) champs.push({ emoji: "📎", label: "Médias", valeur: "activés" });
  if (mediaEnabled === false) champs.push({ emoji: "📎", label: "Médias", valeur: "migration requise" });
  if (classGroupId) {
    champs.push({
      emoji: "✅",
      label: "Groupe",
      valeur: isAdmin ? classGroupId : maskGroupId(classGroupId),
      code: true,
    });
  } else {
    champs.push({ emoji: "⚠️", label: "Groupe", valeur: "CLASS_GROUP_ID manquant" });
  }
  if (isAdmin) champs.push({ emoji: "🔐", label: "Admins", valeur: String(adminCount) });

  let footer = classGroupId
    ? "Menu complet : !admin"
    : "Active : !groupeid dans le groupe → copie dans .env → redémarre";

  return genererCarte({ titre: "⚙️ CONFIGURATION", champs, footer });
}

// ---------------------------------------------------------------------------
// !index / !liste
// ---------------------------------------------------------------------------

function listeIndex(rows, resolveAuthorDisplay, pagination = {}) {
  const { page = 1, totalPages = 1, totalCount = rows.length } = pagination;
  const titre =
    totalPages > 1
      ? `📚 INDEX — page ${page}/${totalPages}`
      : `📚 INDEX — ${totalCount} clé${totalCount !== 1 ? "s" : ""}`;

  const lignes = rows.map((row) => {
    const author = resolveAuthorDisplay(row.created_by);
    return `\`${row.cle}\` — ${author}`;
  });

  let footer = "Consulter : `!info [clé]`";
  if (page < totalPages) footer += ` · Page suivante : \`!index ${page + 1}\``;

  return genererListe({ titre, lignes, footer });
}

function listeEmpty() {
  return genererCarte({
    titre: "📭 INDEX VIDE",
    champs: [{ emoji: "📚", label: "Ajouter", valeur: "!garder [clé] [texte]", code: true }],
  });
}

function listeSupabaseError() {
  return erreurCarte("Index inaccessible. Réessaie plus tard.");
}

// ---------------------------------------------------------------------------
// !anonyme
// ---------------------------------------------------------------------------

function anonymeSyntaxError() {
  return erreurCarte("Usage (DM) : !anonyme [ta question]");
}

function anonymeNotPrivate() {
  return erreurCarte("!anonyme fonctionne uniquement en message privé avec le bot.");
}

function anonymeNotConfigured() {
  return genererListe({
    titre: "⚠️ !ANONYME NON ACTIVÉ",
    lignes: [
      "Groupe → `!groupeid`",
      "Copie `CLASS_GROUP_ID=…` dans `.env`",
      "Redémarre le bot",
      "Puis `!anonyme [question]` en DM",
    ],
  });
}

function anonymeBadWords() {
  return erreurCarte("Contenu refusé. Reformule de manière respectueuse.");
}

function anonymeNotMember() {
  return erreurCarte("Tu n'es pas membre du groupe classe. Question non transmise.");
}

function anonymeForwarded(question) {
  return genererCarte({
    titre: "👤 QUESTION ANONYME",
    champs: [{ emoji: "💬", label: "Un étudiant demande", valeur: `« ${question} »` }],
  });
}

function anonymeSuccess() {
  return "✅ Ta question a été transmise anonymement.";
}

function anonymeSendError() {
  return erreurCarte("Envoi impossible. Réessaie plus tard.");
}

// ---------------------------------------------------------------------------
// !admin
// ---------------------------------------------------------------------------

function adminAccessDenied() {
  return erreurCarte("!admin réservé aux délégués et admins.");
}

function adminMenu(options = {}) {
  const {
    indexedCount = 0,
    versionLabel = "—",
    mediaEnabled = null,
    classGroupId = "",
    cronTimezone = "",
    adminCount = 0,
  } = options;

  const mediaStatus =
    mediaEnabled === true ? "activés" : mediaEnabled === false ? "migration requise" : "—";

  const champs = [
    { emoji: "📦", label: "Version", valeur: versionLabel },
    { emoji: "📊", label: "Index", valeur: `${indexedCount} clé${indexedCount !== 1 ? "s" : ""}` },
    { emoji: "📎", label: "Médias", valeur: mediaStatus },
    { emoji: "📋", label: "Groupe", valeur: classGroupId ? maskGroupId(classGroupId) : "manquant", code: !!classGroupId },
    { emoji: "⌛", label: "Cron", valeur: cronTimezone },
    { emoji: "🔐", label: "Admins", valeur: String(adminCount) },
  ];

  const footer = [
    "*Commandes admin :*",
    "`!garder` · `!supprimer` · `!index` · `!setup` · `!groupeid`",
    "",
    "*Groupe :*",
    "`!info` · `!quiz` · `!ask` · `!vibe` · `!aide`",
  ].join("\n");

  return genererCarte({ titre: "🔐 MENU ADMIN", champs, footer, footerItalique: false });
}

// ---------------------------------------------------------------------------
// Catch-up / sync
// ---------------------------------------------------------------------------

function geminiSyncSummary(summaryBody) {
  const corps = nettoyerReponseIA(summaryBody);
  return [
    "*🔄 SYNCHRONISATION IA*",
    "",
    "_Résumé des messages pendant l'absence :_",
    "",
    corps,
  ].join("\n");
}

function catchUpReport(items, { truncateText, maxItems = 8 } = {}) {
  const truncate =
    truncateText ||
    ((text, max = 120) => {
      const oneLine = text.replace(/\s+/g, " ").trim();
      if (oneLine.length <= max) return oneLine;
      return `${oneLine.slice(0, max - 1)}…`;
    });

  const selected = items.slice(0, maxItems);
  const blocks = selected.map((item, index) => {
    const excerpt = truncate(item.body);
    const key = item.analysis?.suggestedKey || "info";
    const summary = truncate(item.body, 80);
    const lines = [
      `*${index + 1}.* 👤 ${item.authorName}`,
      `"${excerpt}"`,
      `💡 \`!garder ${key} ${summary}\``,
    ];
    if (item.analysis?.isAdmin) lines.push("⚠️ Admin sans `!garder`");
    return lines.join("\n");
  });

  const parts = [
    "*🔄 SYNC RÉSEAU*",
    "",
    `📊 ${items.length} message${items.length !== 1 ? "s" : ""} analysé${items.length !== 1 ? "s" : ""}`,
    "",
    "_Rapport privé admin — non publié dans le groupe._",
  ];

  if (blocks.length > 0) {
    parts.push("", blocks.join("\n\n"));
  }

  parts.push("", "_Enregistrer : `!garder [clé] [texte]`_");
  return parts.join("\n");
}

function catchUpEmpty() {
  return genererCarte({
    titre: "🔄 SYNC RÉSEAU",
    champs: [{ emoji: "✅", label: "Résultat", valeur: "aucune info critique détectée" }],
    footer: "Filtres : min. 5 mots, score ≥ 5.",
  });
}

function catchUpError() {
  return erreurCarte("Analyse échouée. Vérifie le groupe ou utilise !garder.");
}

// ---------------------------------------------------------------------------
// Synthèse hebdo / rappels
// ---------------------------------------------------------------------------

function weeklySummary(rows) {
  if (!rows || rows.length === 0) {
    return genererCarte({
      titre: "📅 SYNTHÈSE HEBDO",
      champs: [{ emoji: "📭", label: "Ressources", valeur: "aucune indexée" }],
      footer: "Bonne semaine à tous !",
    });
  }

  const withDay = [];
  const withoutDay = [];
  for (const row of rows) {
    const dayHint = extractDayHint(row.contenu);
    if (dayHint) withDay.push({ ...row, dayHint });
    else withoutDay.push(row);
  }

  const parts = ["*📅 SYNTHÈSE HEBDO*", ""];

  if (withDay.length > 0) {
    parts.push("*⏳ Échéances*");
    for (const row of withDay) {
      parts.push(`- ${row.dayHint} · \`${row.cle}\` — ${previewContent(row.contenu)}`);
    }
    parts.push("");
  }

  if (withoutDay.length > 0) {
    parts.push("*📚 Ressources*");
    for (const row of withoutDay) {
      const tag = row.media_mime ? " 📎" : "";
      parts.push(`- \`${row.cle}\`${tag} — ${previewContent(row.contenu)}`);
    }
    parts.push("");
  }

  parts.push("_Bonne semaine à tous !_");
  return parts.join("\n");
}

function deadlineReminder(items) {
  const parts = [
    "*⏰ RAPPEL BROOK*",
    "",
    `📌 *${items.length} échéance${items.length !== 1 ? "s" : ""}*`,
    "",
  ];

  for (const item of items) {
    const plural = item.daysLeft > 1 ? "s" : "";
    parts.push(
      `⏳ *J-${item.daysLeft}* — \`${item.cle}\``,
      `📅 ${item.dateLabel} · dans ${item.daysLeft} jour${plural}`,
      `📖 \`!info ${item.cle}\``,
      ""
    );
  }

  parts.push("_Prépare-toi. Tu peux le faire. 💪_");
  return parts.join("\n");
}

// ---------------------------------------------------------------------------
// Mode Quiz
// ---------------------------------------------------------------------------

function quizQuestion(tag, question) {
  return genererCarte({
    titre: "🧠 QUIZ",
    champs: [
      { emoji: "🏷️", label: "Tag", valeur: tag, code: true },
      { emoji: "❓", label: "Question", valeur: question },
    ],
    footer: "Cite ce message pour répondre — 60 secondes.",
  });
}

function quizAlreadyRunning() {
  return erreurCarte("Un quiz est déjà en cours. Attends la fin (60 s).");
}

function quizNotFound(tag, suggestions = []) {
  const champs = [{ emoji: "🔍", label: "Recherché", valeur: tag, code: true }];
  if (suggestions.length > 0) {
    champs.push({
      emoji: "💡",
      label: "Disponibles",
      valeur: suggestions.map((t) => `!quiz ${t}`).join(", "),
    });
  } else {
    champs.push({
      emoji: "📚",
      label: "Créer",
      valeur: "!garder quiz_[tag] Q ? ;; R",
      code: true,
    });
  }
  return genererCarte({ titre: "🔍 QUIZ INTROUVABLE", champs });
}

function quizList(tags) {
  if (!tags || tags.length === 0) {
    return genererCarte({
      titre: "📭 AUCUN QUIZ",
      champs: [
        {
          emoji: "📚",
          label: "Créer",
          valeur: "!garder quiz_bdd_1 Q ? ;; R",
          code: true,
        },
      ],
    });
  }
  return genererListe({
    titre: `🧠 QUIZ DISPONIBLES (${tags.length})`,
    lignes: tags.map((tag) => `\`!quiz ${tag}\``),
    footer: "Cite la question du bot pour répondre — 60 s.",
  });
}

function quizSyntax() {
  return erreurCarte("Usage : !quiz [tag] — ou !quiz seul pour la liste.");
}

function quizInvalidContent(cle) {
  return erreurCarte(`Quiz mal formé (${cle}). Format : question ;; réponse`);
}

function quizSupabaseError() {
  return erreurCarte("Quiz inaccessible. Réessaie plus tard.");
}

function quizWin(winnerName, answer) {
  return genererCarte({
    titre: "🏆 VICTOIRE",
    champs: [
      { emoji: "👤", label: "Gagnant", valeur: winnerName },
      { emoji: "✅", label: "Réponse", valeur: answer },
    ],
    footer: "Relancer : !quiz [tag]",
  });
}

function quizTimeout(answer) {
  return genererCarte({
    titre: "⌛ TEMPS ÉCOULÉ",
    champs: [{ emoji: "✅", label: "Réponse", valeur: answer }],
    footer: "Relancer : !quiz [tag]",
  });
}

function quizWrongAnswer() {
  return "❌ Incorrect — il reste du temps.";
}

module.exports = {
  genererCarte,
  genererListe,
  formaterPourWhatsApp,
  nettoyerReponseIA,
  garderCarte,
  mesInfosCarte,
  supprimerCarte,
  erreurCarte,
  accesProtege,
  formatRelativeTimeFrench,
  garderSuccess,
  garderSuccessWithMedia,
  garderSyntaxError,
  garderAccessDenied,
  garderEmptyContent,
  garderMediaTooLarge,
  garderMediaDownloadError,
  garderSupabaseError,
  garderMediaSchemaMissing,
  garderOcrProcessing,
  garderOcrSuccess,
  garderOcrFailed,
  garderOcrEmpty,
  geminiSyncSummary,
  oublierSuccess,
  oublierAccessDenied,
  oublierSyntaxError,
  oublierNotFound,
  oublierSupabaseError,
  infoFound,
  infoMediaCaption,
  infoQuizMasked,
  infoNotFound,
  infoSyntaxError,
  infoSupabaseError,
  suggestInfoContextual,
  cooldown,
  maskGroupId,
  groupeIdInGroup,
  groupeIdPrivateNeedGroup,
  groupeIdPrivateConfigured,
  aide,
  setupReport,
  listeIndex,
  listeEmpty,
  listeSupabaseError,
  anonymeSyntaxError,
  anonymeNotPrivate,
  anonymeNotConfigured,
  anonymeBadWords,
  anonymeNotMember,
  anonymeForwarded,
  anonymeSuccess,
  anonymeSendError,
  adminAccessDenied,
  adminMenu,
  infoFuzzyMultiple,
  infoFuzzyNone,
  catchUpReport,
  catchUpEmpty,
  catchUpError,
  weeklySummary,
  deadlineReminder,
  quizQuestion,
  quizAlreadyRunning,
  quizNotFound,
  quizList,
  quizSyntax,
  quizInvalidContent,
  quizSupabaseError,
  quizWin,
  quizTimeout,
  quizWrongAnswer,
  cortexLectureEnCours,
  cortexAucunFichier,
  cortexFormatNonSupporte,
  cortexTexteIllisible,
  cortexIngestionOk,
  cortexErreurIngestion,
  cortexAucunCours,
  cortexReponse,
  cortexErreurAsk,
  cortexListeCours,
  cortexListeVide,
  cortexErreurListe,
  cortexAskSyntax,
  phantomVibe,
  phantomRapportHebdo,
  phantomAlerte,
  brainResetOk,
  humeurActuelle,
  humeurChangee,
  humeurInconnue,
};
