# Paiement Wave — mise en service

## Comment ça marche
1. Le client choisit un pack → le site appelle la fonction Supabase **`wave-checkout`**.
2. Le serveur enregistre un paiement **en attente** et crée une session de paiement Wave
   (montant fixé par le serveur, jamais par le navigateur).
3. La page de paiement Wave s'ouvre (nouvel onglet, ou l'application Wave sur téléphone).
   Le numéro Wave saisi est imposé : seul ce compte Wave peut payer.
4. Wave confirme le paiement :
   - par **webhook** (fonction **`wave-webhook`**, signature vérifiée), et
   - par une **vérification serveur** que le site lance toutes les 3 s pendant l'attente.
5. À la confirmation, et une seule fois, le compte est crédité. Le site reprend l'action :
   contact débloqué, annonce publiée ou renouvelée.
6. Si le client a quitté la page pour payer, Wave le renvoie sur `/?wave=ok&p=…` :
   le site confirme le paiement et reprend l'action.

Remboursement : centre de contrôle → Paiements → « Rembourser » (admins uniquement).
Le remboursement part réellement sur le compte Wave du client.

**Tant que la clé Wave n'est pas configurée, les paiements restent simulés** (marqués
« paiement simulé » dans le centre de contrôle).

## Mise en service (une fois)
Prérequis : un compte **Wave Business** pour Cohabitt (https://business.wave.com),
avec un accès **Administrateur**.

### 1. Clé API
Portail Wave Business → **Développeur** (https://business.wave.com/dev-portal) → **Clés API**
→ créer une clé avec l'accès **Checkout API**. Copier la clé (`wave_sn_prod_…`) : elle n'est
affichée qu'une fois. Laisser la signature des requêtes désactivée, sauf si vous la voulez
(dans ce cas, garder aussi le secret de signature `wave_sn_AKS_…`).

### 2. Webhook
Portail → Développeur → **Webhooks** → ajouter :
- URL : `https://nwavbauqfmgliknjowwa.supabase.co/functions/v1/wave-webhook`
- Événements : `checkout.session.completed` (et `checkout.session.payment_failed` si proposé)
- Sécurité : **Signing secret** (recommandé)

Copier le secret affiché (`wave_sn_WHS_…`) : il n'est montré qu'une fois.

### 3. Secrets Supabase
https://supabase.com/dashboard → projet **cohabitt** → **Edge Functions → Secrets** :

| Nom | Valeur |
|---|---|
| `WAVE_API_KEY` | la clé API (étape 1) |
| `WAVE_WEBHOOK_SECRET` | le secret du webhook (étape 2) |
| `WAVE_SIGNING_SECRET` | seulement si la signature des requêtes est activée sur la clé |
| `SITE_URLS` | `https://cohabitt.ci,https://moncolloc.vercel.app` (adresses de retour autorisées) |
| `PAYMENT_DEMO` | `off` (interdit les paiements simulés) |

Effet immédiat, sans redéploiement.

### 4. Vérifier
- Portail Wave → Webhooks → **Webhook Tester** : envoyer un événement test. Il doit apparaître
  dans Supabase → Edge Functions → wave-webhook → Logs.
- Faire un vrai paiement de 1 000 F (pack découverte) avec votre propre compte Wave, puis le
  rembourser depuis le centre de contrôle.

## À savoir
- Une session Wave expire au bout de 30 minutes ; un paiement non réalisé passe en « Expiré ».
- Si une confirmation arrive avec un montant différent, elle est refusée et notée dans les
  logs de `wave-webhook` : à examiner.
- Wave n'indique pas d'environnement de test public : testez avec un petit montant réel,
  puis remboursez.
