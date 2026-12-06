# BROOK v3.0 — Assistant académique WhatsApp

Bot modulaire Node.js pour la promotion de l'IAI (Libreville). Stocke et partage
des infos de classe via Supabase, avec un **cerveau conversationnel Llama (Groq)**,
une **mémoire de cours interrogeable (CORTEX)** et un **baromètre émotionnel
collectif (PHANTOM)**.

> ⚠️ **Migration requise** : exécuter `migration_v3.sql` dans Supabase pour activer
> le scoping public/privé, les rappels anti-doublon, CORTEX et PHANTOM.

## Commandes

| Commande | Accès | Description |
|----------|-------|-------------|
| `!garder [clé] [texte]` | Admins (publique) / Tous (privée) | Enregistre une info. Admin → publique ; membre → privée (texte ou PDF/image) |
| `!info [clé]` | Tout le monde | Affiche une info publique **ou** une info privée t'appartenant |
| `!mes-infos` | Tout le monde | Liste tes clés (publiques + privées) |
| `!supprimer [clé]` | Propriétaire ou admin | Supprime une ressource (+ fichier joint) |
| `!oublier` | Tout le monde | **v3 : réinitialise la mémoire conversationnelle du cerveau BROOK** |
| `!index` / `!liste` / `!cles` | Tout le monde | Index des clés actives avec auteur |
| `!ask [question]` | Tout le monde | Interroge la mémoire de cours CORTEX (réponse IA sourcée) |
| `!cours` | Tout le monde | Liste les documents ingérés par CORTEX |
| `!vibe` | Tout le monde | Aperçu instantané du baromètre PHANTOM |
| `!anonyme [question]` | Tout le monde (DM) | Transmet une question anonyme au groupe |
| `!quiz [tag]` | Tout le monde | Quiz 60 s (réponse en citant la question) — `!quiz` seul liste les quiz |
| `!setup` | Admins / Tous (DM) | État de la configuration |
| `!admin` | Admins | Menu administrateur |
| `!groupeid` | Dans le groupe | Affiche l'ID du groupe pour `.env` |
| `!aide` | Tout le monde | Menu dynamique |

### 🧠 Cerveau BROOK (conversationnel)
Llama 3.x, au choix via **Ollama en local** (gratuit, sans clé) ou **Groq cloud**.
Répond en **DM** (toujours, si `BRAIN_DM_ALWAYS=true`) ou en **groupe** lorsqu'on le
mentionne (`BRAIN_GROUP_TRIGGER`, défaut `brook`). Personnalité inspirée de J.A.R.V.I.S.
`!oublier` efface l'historique.

- **Local (Ollama)** : `LLM_PROVIDER=ollama`, prérequis `ollama serve` + `ollama pull llama3.2`. Aucune clé, aucune limite, fonctionne hors-ligne. ⚠️ Première réponse plus lente (chargement du modèle en RAM) puis rapide tant que `OLLAMA_KEEP_ALIVE` maintient le modèle chargé.
- **Cloud (Groq)** : `LLM_PROVIDER=groq` + `GROQ_API_KEY`. Plus rapide, mais soumis aux quotas.
- Par défaut : Groq si `GROQ_API_KEY` est présente, sinon Ollama.

### 📚 CORTEX (mémoire de cours)
Envoie un **document** avec une légende contenant `#cours`, `#tp`, `#poly`,
`#exam` ou `#td` → BROOK lit le fichier, l'analyse et le mémorise.
Tu peux aussi **répondre à un fichier** déjà envoyé avec seulement `#cours`.

**Formats acceptés :**
- Images (JPG, PNG, WebP…) — OCR Tesseract
- PDF (texte natif ; les scans sans couche texte → envoyer en photo)
- Word `.docx`
- Excel `.xlsx` / `.xls`
- PowerPoint `.pptx`
- Texte `.txt`, `.csv`, `.md`

- `!ask [question]` → interroge la base de cours (réponse sourcée)
- `!cours` → liste les documents en mémoire

`!garder [clé]` + pièce jointe (PDF, Office, texte) indexe aussi le **texte extrait** automatiquement.

### 📊 PHANTOM (baromètre émotionnel)
Écoute passive **anonyme** du groupe (aucun message stocké). Rapport hebdomadaire
chaque **lundi 8h**, alerte DM admin si le score dépasse `PHANTOM_STRESS_THRESHOLD`.
Aperçu instantané via `!vibe`.

### Autres
- **Reconnexion automatique** : relance après une déconnexion WhatsApp (30 s).
- **Scoping public/privé** : infos admin = publiques ; infos membres = privées.
- **Rappels J-3 / J-1** : chaque jour 19h, anti-doublon (table `rappels_envoyes`).
- **Rendu natif WhatsApp** : `genererCarte()` (zéro ASCII art) pour les réponses v3.
- **Mode silencieux**, **auth persistante (LocalAuth)**, **anti-spam (5 s)**,
  **anti-ban (1–2,5 s)**, **OCR Tesseract**, **synthèse hebdo dimanche 19h**.
- **Résumé de reprise réseau** : après une coupure ≥ 15 min, propulsé par Llama (Groq).

> **Sécurité** : les noms affichables des admins vivent dans `admins-names.json`
> (gitignoré), jamais dans le code. Gemini (`@google/generative-ai`) est supprimé.

## Structure du projet

```
├── .env                  # Clés Supabase + CLASS_GROUP_ID (non versionné)
├── .env.example          # Modèle des variables
├── .gitignore
├── config.js             # Config Supabase, admins, cron, noms affichés
├── setup.js              # Bannière terminal + fichier setup-a-completer.txt
├── index.js              # Bot WhatsApp (commandes + écoute + cron)
├── catchup.js            # Reprise après coupure réseau (messages manqués)
├── reminders.js          # Rappels d'échéances J-3 / J-1 legacy (fallback sans migration_v3)
├── quiz.js               # Mode Quiz (parsing question ;; réponse, normalisation)
├── messages.js           # Templates de réponses + genererCarte() (rendu natif WA)
├── gemini-sync.js        # Résumé de reprise réseau (désormais propulsé par Groq)
├── modules/
│   ├── brain.js          # Cerveau conversationnel Llama (Groq) + historique
│   ├── cortex.js         # Mémoire de cours (OCR + IA) : ingestion, !ask, !cours
│   ├── phantom.js        # Baromètre émotionnel collectif (métriques anonymes)
│   ├── db.js             # Requêtes Supabase v3 centralisées (scoping, rappels, CORTEX, PHANTOM)
│   └── storage.js        # Upload/download Supabase Storage (bucket brook-medias)
├── utils/
│   ├── auth.js           # isAdmin() / isOwner() centralisés
│   ├── dateParser.js     # Extraction des dates DD/MM (rappels)
│   ├── documentParser.js # Extraction texte multi-format (PDF, Office, images…)
│   └── sleep.js          # Helper délai anti-ban
├── admins-names.json     # Noms affichables des admins (gitignoré)
├── migration_v3.sql      # Migration BROOK v3 (scoping, CORTEX, PHANTOM, rappels)
├── version.json          # Version semver + build (mis à jour via bump-version)
├── schema.sql            # Table Supabase (création complète)
├── schema_migration_media.sql  # Migration colonnes média base64 (bases existantes)
├── schema_migration_storage.sql # Migration médias vers Supabase Storage (media_path)
├── schema_bot_stats.sql    # Table bot_stats + RPC + RLS dashboard
├── stats.js                # Tracking statistiques → Supabase (fire-and-forget)
├── dashboard/              # SPA analytics (HTML + Tailwind CDN)
│   ├── index.html
│   ├── config.example.js   # Modèle clés anon Supabase
│   └── config.js           # Clés réelles (non versionné)
├── scripts/
│   ├── bump-version.js   # Incrémente version.json après une évolution
│   ├── test-supabase.js  # Test connexion Supabase
│   ├── test-media-flow.js # Test colonnes média base64 + écriture/lecture
│   └── test-storage-flow.js # Test bucket class-media + colonne media_path
├── package.json
└── README.md
```

## Dashboard analytics

Le dossier `dashboard/` affiche en temps réel les statistiques du bot (commandes, messages, médias, groupes, clés indexées).

### Installation

1. Exécute `schema_bot_stats.sql` dans le SQL Editor Supabase (table `bot_stats`, RPC, RLS lecture anon).
2. Copie `dashboard/config.example.js` vers `dashboard/config.js` et renseigne `SUPABASE_URL` + **`SUPABASE_ANON_KEY`** (jamais la clé `service_role` côté navigateur).
3. Ouvre `dashboard/index.html` dans un navigateur (ou héberge le dossier sur un serveur statique).

### Temps réel (Supabase Realtime)

Le dashboard utilise une **double couche** :

| Couche | Rôle |
|--------|------|
| **Realtime** (prioritaire) | Push instantané sur `bot_stats` (UPDATE) et `class_infos` (INSERT/UPDATE/DELETE) |
| **Polling 5 s** (toujours actif) | Filet de sécurité si un événement Realtime est manqué |

**Sans activer Realtime**, le dashboard fonctionne quand même via le polling toutes les 5 secondes — l'indicateur reste orange « Synchronisation… » au lieu de vert « En direct ».

Pour activer Realtime :

1. Supabase Dashboard → **Database** → **Publications** → cocher `bot_stats` et `class_infos` dans `supabase_realtime`, **ou**
2. Exécuter la fin de `schema_bot_stats.sql` (bloc `alter publication supabase_realtime add table …`).

Le bot met à jour `updated_at` à chaque incrément RPC — ce qui déclenche les événements Realtime sur `bot_stats`.

## Déploiement 24/7 sur VPS

Pour faire tourner le bot **en permanence sur un serveur Linux** pendant que vous développez sur Windows (Cursor), suivez le guide pas à pas :

**[DEPLOIEMENT-VPS.md](./DEPLOIEMENT-VPS.md)** — choix du VPS, SSH, Chrome/Puppeteer, `.env`, session WhatsApp, PM2, mises à jour et dépannage.

## Prérequis

- [Node.js](https://nodejs.org/) 18+
- Un projet [Supabase](https://supabase.com)
- WhatsApp sur téléphone pour lier la session

## Installation

```bash
cd "d:\Projet App\Bot_WhatsApp"
npm install
```

## Configuration Supabase

1. Ouvre le [SQL Editor](https://supabase.com/dashboard) de ton projet Supabase.
2. **Nouvelle installation** : exécute `schema.sql`.
3. **Base existante** (table déjà créée sans PDF/images) : exécute **obligatoirement** `schema_migration_media.sql` :

```sql
alter table public.class_infos
  add column if not exists media_mime text,
  add column if not exists media_base64 text;
```

4. **Médias via Supabase Storage (recommandé)** : exécute `schema_migration_storage.sql` :

```sql
alter table public.class_infos
  add column if not exists media_path text;
```

Les nouveaux fichiers `!garder` partent alors dans le bucket privé `class-media` (créé automatiquement par le bot au démarrage) — plus de base64 en base. Les anciens enregistrements base64 restent lisibles via `!info`. Sans cette migration, le bot retombe sur l'ancien stockage base64 (avertissement dans les logs).

5. **BROOK v3 (obligatoire pour les nouveautés)** : exécute `migration_v3.sql`. Ajoute le scoping (`is_public`, `created_by`, `storage_url`, `storage_path`), la table anti-doublon `rappels_envoyes`, la mémoire `cours_cortex` et l'historique `phantom_log`. La migration repasse aussi toutes les infos existantes en **publiques** (rétro-compatibilité du scoping).

6. **Dashboard analytics** : exécute `schema_bot_stats.sql` dans le SQL Editor (table `bot_stats`, fonctions RPC, policies RLS lecture publique). Voir la section [Dashboard Analytics](#dashboard-analytics) ci-dessous.

6. Vérifie la connexion : `node scripts/test-supabase.js` (code 0 = OK, code 2 = migration manquante).
7. *(Optionnel, si pièces jointes)* : `node scripts/test-storage-flow.js` (code 0 = flux Storage OK, code 2 = `media_path` manquant) ou `node scripts/test-media-flow.js` pour l'ancien flux base64.
8. Vérifie que `.env` contient :

```env
SUPABASE_URL=https://xxxxxxxxxxxx.supabase.co
# Ancien nom SUPABASE_SERVICE_ROLE_KEY toujours accepté
SUPABASE_KEY=sb_secret_...
CLASS_GROUP_ID=120363xxxxxxxx@g.us
# Ancien nom CRON_TIMEZONE toujours accepté
TIMEZONE=Africa/Libreville
# Cerveau BROOK — Llama local (Ollama) OU Groq cloud
# Local (gratuit, sans clé) : nécessite Ollama + `ollama pull llama3.2`
LLM_PROVIDER=ollama
OLLAMA_URL=http://127.0.0.1:11434
OLLAMA_MODEL=llama3.2
# Cloud (alternative) : LLM_PROVIDER=groq + clé https://console.groq.com/keys
# GROQ_API_KEY=gsk_...
# Admins (ancien nom ADMIN_PHONES accepté) + relais (ancien DELEGATE_PHONE)
ADMINS=24105840952,24176467112
RELAY_ADMIN_NUMBER=24105840952
BRAIN_GROUP_TRIGGER=brook
BRAIN_DM_ALWAYS=true
PHANTOM_STRESS_THRESHOLD=65
```

> Ne commite jamais `.env`. Voir `.env.example` pour le modèle complet.
> **Migration depuis v1/v2** : les anciens noms de variables (`SUPABASE_SERVICE_ROLE_KEY`, `ADMIN_PHONES`, `DELEGATE_PHONE`, `CRON_TIMEZONE`) restent acceptés — aucun changement de `.env` n'est nécessaire pour redémarrer, mais `GROQ_API_KEY` est requise pour activer le cerveau / CORTEX.

> **OCR — `fra.traineddata`** : le fichier de langue Tesseract est désormais gitignoré (volumineux). Conserve-le à la racine du projet (ou laisse Tesseract.js le télécharger automatiquement au premier OCR). En cas de dépôt vierge, télécharge `fra.traineddata` depuis [tessdata](https://github.com/tesseract-ocr/tessdata).

### OCR — photo de tableau

```
!garder planning
```
*(avec une image jointe ou en réponse à une photo)*

Le bot extrait le texte (français) et le stocke sous la clé `planning`.

### Résumé IA — après coupure réseau

Si `GROQ_API_KEY` est définie, BROOK publie dans le groupe un résumé (Llama/Groq) des ~50 derniers messages manqués lors d'une reconnexion — **uniquement si la coupure a duré au moins 15 minutes**. Un crash/restart rapide est logué `[sync] Coupure de Xs (< 15 min)` et ne publie rien. Le rapport catch-up privé admin reste envoyé quelle que soit la durée.

### Mode Quiz

Aucune migration SQL n'est nécessaire : les quiz vivent dans la table `class_infos` existante, avec une clé préfixée `quiz_`. Le champ `contenu` suit la convention `question ;; réponse` (séparateur ` ;; ` — c'est la **dernière** occurrence de `;;` qui sépare, la question peut donc contenir des `;`).

**Créer un quiz (admins, via WhatsApp) :**

```
!garder quiz_bdd_1 Quelle commande SQL supprime une table ? ;; DROP TABLE
```

**Jouer (tout le monde) :**

```
!quiz            → liste les quiz disponibles
!quiz bdd_1      → publie la question, 60 secondes pour répondre
```

- On répond **en citant** le message de question du bot ; la comparaison ignore casse, accents et ponctuation finale.
- Une seule partie à la fois par discussion ; bonne réponse → `🏆 [QUIZ — VICTOIRE]` avec le nom du gagnant ; temps écoulé → `⏱️ [QUIZ — TEMPS ÉCOULÉ]` avec la réponse.
- `!info quiz_bdd_1` n'affiche **que la question** (réponse masquée).

### Rappels d'échéances (J-3 / J-1)

Chaque jour à **19h00** (`CRON_TIMEZONE`), le bot parcourt les ressources `class_infos` et détecte les dates au format `JJ/MM` ou `JJ/MM/AAAA` dans le contenu. Si une date tombe dans exactement 3 jours ou 1 jour, il publie une alerte groupée dans le groupe :

```
⏳ *[RAPPEL ÉCHÉANCE]* — Il reste *3 jours* avant : *examen_algo* (date 13/06)
```

Les dates `JJ/MM` passées de plus de ~7 jours sont interprétées pour l'année suivante (passage décembre → janvier). Aucune échéance → aucun message.

## Obtenir le CLASS_GROUP_ID

Le bot doit être membre du groupe de classe.

### Méthode recommandée — WhatsApp (sans terminal)

1. Lance le bot (`npm.cmd start` sur Windows) et connecte-le au compte WhatsApp (QR code une seule fois).
2. Dans le **groupe de classe**, envoie : `!groupeid` (ou `!idgroupe` / `!groupid`).
3. Le bot répond dans le groupe avec une ligne du type : `CLASS_GROUP_ID=120363xxxxx@g.us`
4. Copie cette ligne dans ton fichier `.env` à la racine du projet.
5. Redémarre le bot (`Ctrl+C` puis `npm.cmd start`).

En message privé au bot, `!groupeid` rappelle la procédure ou indique si `CLASS_GROUP_ID` est déjà configuré.

### Méthode optionnelle — terminal / fichier

1. Lance le bot et envoie un message dans le groupe.
2. L'ID apparaît dans le terminal et dans `setup-a-completer.txt` à la racine du projet.
3. Copie dans `.env` puis redémarre.

Sans `CLASS_GROUP_ID`, `!anonyme` et la synthèse hebdomadaire sont désactivés.

## Voir les informations de configuration

Le bot affiche automatiquement ce qu'il reste à configurer — **dans le terminal** et dans un fichier texte.

### Terminal Cursor

1. Ouvre le terminal intégré : **`Ctrl+ù`** (ou *Terminal → Nouveau terminal*).
2. Lance le bot : `npm.cmd start` (Windows PowerShell) ou `npm start`.
3. Au démarrage et quand le bot est prêt (`Bot prêt !`), une **bannière encadrée** liste :
   - ✅ ce qui est OK (Supabase, fuseau horaire, admins…)
   - ⚠️ ce qui manque (`CLASS_GROUP_ID`, instructions copy-paste)
4. Repère l'onglet terminal où tourne `node index.js` — c'est là que s'affichent le QR code, la bannière et l'ID du groupe.

### Fichier setup-a-completer.txt

À la racine du projet, le bot écrit (ou met à jour) **`setup-a-completer.txt`** avec le même résumé + horodatage. Ouvre-le dans Cursor si tu rates le terminal.

Quand un message arrive dans un groupe WhatsApp, l'ID détecté y est aussi enregistré avec la ligne à copier dans `.env`.

### Commandes WhatsApp !groupeid et !setup

- **`!groupeid`** (dans le groupe) : affiche l'ID à copier dans `.env` — **aucun terminal requis**.
- **`!setup`** — en groupe : réservée aux admins ; en DM : accessible à tout le monde. État Supabase / `CLASS_GROUP_ID`.

## Configuration des admins

Modifie les numéros dans `config.js` :

```js
const DELEGATE_PHONE = "24176283818";
const ADMIN_PHONES = [DELEGATE_PHONE, "24176467112"];
```

Format : indicatif pays + numéro, **sans** le `+` (ex. `24176283818` pour le Gabon).

### Noms affichés dans !index

Complète `ADMIN_DISPLAY_NAMES` dans `config.js` :

```js
const ADMIN_DISPLAY_NAMES = {
  "24176283818": "Josué",
};
```

Sans entrée, les admins apparaissent comme « Délégué », les autres comme les 4 derniers chiffres du numéro.

## Fuseau horaire (synthèse hebdo)

Par défaut : `Africa/Libreville` (Gabon). Pour la France :

```env
CRON_TIMEZONE=Europe/Paris
```

La synthèse est envoyée **chaque dimanche à 19:00** dans `CLASS_GROUP_ID`.

## Reprise après coupure réseau

En cas de déconnexion (réseau instable, redémarrage du bot), le bot enregistre l'état dans `.bot_state.json` (non versionné) et, à la reconnexion :

1. Attend quelques secondes que WhatsApp resynchronise l'historique du groupe.
2. Parcourt les messages du groupe de classe depuis le dernier message traité.
3. **Ignore** les questions (`?`) et les messages de moins de 30 caractères.
4. Détecte les infos potentielles non enregistrées via `!garder` (smart tagging : `devops_tp`, `eval_planning`, etc.).
5. Envoie le rapport **[SYNCHRONISATION RÉSEAU]** **en privé à l'admin principal** (`DELEGATE_PHONE` dans `config.js`) — **jamais dans le groupe**.

Au **premier démarrage** (fichier d'état absent), aucune reprise n'est lancée. Les messages du groupe mettent à jour `lastMessageProcessedAt` en temps réel.

Sans `CLASS_GROUP_ID`, la reprise est ignorée (avertissement dans les logs).

## Mode silencieux (Brook — v1.1.2+)

Activé par défaut (`BROOK_MODE=true` dans `.env`). Pour désactiver temporairement (debug : toutes les réponses visibles en groupe), mettre `BROOK_MODE=false`. Au démarrage, le log `[brook] Mode silencieux actif` ou `désactivé` confirme l'état.

Pour ne pas polluer le groupe avec des erreurs ou avertissements :

| Situation | Comportement en **groupe** |
|-----------|----------------------------|
| Erreur de syntaxe (`!garder` sans clé, `!info` vide, accès refusé, cooldown…) | Message envoyé **en privé** à l'auteur uniquement |
| Modération obligatoire (`!anonyme` tapé dans le groupe) | Message **éphémère** : supprimé pour tous après **7 secondes** |
| Commande `!` inconnue (ex. `!foo`) | **Ignorée** — aucune réponse |
| Infos académiques (`!info`, `!index`, `!aide`, succès `!garder`) | Réponse **normale** dans le groupe |

En **message privé** au bot, les réponses restent dans la conversation privée.

## Dashboard Analytics

SPA légère (`dashboard/`) pour visualiser les KPI du bot en temps réel.

### Prérequis Supabase

1. Exécute **`schema_bot_stats.sql`** dans le SQL Editor (table singleton `bot_stats`, RPC `increment_bot_stat` / `set_active_groups`, RLS lecture publique).
2. Active **Realtime** sur la table `bot_stats` : Supabase Dashboard → **Database** → **Replication** → coche `bot_stats`.
3. Récupère la clé **anon** (publique) : **Project Settings** → **API** → `anon` `public`. **Ne jamais** utiliser `service_role` côté navigateur.

### Configuration locale

```bash
cd dashboard
copy config.example.js config.js   # Windows
# cp config.example.js config.js   # Linux / macOS
```

Renseigne `SUPABASE_URL` et `SUPABASE_ANON_KEY` dans `dashboard/config.js`. Ce fichier est ignoré par Git — ne commitez pas vos vraies clés.

### Lancer le dashboard

Ouvrez `dashboard/index.html` dans un navigateur, ou servez le dossier :

```bash
npx serve dashboard
```

### KPI affichés

| Carte | Source |
|-------|--------|
| Requêtes traitées | `bot_stats.total_commands` |
| Messages envoyés | `bot_stats.total_messages_sent` |
| Médias stockés | `bot_stats.media_saved` |
| Groupes connectés | `bot_stats.active_groups` |
| Clés enregistrées | `count` sur `class_infos` |

Les 4 premiers KPI se rafraîchissent via **Supabase Realtime** (`postgres_changes` sur `bot_stats`), avec repli polling toutes les 30 s.

## Lancement

```bash
npm start
```

### Windows (PowerShell)

Si `npm start` affiche une erreur **PSSecurityException** sur `npm.ps1` (scripts non signés), utilise l’une de ces commandes :

```powershell
npm.cmd start
# ou
node index.js
```

Pour autoriser `npm` dans PowerShell (optionnel) : `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`

1. Un QR code s'affiche dans le terminal.
2. Sur WhatsApp → **Appareils liés** → **Lier un appareil** → scanne le QR.
3. La session est sauvegardée dans `.wwebjs_auth/`. Au redémarrage, le bot affiche :
   `Session persistante (.wwebjs_auth) — reconnexion sans QR code si session valide.`
   Un nouveau QR n'apparaît que si la session a expiré ou si `.wwebjs_auth/` a été supprimé.

## Versioning du bot

La version affichée dans `!aide`, `!admin` et les logs provient de **`version.json`** — elle **n'est pas** incrémentée au simple redémarrage (`npm start`).

Après chaque évolution fonctionnelle, exécutez :

```bash
node scripts/bump-version.js patch "Description du changement"
# ou : minor | major
```

Exemple :

```bash
node scripts/bump-version.js minor "Ajout commande !admin et recherche floue !info"
```

Puis redémarrez le bot pour prendre en compte le nouveau numéro de version.

## Exemples d'utilisation

```
!garder examen Partiel le 20/06 à 14h — salle Amphi A
!info examen

!garder cours_pdf Chapitre 3 — avec un PDF en pièce jointe
!info cours_pdf
!oublier cours_pdf

!index
!anonyme Est-ce que le TD de mardi est maintenu ?

!garder quiz_bdd_1 Quelle commande SQL supprime une table ? ;; DROP TABLE
!quiz bdd_1

!admin
!aide
```

## Dépannage

| Problème | Solution |
|----------|----------|
| QR à chaque démarrage | Vérifie que `.wwebjs_auth/` existe et n'est pas supprimé |
| `!garder` refusé | Ajoute ton numéro dans `ADMIN_PHONES` (`config.js`) |
| `Impossible d'accéder à la base de données` / `media_mime does not exist` | Exécute `schema_migration_media.sql` dans Supabase SQL Editor (voir ci-dessous) |
| `media_path absente` dans les logs (médias stockés en base64) | Exécute `schema_migration_storage.sql` dans Supabase SQL Editor puis redémarre le bot |
| Erreur Supabase (autre) | Exécute `schema.sql`, vérifie `.env` (`SUPABASE_URL`, `service_role`) |
| `!anonyme` ne marche pas | Utilise un **DM** au bot (pas le groupe) ; configure `CLASS_GROUP_ID` via `!groupeid` dans le groupe |
| `!anonyme` refusé (contenu) | Reformule sans insultes — filtre automatique actif |
| `!info` clé introuvable | Essayez une variante — recherche floue proposera des clés similaires |
| Synthèse hebdo absente | Vérifie `CLASS_GROUP_ID`, `CRON_TIMEZONE`, logs `[cron]` |
| Fichier trop gros | Limite WhatsApp ~16 Mo ; compresse ou partage un lien |
| Bot ne répond pas | Vérifie que le bot est dans le groupe et que WhatsApp Web est actif |
| `npm.ps1` / PSSecurityException (Windows) | Lance avec `npm.cmd start` ou `node index.js` (voir section Lancement) |
| `The browser is already running for ...session` | Une instance Chrome du bot tourne déjà : ferme la fenêtre Chrome headless du bot, ou arrête le processus `node index.js` / `Ctrl+C`, puis relance. En dernier recours : tue les processus Chrome liés à `.wwebjs_auth` puis `npm.cmd start` |

## Arrêt du bot vs déconnexion WhatsApp

| Action | Ce qu'il faut faire | `.wwebjs_auth` / `.wwebjs_cache` |
|--------|---------------------|-------------------------------------|
| **Arrêter le bot** (PC éteint, maintenance) | `Ctrl+C` ou tuer `node` + Chrome du bot | **Conserver** — reconnexion sans QR au prochain démarrage |
| **Déconnecter WhatsApp** (changer de compte, nouveau QR) | Supprimer la session **uniquement si vous acceptez de rescanner le QR** | Suppression manuelle ou reset explicite |

> **Important :** ne supprimez pas `.wwebjs_auth` ni `.wwebjs_cache` pour un simple arrêt. Ces dossiers contiennent la session sauvegardée.

## Sécurité

- `.env`, `dashboard/config.js`, `.wwebjs_auth/`, `.bot_state.json` et `setup-a-completer.txt` sont ignorés par Git.
- Utilise la clé `service_role` uniquement côté serveur (jamais dans une app cliente).
- Limite les numéros dans `ADMIN_PHONES` aux personnes de confiance.
- `!anonyme` ne stocke ni n'affiche l'identité de l'expéditeur dans le groupe (audit admin uniquement dans les logs serveur).
