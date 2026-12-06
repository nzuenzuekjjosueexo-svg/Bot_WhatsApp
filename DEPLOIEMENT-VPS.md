# Déploiement 24/7 sur VPS — Bot WhatsApp classe

Ce guide explique comment faire tourner le bot **en permanence sur un serveur Linux** (VPS), pendant que vous continuez à **développer et améliorer le code sur votre PC Windows** (Cursor).

> **Important :** ne lancez pas le bot en local sur Windows **en même temps** que sur le VPS avec la même session WhatsApp — une seule session « Appareil lié » à la fois.

---

## Partie 1 — Concept : PC Windows vs VPS

### Deux environnements distincts

| | **PC Windows (dev)** | **VPS Linux (production)** |
|---|----------------------|----------------------------|
| Rôle | Éditer le code, tester Supabase, préparer les mises à jour | Faire tourner le bot 24/7 |
| Outils | Cursor, Node.js, Git | SSH, PM2, Chrome headless |
| WhatsApp | Optionnel en local (tests) | **C’est ici que le bot doit vivre** |
| Fichiers sensibles | `.env` local (ne pas committer) | `.env` sur le serveur uniquement |

### Workflow typique

1. Vous modifiez `index.js`, `messages.js`, `config.js`, etc. **sur votre PC** dans Cursor.
2. Vous **n’avez pas besoin** que le bot tourne sur le PC pour coder.
3. Quand une version vous convient, vous **déployez sur le VPS** :
   - `git pull` (si vous utilisez GitHub/GitLab), **ou**
   - copie des fichiers avec **WinSCP** / `scp`
4. Sur le serveur : `npm install` (si `package.json` a changé), puis `pm2 restart bot-classe`.

Le bot reste connecté à WhatsApp sur le VPS ; vos changements de code n’interrompent la session que le temps d’un redémarrage PM2 (quelques secondes), sauf si vous changez la session (QR code).

---

## Partie 2 — Choisir un VPS

### Fournisseurs recommandés (budget ~3–6 €/mois)

| Fournisseur | Offre type | Prix indicatif |
|-------------|------------|----------------|
| [Hetzner](https://www.hetzner.com/cloud) | CX11 / CX22 | ~3–5 €/mois |
| [OVH](https://www.ovhcloud.com/fr/vps/) | VPS Starter | ~3–6 €/mois |
| [DigitalOcean](https://www.digitalocean.com/) | Droplet basique | ~4–6 $/mois |

### Configuration conseillée

- **OS :** Ubuntu **22.04 LTS** (ou 24.04 LTS)
- **RAM minimum :** 1 Go — Chrome/Puppeteer (whatsapp-web.js) consomme souvent **~500 Mo–1 Go**
- **RAM recommandée :** **2 Go** si possible (moins de risques de crash ou de swap lent)
- **CPU :** 1 vCPU suffit pour un seul groupe
- **Disque :** 20 Go largement suffisant

Aucun port entrant n’est obligatoire pour WhatsApp : le bot fait des connexions **sortantes** vers les serveurs Meta.

---

## Partie 3 — Configuration initiale du serveur

### 3.1 Se connecter en SSH depuis Windows

**Option A — Terminal intégré (Windows 10/11)**

```powershell
ssh root@VOTRE_IP_SERVEUR
```

Remplacez `root` par l’utilisateur créé chez l’hébergeur (`ubuntu` sur DigitalOcean, etc.).

**Option B — PuTTY**

1. Téléchargez [PuTTY](https://www.putty.org/).
2. Host Name : IP du VPS, Port 22, type SSH.
3. Connectez-vous avec le mot de passe ou la clé SSH fournie par l’hébergeur.

À la première connexion, acceptez l’empreinte du serveur (`yes`).

### 3.2 Mettre à jour le système

```bash
sudo apt update && sudo apt upgrade -y
```

### 3.3 Installer Node.js 20 LTS et Git

```bash
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs git
node -v   # doit afficher v20.x
npm -v
```

### 3.4 Dépendances Chrome pour Puppeteer (Linux)

Le bot utilise **Google Chrome ou Chromium** en mode headless. Installez le navigateur **et** les bibliothèques système courantes pour whatsapp-web.js :

```bash
# Google Chrome (recommandé)
wget -q -O - https://dl.google.com/linux/linux_signing_key.pub | sudo gpg --dearmor -o /usr/share/keyrings/google-chrome.gpg
echo "deb [arch=amd64 signed-by=/usr/share/keyrings/google-chrome.gpg] http://dl.google.com/linux/chrome/deb/ stable main" | sudo tee /etc/apt/sources.list.d/google-chrome.list
sudo apt update
sudo apt install -y google-chrome-stable

# Bibliothèques souvent requises par Puppeteer / Chrome headless
sudo apt install -y \
  ca-certificates fonts-liberation libasound2 libatk-bridge2.0-0 libatk1.0-0 \
  libc6 libcairo2 libcups2 libdbus-1-3 libexpat1 libfontconfig1 libgbm1 \
  libgcc1 libglib2.0-0 libgtk-3-0 libnspr4 libnss3 libpango-1.0-0 \
  libpangocairo-1.0-0 libstdc++6 libx11-6 libx11-xcb1 libxcb1 libxcomposite1 \
  libxcursor1 libxdamage1 libxext6 libxfixes3 libxi6 libxrandr2 libxrender1 \
  libxss1 libxtst6 lsb-release wget xdg-utils
```

**Alternative Chromium** (si vous préférez ne pas installer Chrome Google) :

```bash
sudo apt install -y chromium-browser
```

Le fichier `index.js` cherche automatiquement ces chemins Linux :

- `/usr/bin/google-chrome-stable`
- `/usr/bin/google-chrome`
- `/usr/bin/chromium-browser`
- `/usr/bin/chromium`
- `/snap/bin/chromium`

### 3.5 Créer un utilisateur et un dossier pour l’application

```bash
sudo adduser botuser
sudo usermod -aG sudo botuser
sudo su - botuser
mkdir -p ~/bot-whatsapp
cd ~/bot-whatsapp
```

Vous pouvez aussi rester sur `ubuntu` ou `root` pour un petit projet personnel ; un utilisateur dédié reste une bonne pratique.

---

## Partie 4 — Déployer le projet sur le serveur

### 4.1 Méthode A — Git (si le projet est sur GitHub/GitLab)

Sur le VPS :

```bash
cd ~/bot-whatsapp
git clone https://github.com/VOTRE_COMPTE/Bot_WhatsApp.git .
npm install
```

### 4.2 Méthode B — Sans GitHub (ZIP + WinSCP)

Sur **Windows** :

1. Compressez le dossier du projet en `.zip` (**sans** `node_modules/`, **sans** `.wwebjs_auth/` si vous voulez une nouvelle session sur le serveur).
2. Installez [WinSCP](https://winscp.net/).
3. Protocole SFTP, hôte = IP du VPS, utilisateur + mot de passe (ou clé SSH).
4. Glissez le ZIP dans `~/bot-whatsapp/`.

Sur le **VPS** :

```bash
cd ~/bot-whatsapp
unzip Bot_WhatsApp.zip
cd Bot_WhatsApp   # adaptez si le zip crée un sous-dossier
npm install
```

### 4.3 Méthode C — SCP en ligne de commande (PowerShell)

```powershell
scp -r "D:\Projet App\Bot_WhatsApp\*" botuser@VOTRE_IP:~/bot-whatsapp/
```

Excluez manuellement `node_modules` (trop lourd) — faites `npm install` sur le serveur.

### 4.4 Créer le fichier `.env` sur le serveur

```bash
cd ~/bot-whatsapp
nano .env
```

Contenu minimal (copiez depuis votre PC ou `.env.example`) :

```env
SUPABASE_URL=https://xxxxxxxxxxxx.supabase.co
SUPABASE_SERVICE_ROLE_KEY=votre_cle_service_role
CLASS_GROUP_ID=120363xxxxxxxx@g.us
CRON_TIMEZONE=Africa/Libreville
```

- **Gabon :** `CRON_TIMEZONE=Africa/Libreville`
- **France :** `CRON_TIMEZONE=Europe/Paris`

Obtenir `CLASS_GROUP_ID` : voir [Partie 5](#partie-5--session-whatsapp-sur-le-serveur) et la commande `!groupeid` dans le README.

**Ne jamais** committer `.env` sur Git. Il est déjà dans `.gitignore`.

Sécuriser le fichier :

```bash
chmod 600 .env
```

### 4.5 Vérifier Supabase depuis le VPS

```bash
node scripts/test-supabase.js
```

Code de sortie `0` = connexion OK. Si erreur sur les colonnes média, exécutez `schema_migration_media.sql` dans le SQL Editor Supabase (voir README).

### 4.6 Schéma Supabase (première installation)

Dans le [SQL Editor Supabase](https://supabase.com/dashboard) :

- Nouveau projet : exécutez `schema.sql`
- Table déjà existante sans PDF/images : exécutez `schema_migration_media.sql`

---

## Partie 5 — Session WhatsApp sur le serveur

WhatsApp Web nécessite **une liaison par QR code** (première fois) ou une **session copiée** depuis un autre PC.

### 5.1 Première connexion — lancer le bot une fois

```bash
cd ~/bot-whatsapp
node index.js
```

ou :

```bash
npm start
```

**Ce qui se passe :**

1. Un **QR code ASCII** s’affiche dans le terminal SSH.
2. Le bot enregistre aussi **`qr-code.png`** à la racine du projet (pratique si le terminal est petit).

**Scanner le QR :**

- WhatsApp sur téléphone → **Appareils liés** → **Lier un appareil**
- Scannez le QR du terminal **ou** ouvrez `qr-code.png` (WinSCP : téléchargez le fichier, ouvrez-le sur le PC, scannez l’écran)

Après `✅ Authentification réussie`, la session est stockée dans **`.wwebjs_auth/`**.

Arrêtez le test avec `Ctrl+C` avant de passer à PM2 (ou passez directement à PM2 — voir Partie 6).

### 5.2 Option — Copier la session depuis Windows

Si le bot **fonctionnait déjà** sur votre PC Windows :

1. Arrêtez le bot **partout** (PC et VPS) — une seule session active.
2. Copiez le dossier **`.wwebjs_auth/`** du PC vers le VPS (WinSCP / `scp`) dans `~/bot-whatsapp/.wwebjs_auth/`
3. Sur le VPS : `chmod -R 700 .wwebjs_auth`
4. Lancez `node index.js` ou PM2 — **pas de QR** si la session est encore valide.

**Avertissements :**

- `.wwebjs_auth/` = accès complet à votre compte WhatsApp lié — **ne partagez jamais** ce dossier.
- WhatsApp peut déconnecter l’ancien « appareil » si vous liez ailleurs.
- Ne commitez **jamais** `.wwebjs_auth/` (déjà dans `.gitignore`).

### 5.3 Obtenir `CLASS_GROUP_ID` sans fouiller le terminal

1. Ajoutez le bot au **groupe de classe** (compte WhatsApp lié au bot).
2. Dans le groupe, envoyez : `!groupeid` (ou `!idgroupe` / `!groupid`)
3. Copiez la ligne `CLASS_GROUP_ID=...` dans `.env` sur le VPS.
4. Redémarrez : `pm2 restart bot-classe`

---

## Partie 6 — PM2 : garder le bot en vie 24/7

[PM2](https://pm2.keymetrics.io/) redémarre le bot en cas de crash et au reboot du serveur.

### 6.1 Installation

```bash
sudo npm install -g pm2
```

### 6.2 Démarrer le bot

**Méthode simple :**

```bash
cd ~/bot-whatsapp
pm2 start index.js --name bot-classe
```

**Méthode avec fichier ecosystem** (recommandée si vous préférez `npm start`) :

Créez `ecosystem.config.cjs` à la racine :

```javascript
module.exports = {
  apps: [
    {
      name: "bot-classe",
      script: "index.js",
      cwd: "/home/botuser/bot-whatsapp",
      instances: 1,
      autorestart: true,
      max_memory_restart: "800M",
      env: {
        NODE_ENV: "production",
      },
    },
  ],
};
```

Adaptez `cwd` à votre chemin réel, puis :

```bash
pm2 start ecosystem.config.cjs
```

### 6.3 Sauvegarder et démarrage au boot

```bash
pm2 save
pm2 startup
```

PM2 affiche une commande `sudo env PATH=...` — **copiez-collez-la** telle quelle, puis :

```bash
pm2 save
```

### 6.4 Commandes utiles

```bash
pm2 status
pm2 logs bot-classe
pm2 logs bot-classe --lines 100
pm2 restart bot-classe
pm2 stop bot-classe
```

---

## Partie 7 — Workflow de mise à jour (dev Windows → VPS)

### Sur votre PC (Cursor / Windows)

1. Modifiez le code localement.
2. Testez si besoin (`node scripts/test-supabase.js` — **sans** lancer le bot WhatsApp si la prod tourne sur le VPS).
3. Commitez et poussez sur Git **ou** préparez les fichiers à copier.

### Sur le VPS

```bash
cd ~/bot-whatsapp

# Si Git :
git pull

# Si copie manuelle : remplacez les fichiers modifiés via WinSCP

npm install
pm2 restart bot-classe
pm2 logs bot-classe --lines 50
```

### Migrations Supabase

Si vous ajoutez des fonctionnalités média ou modifiez le schéma :

1. Ouvrez Supabase → SQL Editor.
2. Exécutez `schema_migration_media.sql` (ou le script indiqué dans le README).
3. Vérifiez : `node scripts/test-supabase.js`

**Rappel :** ne redémarrez pas le bot sur Windows en parallèle avec la même session.

---

## Partie 8 — Dépannage

### Chrome / Puppeteer introuvable sur Linux

**Symptôme :** `Navigateur introuvable pour Puppeteer` au démarrage.

**Solutions :**

```bash
which google-chrome-stable
which chromium-browser
```

Réinstallez Chrome (Partie 3.4) ou Chromium. Vérifiez que le chemin existe et correspond à `index.js` (`CHROME_PATHS`).

**Symptôme :** crash avec erreurs `libnss3`, `libgbm`, etc.

→ Réinstallez le paquet `apt install` de la Partie 3.4.

**Symptôme :** `Failed to launch chrome` / sandbox

→ Le bot utilise déjà `--no-sandbox` et `--disable-setuid-sandbox` dans `index.js`. Évitez de lancer **deux instances** PM2 du même bot.

### Firewall

- Aucune règle entrante requise pour WhatsApp Web.
- Si vous bloquez tout en sortie, autorisez HTTPS sortant (443).

### Session déconnectée

**Symptôme :** `Client déconnecté` dans les logs, le bot ne répond plus.

1. `pm2 stop bot-classe`
2. Optionnel : supprimez `.wwebjs_auth/` **uniquement** si vous acceptez de rescanner le QR.
3. `pm2 start bot-classe` ou `node index.js`
4. Scannez un **nouveau** QR (`qr-code.png` ou terminal).

### `CLASS_GROUP_ID` manquant ou incorrect

- Dans le groupe : `!groupeid`
- Vérifiez `.env` : une seule ligne, format `120363xxxxx@g.us`
- `pm2 restart bot-classe` après modification

### Supabase / médias

| Problème | Action |
|----------|--------|
| `media_mime does not exist` | Exécuter `schema_migration_media.sql` |
| Clés `.env` invalides | Vérifier URL + `service_role` dans le dashboard Supabase |
| Test connexion | `node scripts/test-supabase.js` |

### Mémoire insuffisante (1 Go RAM)

- Symptômes : processus tué, `Killed` dans les logs.
- Passez à un VPS **2 Go**, ou ajoutez du swap (solution de secours, moins performante).

### Le bot répond sur le PC mais pas sur le VPS

- Vérifiez que le bot est **membre du groupe** avec le compte lié sur le VPS.
- `pm2 logs bot-classe` — cherchez `Bot prêt !`

---

## Partie 9 — Sécurité

| Élément | Bonne pratique |
|---------|----------------|
| `.env` | `chmod 600`, jamais dans Git |
| `SUPABASE_SERVICE_ROLE_KEY` | **Uniquement sur le VPS** (ou backend), jamais dans une app mobile/web publique |
| `.wwebjs_auth/` | Dossier secret = session WhatsApp ; pas de partage, pas de commit |
| `qr-code.png` | Supprimez après liaison si le serveur est partagé |
| SSH | Clés SSH plutôt que mot de passe ; désactivez la connexion root si possible |
| Mises à jour | `sudo apt update && sudo apt upgrade` régulièrement |
| Admins bot | Limitez `ADMIN_PHONES` dans `config.js` aux personnes de confiance |

---

## Récapitulatif express

```bash
# Une fois sur le VPS
sudo apt update && sudo apt upgrade -y
# Node 20 + Chrome + libs (voir Partie 3)
cd ~/bot-whatsapp && npm install
nano .env && chmod 600 .env
node index.js   # scanner QR une fois
pm2 start index.js --name bot-classe
pm2 save && pm2 startup

# À chaque mise à jour
git pull && npm install && pm2 restart bot-classe
```

Pour l’usage quotidien du bot (commandes `!garder`, `!info`, etc.), consultez le [README.md](./README.md).
