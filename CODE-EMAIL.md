# Code de confirmation par e-mail — mise en service

À l'inscription et à la connexion, la fonction Supabase **`send-otp`** envoie un code de 6 caractères
à l'adresse e-mail saisie. Il est valable 10 minutes, 3 essais, une seule utilisation.
Limites : 1 code par minute et 5 par heure pour un numéro, 15 par heure par adresse IP.

## Réglages
1. **Hostinger → E-mails → cohabitt.com** : créer la boîte `noreply@cohabitt.com`.
2. **Supabase → projet cohabitt → Edge Functions → Secrets** :

   | Nom | Valeur |
   |---|---|
   | `SMTP_USER` | `noreply@cohabitt.com` |
   | `SMTP_PASS` | le mot de passe de cette boîte |

   Facultatif : `SMTP_HOST` (défaut `smtp.hostinger.com`), `SMTP_REPLY_TO` (défaut `support@cohabitt.com`).
3. Déployer la fonction `send-otp`, puis mettre le site en ligne.
4. **Seulement ensuite**, quand un vrai code est bien arrivé par e-mail, ajouter le secret `OTP_DEMO` = `off` :
   le code ne pourra plus jamais s'afficher à l'écran. Ajouté avant l'étape 3, il bloquerait les inscriptions.

L'e-mail est prioritaire sur WhatsApp si les deux sont configurés. Ne jamais écrire le mot de passe
dans un fichier du projet.

## Vérifier
S'inscrire avec sa propre adresse : le code arrive par e-mail et ne s'affiche plus à l'écran.
Centre de contrôle → services : « Envoyé par e-mail depuis cohabitt.com ».
En cas d'échec : Supabase → Edge Functions → send-otp → **Logs** (`535` = mot de passe refusé).

Un ancien compte sans e-mail ne peut pas se connecter seul : l'équipe ajoute d'abord son adresse.
