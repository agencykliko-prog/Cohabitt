# Pont SaaS → Chaîne WhatsApp

Chaque fois qu'une annonce est créée sur le SaaS, elle est publiée automatiquement (photo + texte + lien) dans la chaîne WhatsApp.

```
SaaS (nouvelle annonce) ──webhook signé──▶ Pont (file d'attente) ──▶ Compte WhatsApp lié ──▶ Chaîne
```

## Pourquoi un « pont » ?

L'API officielle WhatsApp Business (Cloud API) **ne permet pas de publier dans une chaîne**. Le pont lie donc un compte WhatsApp administrateur de la chaîne comme « appareil connecté » (comme WhatsApp Web), via la librairie open source [Baileys](https://github.com/WhiskeySockets/Baileys), et publie à sa place.

⚠️ C'est une méthode non officielle : WhatsApp peut la bloquer ou la modifier. Précautions intégrées : une publication à la fois, délai minimum entre deux messages, aucune publication en double. Conseil : utilisez un numéro dédié au SaaS, ajouté comme administrateur de la chaîne, plutôt que votre numéro personnel.

## Installation (5 minutes)

Prérequis : Node.js 22.9 ou plus, ou Docker.

```bash
npm install
cp .env.example .env      # puis remplir WEBHOOK_SECRET et ADMIN_PASSWORD
npm start
```

1. Ouvrez `http://localhost:3000/admin` (identifiant `admin`, mot de passe `ADMIN_PASSWORD`).
2. **Lier WhatsApp** : sur le téléphone administrateur de la chaîne, WhatsApp › Appareils connectés › Connecter un appareil, puis scannez le QR code (ou utilisez « lier avec un numéro »).
3. **Choisir la chaîne** : collez le lien d'invitation de la chaîne (`https://whatsapp.com/channel/...`) puis cliquez sur « Envoyer un message de test ».
4. **Brancher le SaaS** : voir ci-dessous.

La session WhatsApp, la chaîne choisie et la file d'attente sont stockées dans `data/` : ce dossier doit être conservé (volume Docker, disque persistant).

### Docker

```bash
docker build -t wa-bridge .
docker run -d --name wa-bridge -p 3000:3000 --env-file .env -v wa-data:/app/data --restart unless-stopped wa-bridge
```

Hébergement : un petit VPS, Railway, Render ou Fly.io avec un disque persistant. Le service doit rester allumé en continu (pas de serverless). Mettez-le derrière HTTPS (ex. `https://wa.votre-saas.com`).

## Brancher le SaaS

Le SaaS envoie un `POST /webhook/annonce` au moment où l'annonce devient visible :

```json
{
  "id": "123",
  "titre": "Chambre meublée à Cocody",
  "description": "Chambre lumineuse dans une coloc de 3...",
  "prix": 85000,
  "ville": "Abidjan",
  "quartier": "Cocody Riviera 2",
  "categorie": "Colocation",
  "url": "https://votre-saas.com/annonces/123",
  "image": "https://votre-saas.com/uploads/123.jpg"
}
```

Seuls `id` et `titre` sont obligatoires. Les clés anglaises (`title`, `price`, `city`, `image_url`…) sont aussi acceptées. L'image doit être une URL publique.

**Authentification** (au choix) :
- `X-Signature: sha256=<HMAC-SHA256 du corps brut avec WEBHOOK_SECRET>` (recommandé)
- `Authorization: Bearer <WEBHOOK_SECRET>`

Réponse : `202 {"ok":true,"queued":true}`. Le même `id` envoyé deux fois n'est publié qu'une seule fois.

Exemples prêts à copier dans `examples/` :

| Stack du SaaS | Fichier |
|---|---|
| Node.js / Next.js / Express | `examples/node-nextjs.js` |
| PHP / Laravel | `examples/php-laravel.php` |
| WordPress | `examples/wordpress.php` |
| Supabase / PostgreSQL (trigger en base, aucun code applicatif) | `examples/supabase-trigger.sql` |

Test rapide en ligne de commande :

```bash
curl -X POST http://localhost:3000/webhook/annonce \
  -H "Authorization: Bearer $WEBHOOK_SECRET" -H "Content-Type: application/json" \
  -d '{"id":"test-1","titre":"Annonce de test","prix":50000,"ville":"Abidjan"}'
```

## Personnaliser le message

Modifiez `src/format.js` (fonction `buildCaption`). Rendu par défaut :

```
🆕 *Chambre meublée à Cocody*
🏷️ Colocation
💰 85 000 FCFA
📍 Cocody Riviera 2, Abidjan

Chambre lumineuse dans une coloc de 3...

👉 Voir l'annonce : https://votre-saas.com/annonces/123
```

## Fiabilité

- **File d'attente persistante** : si WhatsApp est déconnecté ou si le service redémarre, les annonces attendent et partent dès le retour de la connexion.
- **Nouvelles tentatives** : 5 essais espacés (30 s, 1 min, 2 min, 4 min), puis l'annonce passe « en échec » ; bouton « Réessayer » dans `/admin`.
- **Reconnexion automatique**. Si la session est déliée depuis le téléphone, un nouveau QR code apparaît dans `/admin`.
- **Supervision** : `GET /health` renvoie l'état (`whatsapp: "open"` quand tout va bien).

## Code de vérification (`POST /webhook/otp`)

Utilisé par la fonction Supabase `send-otp` (voir `CODE-WHATSAPP.md`, option B) pour envoyer
le code à 6 chiffres directement au numéro de l'utilisateur. Même authentification que
`/webhook/annonce` (`Authorization: Bearer <WEBHOOK_SECRET>` ou signature HMAC).

```json
{ "tel": "22507XXXXXXXX", "code": "123456", "minutes": 10 }
```

Envoi immédiat (pas de file d'attente). Réponses : `200 { ok: true }`, `400` (numéro ou code
invalide), `503` (WhatsApp non connecté), `502` (envoi refusé par WhatsApp).
