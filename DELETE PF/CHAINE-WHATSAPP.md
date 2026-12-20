# Publication automatique dans la chaîne WhatsApp Cohabitt

Chaque annonce publiée sur le site est envoyée tout de suite à la fonction serveur
`api/channel.js`, qui la publie dans la chaîne :
https://whatsapp.com/channel/0029VbEzXPEJ93wYmmn2ML3m

Si l'envoi échoue (réseau, service indisponible), le site réessaie chaque minute,
jusqu'à 10 fois. L'annonce reste aussi visible dans le centre de contrôle
(bloc « Chaîne WhatsApp ») avec un bouton « Copier », au cas où.

```
Site (nouvelle annonce) → api/channel.js (Vercel) → pont WhatsApp  ─┐
                                                  └→ ou Whapi.Cloud ─┴→ Chaîne
```

`api/channel.js` choisit tout seul : **le pont s'il est configuré, sinon Whapi.Cloud**.
Il suffit de configurer l'une des deux options.

## Option A : pont auto-hébergé (gratuit, recommandé)

Le dossier `whatsapp-bridge/` est un petit service Node.js qui relie le numéro
administrateur de la chaîne (comme WhatsApp Web) et publie les annonces.
Il garde une file d'attente sur disque, réessaie en cas d'échec et ne publie
jamais deux fois la même annonce. Détails : `whatsapp-bridge/README.md`.

### 1. Héberger le pont (il doit rester allumé en continu)
Petit VPS, Railway, Render ou Fly.io, **avec un disque persistant** pour le dossier `data/`.
Vercel ne convient pas pour le pont (pas de serveur permanent).
```bash
cd whatsapp-bridge
npm install
cp .env.example .env   # remplir WEBHOOK_SECRET et ADMIN_PASSWORD
npm start              # ou : docker build -t wa-bridge . (voir README)
```
Générer un secret : `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`

### 2. Relier WhatsApp et choisir la chaîne
1. Ouvrir `https://<adresse-du-pont>/admin` (identifiant `admin`, mot de passe `ADMIN_PASSWORD`).
2. Scanner le QR code avec le téléphone **administrateur de la chaîne Cohabitt**
   (WhatsApp → Appareils connectés → Connecter un appareil).
3. Coller le lien de la chaîne `https://whatsapp.com/channel/0029VbEzXPEJ93wYmmn2ML3m`
   → « Enregistrer » → « Envoyer un message de test ».

### 3. Vercel : brancher le site sur le pont
Dans **Settings → Environment Variables** :
| Nom | Valeur |
|---|---|
| `WA_BRIDGE_URL` | adresse du pont, ex. `https://wa.cohabitt.ci` |
| `WA_BRIDGE_SECRET` | la même valeur que `WEBHOOK_SECRET` du pont |
| `SITE_URL` | l'adresse du site, ex. `https://cohabitt.vercel.app` |

Puis **Deployments → Redeploy**. Le fichier `.vercelignore` empêche le dossier
`whatsapp-bridge/` d'être mis en ligne avec le site.

## Option B : Whapi.Cloud (service payant, rien à héberger)

1. Créer un compte sur https://whapi.cloud, créer un « Channel » (c'est leur nom pour
   une connexion), puis scanner le QR code avec le téléphone administrateur de la chaîne.
2. Copier le **jeton d'accès** (API Token).
3. Trouver l'**identifiant de la chaîne** avec `GET /newsletters` dans la documentation
   Whapi ; il ressemble à `120363…@newsletter`.
4. Dans Vercel, ajouter `WHAPI_TOKEN`, `WHAPI_CHANNEL_ID` et `SITE_URL`, puis Redeploy.

## Hébergement du site (Vercel)
1. Créer un compte sur https://vercel.com avec le compte GitHub.
2. « Add New → Project » → importer le dépôt `MonColloc` → « Deploy »
   (aucun réglage de build : le site est statique, le dossier `api/` devient une fonction).

Le site active l'envoi automatique tout seul quand il tourne sur `*.vercel.app`
ou `cohabitt.ci`. Sur GitHub Pages ou en local, il n'y a pas de serveur :
les annonces restent dans la file du centre de contrôle.

## Vérifier
Publier une annonce test sur le site Vercel : elle doit apparaître dans la chaîne
en moins d'une minute (le pont respecte un délai de 8 s entre deux publications).

## À savoir
- Meta ne propose pas d'API officielle pour publier dans une chaîne. Les deux options
  passent par un numéro connecté : utiliser un **numéro dédié à Cohabitt**, pas un
  numéro personnel. WhatsApp peut limiter un numéro qui publie de façon abusive.
- Les secrets (`WA_BRIDGE_SECRET`, `WHAPI_TOKEN`) ne doivent **jamais** être mis dans
  `script.js` ni dans le dépôt : uniquement dans les variables d'environnement.
- Tant que le site n'a pas de vraie base de données, l'envoi part du navigateur
  de la personne qui publie. Si elle ferme la page avant la fin d'une coupure réseau,
  l'annonce reste dans la file du centre de contrôle (bouton « Copier »).
  Avec une base de données (ex. Supabase), l'envoi passera entièrement côté serveur
  (exemple de trigger : `whatsapp-bridge/examples/supabase-trigger.sql`).
