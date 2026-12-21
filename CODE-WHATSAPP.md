# Code de vérification WhatsApp — mise en service

## Comment ça marche
1. Le visiteur saisit son numéro → le site appelle la fonction Supabase **`send-otp`**.
2. `send-otp` génère un code à 6 chiffres, enregistre seulement son empreinte, et l'envoie par WhatsApp.
3. Le visiteur tape le code → la base le vérifie (`otp_check`) et ouvre une **session de 30 jours**.
4. Acheter, publier, débloquer un contact : chaque action exige cette session.
   Connaître un numéro ne suffit plus pour utiliser ses crédits.

Limites : 1 code par minute et 5 par heure pour un numéro, 15 par heure par adresse IP,
code valable 10 minutes, 5 essais, utilisable une seule fois.

**Tant qu'aucun fournisseur n'est configuré, `send-otp` est en mode démonstration** : le code
s'affiche à l'écran (comme avant). Dès qu'une option ci-dessous est configurée, le code part
par WhatsApp et n'apparaît plus à l'écran.

Les secrets se règlent dans : https://supabase.com/dashboard → projet **cohabitt** →
**Edge Functions → Secrets** (aucun redéploiement nécessaire).

---

## Option A — API officielle WhatsApp (Meta), recommandée
Officielle et sans risque de blocage du numéro. Payante à l'envoi (message « authentification »,
quelques francs CFA par code ; voir la grille tarifaire Meta pour la Côte d'Ivoire).

1. **Compte Meta Business** : https://business.facebook.com → créer l'entreprise Cohabitt.
2. **Application** : https://developers.facebook.com → *Créer une app* → type **Entreprise** →
   ajouter le produit **WhatsApp**.
3. **Numéro d'envoi** : WhatsApp → *Configuration de l'API* → ajouter un numéro dédié à Cohabitt
   (il ne doit pas être déjà utilisé dans l'application WhatsApp) et le vérifier par SMS.
   Noter l'**ID du numéro de téléphone** (Phone number ID).
4. **Modèle de message** : WhatsApp Manager → *Modèles de messages* → *Créer* →
   catégorie **Authentification**, nom `cohabitt_code`, langue **Français**,
   bouton **Copier le code**. Attendre l'approbation (souvent quelques minutes).
5. **Jeton permanent** : Paramètres de l'entreprise → *Utilisateurs système* → créer un
   utilisateur système (Admin) → *Générer un jeton* pour l'app, avec les permissions
   `whatsapp_business_messaging` et `whatsapp_business_management`.
6. **Moyen de paiement** : WhatsApp Manager → *Paramètres de paiement* → ajouter une carte.
7. **Secrets Supabase** :
   | Nom | Valeur |
   |---|---|
   | `WHATSAPP_TOKEN` | le jeton permanent (étape 5) |
   | `WHATSAPP_PHONE_ID` | l'ID du numéro (étape 3) |
   | `WHATSAPP_TEMPLATE` | `cohabitt_code` |
   | `WHATSAPP_LANG` | `fr` |
   | `OTP_DEMO` | `off` (interdit le mode démonstration) |

## Option B — Pont WhatsApp auto-hébergé (gratuit)
Utilise le pont déjà prévu pour la chaîne (`whatsapp-bridge/`, route `/webhook/otp`).
Non officiel : WhatsApp peut restreindre un numéro qui envoie beaucoup de messages à des
inconnus. À réserver au lancement, avec un **numéro dédié**, jamais un numéro personnel.

1. Héberger et relier le pont (voir `CHAINE-WHATSAPP.md`, option A, étapes 1 et 2).
2. **Secrets Supabase** :
   | Nom | Valeur |
   |---|---|
   | `WA_BRIDGE_URL` | adresse du pont, ex. `https://wa.cohabitt.com` |
   | `WA_BRIDGE_SECRET` | la valeur `WEBHOOK_SECRET` du pont |
   | `OTP_DEMO` | `off` |

Si les deux options sont configurées, l'API officielle (A) est utilisée.

## Vérifier
S'inscrire sur le site avec son propre numéro : le code doit arriver sur WhatsApp et ne plus
s'afficher à l'écran. En cas d'échec, le site affiche « Envoi du code impossible » et le détail
est dans Supabase → Edge Functions → send-otp → **Logs**.
