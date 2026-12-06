/**
 * Incrémente la version semver + numéro de build.
 * Usage: node scripts/bump-version.js [patch|minor|major] "Description du changement"
 *
 * À exécuter manuellement après chaque évolution fonctionnelle — PAS au redémarrage du bot.
 */
const fs = require("fs");
const path = require("path");

const VERSION_FILE = path.join(__dirname, "..", "version.json");

const bumpType = (process.argv[2] || "patch").toLowerCase();
const description = process.argv.slice(3).join(" ").trim();

if (!["patch", "minor", "major"].includes(bumpType)) {
  console.error(
    'Usage: node scripts/bump-version.js [patch|minor|major] "Description du changement"'
  );
  process.exit(1);
}

if (!description) {
  console.error("Erreur : fournissez une description du changement entre guillemets.");
  process.exit(1);
}

let data;
try {
  data = JSON.parse(fs.readFileSync(VERSION_FILE, "utf8"));
} catch (err) {
  console.error("Impossible de lire version.json :", err.message);
  process.exit(1);
}

const parts = String(data.version || "1.0.0")
  .split(".")
  .map((n) => parseInt(n, 10) || 0);
let [major, minor, patch] = parts;

if (bumpType === "major") {
  major += 1;
  minor = 0;
  patch = 0;
} else if (bumpType === "minor") {
  minor += 1;
  patch = 0;
} else {
  patch += 1;
}

data.version = `${major}.${minor}.${patch}`;
data.build = (data.build || 0) + 1;
if (!Array.isArray(data.changelog)) {
  data.changelog = [];
}
data.changelog.push({
  date: new Date().toISOString(),
  version: data.version,
  build: data.build,
  description,
});

fs.writeFileSync(VERSION_FILE, `${JSON.stringify(data, null, 2)}\n`, "utf8");
console.log(`✅ Version : ${data.version} (build ${data.build})`);
console.log(`   ${description}`);
