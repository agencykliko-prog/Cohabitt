# Paiement Mobile Money avec SasPay — mise en service

SasPay remplace l'intégration Wave directe : le client choisit **Wave, Orange Money, MTN ou Moov**
(selon votre compte marchand) sur une page de paiement sécurisée SasPay.

## Comment ça marche
1. Le client choisit un pack → le site appelle la fonction Supabase **`saspay`** (`action: create`).
2. Le serveur enregistre un paiement **en attente** (montant fixé par le serveur), puis crée une
   **session de checkout** SasPay : `POST /checkout-sessions/` (montant en chaîne `"1000.00"`, `XOF`, `CI`).
3. La page `checkout_url` s'ouvre (nouvel onglet, ou la page elle-même si l'onglet est bloqué).
4. Confirmation, par deux voies indépendantes :
   - le site interroge `saspay` (`action: check`) toutes les 3 s ;
   - SasPay appelle le **webhook** `saspay-webhook` (signature vérifiée).
   Dans les deux cas, le serveur lit `GET /checkout-sessions/{id}/status/`, puis
   **`GET /payments/{transaction_id}/verify/`** : seul `SUCCESS` crédite, **une seule fois**
   (`pay_complete` refuse un second crédit et un montant différent).
5. SasPay ramène le client sur `/?pay=ok&p=…` : le site confirme et reprend l'action
   (contact débloqué, annonce publiée ou renouvelée).

Tant que la clé SasPay n'est pas configurée, le site continue d'utiliser l'ancien parcours
(Wave direct si sa clé existe, sinon paiements simulés).

## Ce que vous faites (tableau de bord https://app.saspay.me → Développeur)
1. Créer le compte, vérifier l'e-mail, compléter le KYC, créer le marchand (Côte d'Ivoire).
2. Générer une clé **`sk_test_...`** (essais), plus tard **`sk_live_...`** (production), avec le scope **PAYIN**.
3. Créer le **webhook** :
   - URL : `https://nwavbauqfmgliknjowwa.supabase.co/functions/v1/saspay-webhook`
   - Événements : `transaction.success`, `transaction.failed`, `transaction.cancelled`
   - Copier le **signing_secret** tout de suite : il n'est affiché qu'une fois.
4. Dans Supabase → projet **cohabitt** → **Edge Functions → Secrets**, ajouter :

| Secret | Valeur |
|---|---|
| `SASPAY_API_KEY` | `sk_test_...` puis `sk_live_...` |
| `SASPAY_WEBHOOK_SECRET` | le signing_secret du webhook |
| `SASPAY_FEE_MODE` *(facultatif)* | `DEDUCTED` (défaut : le client paie le prix affiché, les frais sont déduits de votre encaissement) ou `ADD_ON` (les frais s'ajoutent au prix pour le client) |
| `SASPAY_CUSTOMER_EMAIL` *(facultatif)* | e-mail transmis à SasPay (champ obligatoire ; nos clients s'inscrivent par WhatsApp). Défaut : `support@cohabitt.ci` |
| `SASPAY_API_BASE` *(facultatif)* | `https://sandbox-api.saspay.me/api/v1` si votre clé de test l'exige ; sinon laisser vide |

Aucun redéploiement n'est nécessaire. Le centre de contrôle (Réglages → Services) affiche l'état.

**Ne jamais** mettre la clé dans le site, le dépôt Git ou un message.

## Tester (avant le passage en production)
1. Clé `sk_test_...` uniquement.
2. Acheter un pack sur le site → la page SasPay s'ouvre → payer en mode test.
3. Vérifier : crédits ajoutés une seule fois, paiement « Payé » dans le centre de contrôle.
4. Tableau de bord SasPay → Webhooks → envoyer un **`webhook.test`** : la livraison doit être en succès (200).
5. Passer en `sk_live_...` et faire un premier vrai paiement de petit montant.

## Remboursement
L'API SasPay ne propose pas de remboursement. Dans le centre de contrôle → Paiements → « Rembourser » :
le centre de contrôle vous demande de rembourser depuis le tableau de bord SasPay (référence de
transaction affichée), puis de confirmer ; le paiement est alors marqué « remboursé ».

## Erreurs gérées
- `401` clé invalide, `403` scope ou compte, `404` session ou paiement introuvable : le paiement est
  marqué échoué et le client voit « Le service de paiement ne répond pas ».
- `429` trop d'appels : le client est invité à réessayer dans une minute.
- Paiement `FAILED` ou session expirée : aucun crédit, le client peut recommencer.

## Non vérifié à ce jour
Aucun appel réel à SasPay n'a encore été fait (pas de clé de test disponible au moment de l'intégration) :
la création de session, la vérification et le webhook sont à valider avec la procédure « Tester » ci-dessus.
