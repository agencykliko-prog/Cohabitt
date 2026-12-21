# Cohabitt — le guide de l’équipe

*À lire en 10 minutes le premier jour. Mis à jour le 16 décembre 2026.*

---

## 1. Cohabitt en 30 secondes

Cohabitt aide plusieurs personnes à **louer ensemble un logement en Côte d’Ivoire, en sécurité**.
Le site met en relation ceux qui ont une place et ceux qui en cherchent, et vérifie qui est qui.

- Site public : https://moncolloc.vercel.app
- Centre de contrôle (équipe) : https://moncolloc.vercel.app/connexion-admin.html
- Guide pour les utilisateurs : https://moncolloc.vercel.app/guide.html

Notre promesse : **pas le plus d’annonces, mais les plus fiables.**

---

## 2. Les trois profils

| Qui | Ce qu’il fait sur Cohabitt | Ce qu’il paie |
|---|---|---|
| **Propriétaire ou agence** | Publie un logement entier (studio, appartement, villa…) | Des annonces : 1 000 F les 3, 2 000 F les 10, 5 000 F illimité 14 jours |
| **Occupant / chercheur de colocataires** | Propose une chambre chez lui, ou cherche des gens pour louer à plusieurs | Des annonces : 1 000 F les 2, 2 000 F les 5 |
| **Personne qui cherche un logement** | Consulte, débloque le contact de l’annonceur, réserve | Des contacts : 1 000 F les 3, ou 2 500 F illimité 7 jours |

Prix par défaut, modifiables dans le centre de contrôle (Réglages).
Ce qui est **gratuit** : l’inscription, la consultation, les vérifications, la réservation, les avis.
On ne paie **jamais deux fois** le même annonceur.

---

## 3. Le parcours d’une location

```
Inscription (code WhatsApp) → Annonce publiée (après paiement Wave, sans validation préalable)
      → Le chercheur débloque le contact → Visite
      → Intention de réserver des deux côtés → Logement bloqué 72 h
      → Vérifications complètes → Chacun accepte l’accord → Loué
      → Le locataire laisse un avis
```

- **Pas de mot de passe** pour les utilisateurs : un code à 6 chiffres envoyé sur WhatsApp ouvre une session de 30 jours.
- **Une annonce vit 30 jours**, renouvelable. Un crédit n’est décompté qu’à la publication.

---

## 4. Ce qui rend Cohabitt fiable

| Mécanisme | En bref |
|---|---|
| **Vérification d’identité** | Pièce (CNI, passeport, titre de séjour) + selfie. Obligatoire pour réserver ou accepter une réservation. Documents supprimés automatiquement 30 jours après la décision. |
| **Titre ou mandat** | Le propriétaire fournit son titre ; une agence, le mandat signé. Un démarcheur sans mandat ne peut pas publier. |
| **Logement vérifié** | L’équipe valide le logement (visite ou appel vidéo). |
| **Niveau 0 à 3** | 1 = identité, 2 = + titre ou mandat, 3 = + logement. |
| **Badges** | « Propriétaire vérifié », « Agence vérifiée », « Occupant vérifié ». |
| **Score sur 100** | Calculé par le serveur : identité 25, titre 25, logement 15, locations 10, avis 10, ancienneté 10, aucune annonce retirée 5. Pénalités pour les annonces retirées et les annulations. Il ne s’achète pas. |
| **Avis** | Seul le locataire d’une location conclue peut noter (1 à 5), une fois. |
| **Photos vérifiées** | Prises avec le bouton « Prendre » : date + GPS enregistrés, empreinte de l’image. Photo d’une autre annonce refusée. GPS exact jamais public. |
| **Statut en direct** | Disponible / En cours de réservation / Loué. |
| **Frais de visite** | Interdits. Signalement confirmé = annonce retirée + compte suspendu. |

---

## 5. Le centre de contrôle au quotidien

Connexion par e-mail et mot de passe. Les administrateurs s’ajoutent et se retirent dans l’onglet **Équipe**.

| Onglet | Votre routine |
|---|---|
| **Vue d’ensemble** | Le chiffre d’affaires (aujourd’hui, 7 jours, 30 jours, ce mois-ci, depuis le lancement), puis la priorité du jour et ce qui attend une action. |
| **Vérifications** | Valider ou refuser les pièces et titres **sous 24 h**. Toujours donner le motif d’un refus. |
| **Signalements** | Traiter d’abord les **« Frais de visite » (prioritaires)** : masquer l’annonce, rembourser, suspendre. |
| **Avis** | Masquer seulement l’injurieux, le hors-sujet ou les données personnelles. Une note basse argumentée reste. |
| **Annonces** | Marquer « Logement vérifié », prolonger, masquer, retirer. Le détail montre le score et les preuves des photos (avec carte). |
| **Utilisateurs** | Suspendre ou réactiver un compte. |
| **Paiements** | Suivre les encaissements SasPay, exporter en CSV, rembourser (depuis le tableau de bord SasPay, puis confirmer ici). |
| **Équipe** | Ajouter un administrateur (nom, e-mail, mot de passe temporaire) ou en retirer un. |
| **Journal** | Toutes les actions de l’équipe, exportables en CSV. |
| **Réglages** | Prix, contacts du service client, état des services. |

### Créer le premier administrateur (une seule fois)

Le centre de contrôle n’a encore aucun administrateur : le premier se crée dans Supabase, les suivants dans l’onglet **Équipe**.

1. Supabase → projet **cohabitt** → **Authentication → Users → Add user → Create new user** : adresse e-mail, mot de passe (10 caractères au moins), cocher **Auto Confirm User**.
2. Supabase → **SQL Editor**, exécuter (en remplaçant l’adresse et le nom) :
   ```sql
   insert into public.admins (email, name, initials)
   values ('prenom@cohabitt.com', 'Prénom Nom', 'PN');
   ```
3. Se connecter sur `connexion-admin.html` avec cette adresse et ce mot de passe.

---|---|
| **Vue d’ensemble** | Le point du jour : ce qui attend une action. |
| **Vérifications** | Valider ou refuser les pièces et titres **sous 24 h**. Toujours donner le motif d’un refus. |
| **Signalements** | Traiter d’abord les **« Frais de visite » (prioritaires)** : masquer l’annonce, rembourser, suspendre. |
| **Avis** | Masquer seulement l’injurieux, le hors-sujet ou les données personnelles. Une note basse argumentée reste. |
| **Annonces** | Marquer « Logement vérifié », prolonger, masquer, retirer. Le détail montre le score et les preuves des photos (avec carte). |
| **Utilisateurs** | Suspendre ou réactiver un compte. |
| **Paiements** | Rembourser (le remboursement part réellement sur Wave). |
| **Réglages** | Prix, contacts du service client. |

---

## 6. Comment c’est construit

```
Navigateur ──► Site statique (HTML/CSS/JS, hébergé sur Vercel)
                 │
                 ├──► Supabase (Paris) : base Postgres + fonctions SQL (RPC)
                 │        + stockage (photos publiques, justificatifs privés)
                 │        + Edge Functions : send-otp, wave-checkout, wave-webhook, verif-docs
                 │
                 ├──► Wave (paiement)            via wave-checkout / wave-webhook
                 ├──► WhatsApp (codes)           via send-otp
                 └──► Chaîne WhatsApp            via api/channel.js (Vercel) → pont ou Whapi
```

Principes à retenir :
- **Le navigateur ne décide de rien d’important.** Toute écriture passe par une fonction SQL `SECURITY DEFINER` qui vérifie la session (`p_session`). Les tables sont fermées au public (RLS).
- **Les montants sont fixés par le serveur**, jamais par le site.
- **Les fonctions d’administration** vérifient que l’e-mail connecté est dans `admins`.
- Une tâche planifiée (pg_cron, chaque nuit à 3 h) purge les justificatifs de plus de 30 jours.

---

## 7. Où se trouve quoi

| Fichier ou dossier | Rôle |
|---|---|
| `index.html`, `script.js`, `styles.css` | Le site public (accueil, fiches, publication, compte, paiement) |
| `admin.html`, `admin.js`, `admin.css`, `admin-auth.js`, `connexion-admin.html` | Le centre de contrôle et sa connexion |
| `guide.html`, `conditions.html`, `confidentialite.html`, `mentions-legales.html` | Guide utilisateur et pages légales |
| `assets/icons.js` | Les icônes utilisées (sous-ensemble de Lucide : ajouter ici toute nouvelle icône) |
| `api/channel.js` | Publication automatique dans la chaîne WhatsApp (fonction Vercel) |
| `supabase/migrations/` | Toute la base, dans l’ordre chronologique |
| `supabase/functions/` | Les Edge Functions (OTP, Wave, justificatifs) |
| `whatsapp-bridge/` | Pont auto-hébergé vers la chaîne WhatsApp |
| `PAIEMENT-WAVE.md`, `CODE-WHATSAPP.md`, `CHAINE-WHATSAPP.md` | Mise en service de Wave, des codes WhatsApp et de la chaîne |

---

## 8. Travailler sur le projet

1. **Voir le site en local** : `py -3 -m http.server 5173` puis http://localhost:5173 (le site local utilise la vraie base).
2. **Après chaque modification de CSS ou JS**, augmenter le numéro de version dans les `<link>`/`<script>` (`styles.css?v=…`, `script.js?v=…`), sinon les visiteurs gardent l’ancienne version.
3. **Une nouvelle table ou fonction** : l’écrire dans un nouveau fichier `supabase/migrations/AAAAMMJJx_nom.sql`, l’appliquer, puis :
   - fermer l’accès direct (RLS) et passer par des fonctions ;
   - la table `listings` accorde ses colonnes **une par une** au public : `grant select (colonne)` pour toute nouvelle colonne lue par le site.
4. **Mettre en ligne** = pousser sur `main` : Vercel déploie tout seul en moins d’une minute.
5. **Tester** avec des comptes de test (`07999900xx`) et les supprimer ensuite.

---

## 9. Les règles d’or

1. **Aucun secret dans le code ni dans le dépôt** (clés Wave, WhatsApp, Whapi, pont). Ils vont dans les secrets Supabase ou Vercel. La seule clé autorisée dans le site est la clé *publique* Supabase.
2. **Ne jamais publier `ACCES-ADMIN-DEMO.md`** ni écrire un mot de passe dans un message.
3. **Les données des vrais utilisateurs ne se suppriment pas** pour un test.
4. **Ne jamais promettre ce que le site ne fait pas** : Cohabitt n’intervient pas dans les paiements entre utilisateurs, et l’accord en ligne ne remplace pas le bail.
5. **Toute nouvelle règle** (prix, vérification, donnée collectée) se répercute dans `guide.html`, `conditions.html` et `confidentialite.html`.
6. **Changement visible de l’accueil ou de « Mon compte »** : demander d’abord au responsable du projet.

---

## 10. Les mots à connaître

| Mot | Sens |
|---|---|
| **Annonceur** | Celui qui publie (propriétaire, agence, occupant) |
| **Débloquer un contact** | Payer pour obtenir le WhatsApp d’un annonceur |
| **Crédit** | Une annonce ou un contact payé, pas encore utilisé |
| **Accord** | Récapitulatif de location accepté en ligne par chaque partie |
| **Session** | Connexion d’un utilisateur, ouverte par le code WhatsApp (30 jours) |

*Une question ? Commencez par ce guide, puis les fichiers `.md` du dépôt, puis demandez à l’équipe.*
