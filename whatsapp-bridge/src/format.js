// Mise en forme du message publié dans la chaîne.
// Modifiez librement ce fichier pour changer le rendu des annonces.
import { config } from './config.js';

const pick = (o, ...keys) => keys.map((k) => o?.[k]).find((v) => v !== undefined && v !== null && v !== '');

const formatPrice = (p, devise) => {
  if (p === undefined) return null;
  const n = Number(String(p).replace(/[\s,]/g, ''));
  const txt = Number.isFinite(n) ? n.toLocaleString('fr-FR').replace(/ /g, ' ') : String(p);
  return `${txt} ${devise || config.currency}`.trim();
};

const truncate = (s, max) => (s && s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);

/** Normalise le JSON reçu (clés FR ou EN acceptées). */
export function normalize(body) {
  const images = pick(body, 'images', 'photos');
  return {
    id: pick(body, 'id', 'annonce_id', 'listing_id'),
    titre: pick(body, 'titre', 'title'),
    description: pick(body, 'description', 'desc'),
    prix: pick(body, 'prix', 'price', 'loyer'),
    devise: pick(body, 'devise', 'currency'),
    ville: pick(body, 'ville', 'city'),
    quartier: pick(body, 'quartier', 'district', 'commune'),
    categorie: pick(body, 'categorie', 'category', 'type'),
    url: pick(body, 'url', 'lien', 'link'),
    image: pick(body, 'image', 'image_url', 'photo') || (Array.isArray(images) ? images[0] : undefined),
    // Texte déjà rédigé par le site : publié tel quel (c'est le cas pour Cohabitt, via api/channel.js)
    message: typeof body.message === 'string' ? body.message.slice(0, 4000) : undefined,
  };
}

/** Construit la légende WhatsApp (gras = *texte*). */
export function buildCaption(a) {
  if (a.message) return a.message;
  const lieu = [a.quartier, a.ville].filter(Boolean).join(', ');
  const lines = [
    `🆕 *${a.titre}*`,
    a.categorie && `🏷️ ${a.categorie}`,
    a.prix !== undefined && `💰 ${formatPrice(a.prix, a.devise)}`,
    lieu && `📍 ${lieu}`,
    '',
    truncate(a.description, 600),
    '',
    a.url && `👉 Voir l'annonce : ${a.url}`,
    config.siteName && `_${config.siteName}_`,
  ];
  return lines.filter((l) => l !== undefined && l !== null && l !== false).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
