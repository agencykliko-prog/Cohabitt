# DELETE PF — éléments obsolètes (lancement de Cohabitt, décembre 2026)

Rien ici n'est utilisé par le site ni par le centre de contrôle. Ce dossier n'est **pas publié**
(exclu dans `.vercelignore`). Il peut être supprimé définitivement après vérification.

| Élément | Pourquoi il n'est plus utile |
|---|---|
| `api/channel.js` | Ancienne publication automatique dans la chaîne WhatsApp depuis le navigateur des visiteurs. Ouverte à tous (risque de spam) : remplacée par la diffusion en 1 clic du centre de contrôle (fonction Supabase `channel-broadcast`, réservée aux administrateurs). |
| `package.json` | Ne servait qu'à `api/channel.js`. |
| `whatsapp-bridge/` | Pont WhatsApp auto-hébergé (codes et chaîne). Les codes de confirmation s'affichent à l'écran et la chaîne passe par Whapi.Cloud. |
| `CHAINE-WHATSAPP.md` | Documentation de l'ancienne publication automatique. |
| `PAIEMENT-WAVE.md` | Documentation de l'intégration Wave directe : les paiements passent par SasPay (voir `PAIEMENT-SASPAY.md`). |
| `assets/cohabitt-mark.*` | Marque du logo jamais utilisée par les pages. |

Les anciennes images `coloc-*`, `logo.png`, `logo-light.png` et `mark.png` (ancienne identité « Coloc »)
avaient déjà été supprimées du dossier `assets/` et ne sont plus référencées.
