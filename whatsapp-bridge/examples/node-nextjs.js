// Node.js / Next.js / Express : à appeler juste après l'enregistrement d'une annonce.
import crypto from 'node:crypto';

export async function notifyWhatsAppChannel(annonce) {
  const body = JSON.stringify({
    id: annonce.id,
    titre: annonce.titre,
    description: annonce.description,
    prix: annonce.prix,
    ville: annonce.ville,
    quartier: annonce.quartier,
    categorie: annonce.categorie,
    url: `https://votre-saas.com/annonces/${annonce.slug ?? annonce.id}`,
    image: annonce.photos?.[0], // URL publique de la 1re photo
  });
  const signature = 'sha256=' + crypto.createHmac('sha256', process.env.WA_BRIDGE_SECRET).update(body).digest('hex');

  try {
    await fetch(`${process.env.WA_BRIDGE_URL}/webhook/annonce`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Signature': signature },
      body,
      signal: AbortSignal.timeout(5000),
    });
  } catch (err) {
    // Ne jamais bloquer la création de l'annonce si le pont est indisponible
    console.error('Pont WhatsApp injoignable :', err.message);
  }
}
