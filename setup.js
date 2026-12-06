/**
 * Affichage terminal + fichier setup-a-completer.txt pour la configuration du bot.
 */

const fs = require("fs");
const path = require("path");

const SETUP_FILE = path.join(__dirname, "setup-a-completer.txt");
const BOX_WIDTH = 38;

function boxLine(text = "") {
  const padded = text.length > BOX_WIDTH - 2 ? text.slice(0, BOX_WIDTH - 5) + "…" : text;
  return `║ ${padded.padEnd(BOX_WIDTH - 2)} ║`;
}

/**
 * État de la configuration (OK / manquant).
 */
function getSetupStatus(config) {
  const ok = [];
  const missing = [];
  const instructions = [];

  ok.push("SUPABASE_URL — configuré");
  ok.push("SUPABASE_SERVICE_ROLE_KEY — configuré");
  ok.push(`CRON_TIMEZONE — ${config.CRON_TIMEZONE}`);
  ok.push(`Admins !garder — ${config.ADMIN_PHONES.length} numéro(s)`);

  if (config.CLASS_GROUP_ID) {
    ok.push(`CLASS_GROUP_ID — ${config.CLASS_GROUP_ID}`);
  } else {
    missing.push(
      "CLASS_GROUP_ID — MANQUANT — !groupeid dans le groupe WhatsApp"
    );
    instructions.push(
      "Sans terminal : !groupeid dans le groupe",
      "Copiez CLASS_GROUP_ID=… dans .env",
      "Puis redémarrez : Ctrl+C puis npm.cmd start",
      "(Option : terminal / setup-a-completer.txt)"
    );
  }

  return { ok, missing, instructions };
}

function formatSetupFileContent(config, { detectedGroupId = null, title = null } = {}) {
  const timestamp = new Date().toLocaleString("fr-FR", {
    timeZone: config.CRON_TIMEZONE,
  });
  const { ok, missing, instructions } = getSetupStatus(config);

  const lines = [];
  lines.push(`=== Setup à compléter — ${timestamp} ===`);
  if (title) lines.push(title);
  lines.push("");

  lines.push("✅ Configuré :");
  for (const item of ok) lines.push(`   ${item}`);

  if (missing.length) {
    lines.push("");
    lines.push("⚠️  À compléter :");
    for (const item of missing) lines.push(`   ${item}`);
    lines.push("");
    for (const instr of instructions) lines.push(`   → ${instr}`);
  }

  if (detectedGroupId) {
    lines.push("");
    lines.push("📋 ID du groupe détecté — copiez dans .env :");
    lines.push(`   CLASS_GROUP_ID=${detectedGroupId}`);
  }

  lines.push("");
  lines.push("Clés .env à vérifier :");
  lines.push("   SUPABASE_URL");
  lines.push("   SUPABASE_SERVICE_ROLE_KEY");
  lines.push("   CLASS_GROUP_ID");
  lines.push("   CRON_TIMEZONE");
  lines.push("");
  lines.push("Lancement Windows (PowerShell) : npm.cmd start");
  lines.push("Terminal Cursor : Ctrl+ù");
  lines.push("");
  lines.push("Sans CLASS_GROUP_ID : !anonyme et synthèse hebdo désactivés.");

  return lines.join("\n");
}

function writeSetupFile(config, options = {}) {
  try {
    fs.writeFileSync(
      SETUP_FILE,
      formatSetupFileContent(config, options),
      "utf8"
    );
  } catch (err) {
    console.warn("[setup] Impossible d'écrire setup-a-completer.txt :", err.message);
  }
}

function printSetupBanner(config, { title = "CONFIGURATION DU BOT" } = {}) {
  const { ok, missing, instructions } = getSetupStatus(config);

  console.log("");
  console.log("╔" + "═".repeat(BOX_WIDTH) + "╗");
  console.log(boxLine(`📋 ${title}`));
  console.log("╠" + "═".repeat(BOX_WIDTH) + "╣");

  for (const item of ok) {
    console.log(boxLine(`✅ ${item}`));
  }

  for (const item of missing) {
    console.log(boxLine(`⚠️  ${item}`));
  }

  if (instructions.length) {
    console.log("╠" + "─".repeat(BOX_WIDTH) + "╣");
    for (const instr of instructions) {
      console.log(boxLine(instr));
    }
  }

  console.log("╠" + "─".repeat(BOX_WIDTH) + "╣");
  console.log(boxLine("Fichier .env — clés :"));
  console.log(boxLine("SUPABASE_URL, SUPABASE_SERVICE_"));
  console.log(boxLine("ROLE_KEY, CLASS_GROUP_ID,"));
  console.log(boxLine("CRON_TIMEZONE"));
  console.log("╠" + "─".repeat(BOX_WIDTH) + "╣");
  console.log(boxLine("Windows : npm.cmd start"));
  console.log(boxLine("Sans terminal : !groupeid"));
  console.log(boxLine("dans le groupe WhatsApp"));
  console.log(boxLine("Aide : setup-a-completer.txt"));
  console.log("╚" + "═".repeat(BOX_WIDTH) + "╝");
  console.log("");

  writeSetupFile(config, { title });
}

function logDetectedGroupId(config, groupId) {
  console.log("");
  console.log("══════════════════════════════════════");
  console.log("📋 CONFIGURATION — ID DU GROUPE DÉTECTÉ");
  console.log("   Copiez dans .env :");
  console.log(`   CLASS_GROUP_ID=${groupId}`);
  console.log("══════════════════════════════════════");
  console.log("");

  writeSetupFile(config, {
    detectedGroupId: groupId,
    title: "ID du groupe détecté lors d'un message",
  });
}

module.exports = {
  SETUP_FILE,
  getSetupStatus,
  printSetupBanner,
  logDetectedGroupId,
  writeSetupFile,
};
