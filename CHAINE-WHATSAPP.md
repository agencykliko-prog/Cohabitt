# Publication automatique dans la chaîne WhatsApp Cohabitt

Chaque annonce publiée sur le site est envoyée tout de suite à la fonction serveur
`api/channel.js`, qui la publie dans la chaîne :
https://whatsapp.com/channel/0029VbEzXPEJ93wYmmn2ML3m

Si l'envoi échoue (réseau, service indisponible), le site réessaie chaque minute,
jusqu'à 10 fois. L'annonce reste aussi visible dans le centre de contrôle
(bloc « Chaîne WhatsApp ») avec un bouton « Copier », au cas où.

## Mise en service (environ 20 minutes, une seule fois)

### 1. Whapi.Cloud : relier le numéro qui gère la chaîne
1. Créer un compte sur https://whapi.cloud
2. Créer un « Channel » (c'est leur nom pour une connexion), puis scanner le QR code
   avec WhatsApp sur le téléphone **administrateur de la chaîne Cohabitt**
   (WhatsApp → Appareils connectés → Connecter un appareil).
3. Copier le **jeton d'accès** (API Token) affiché dans le tableau de bord.
4. Trouver l'**identifiant de la chaîne** : dans la documentation Whapi, lancer
   `GET /newsletters` ; l'identifiant ressemble à `120363…@newsletter`.

### 2. Vercel : héberger le site et la fonction
1. Créer un compte sur https://vercel.com avec le compte GitHub.
2. « Add New → Project » → importer le dépôt `MonColloc` → « Deploy »
   (aucun réglage de build : le site est statique, le dossier `api/` devient une fonction).
3. Dans le projet : **Settings → Environment Variables**, ajouter :
   | Nom | Valeur |
   |---|---|
   | `WHAPI_TOKEN` | le jeton de l'étape 1.3 |
   | `WHAPI_CHANNEL_ID` | l'identifiant de l'étape 1.4 |
   | `SITE_URL` | l'adresse du site, ex. `https://cohabitt.vercel.app` |
4. **Deployments → Redeploy** pour prendre en compte les variables.

Le site active l'envoi automatique tout seul quand il tourne sur `*.vercel.app`
ou `cohabitt.ci`. Sur GitHub Pages ou en local, il n'y a pas de serveur :
les annonces restent dans la file du centre de contrôle.

### 3. Vérifier
Publier une annonce test sur le site Vercel : elle doit apparaître dans la chaîne
en moins d'une minute.

## À savoir
- Meta ne propose pas d'API officielle pour publier dans une chaîne. Whapi.Cloud
  passe par le numéro connecté : utiliser un **numéro dédié à Cohabitt**, pas un
  numéro personnel. WhatsApp peut limiter un numéro qui publie de façon abusive.
- Le jeton Whapi ne doit **jamais** être mis dans `script.js` ni dans le dépôt :
  uniquement dans les variables d'environnement Vercel.
- Tant que le site n'a pas de vraie base de données, l'envoi part du navigateur
  de la personne qui publie. Si elle ferme la page avant la fin d'une coupure réseau,
  l'annonce reste dans la file du centre de contrôle (bouton « Copier »).
  Avec une base de données (ex. Supabase), l'envoi passera entièrement côté serveur.
