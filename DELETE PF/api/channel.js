/* ==========================================================
   Cohabitt — Publication automatique dans la chaîne WhatsApp
   Fonction serveur (Vercel). Le site l'appelle dès qu'une annonce est publiée ;
   elle rédige le message et le publie dans la chaîne.

   Deux façons de publier (voir CHAINE-WHATSAPP.md). Le pont est utilisé en priorité
   s'il est configuré, sinon Whapi.Cloud.

   Variables d'environnement à définir dans Vercel (Settings → Environment Variables) :
     SITE_URL          adresse publique du site, ex. https://cohabitt.vercel.app
     Option A — pont auto-hébergé, gratuit (dossier whatsapp-bridge/) :
       WA_BRIDGE_URL     adresse du pont, ex. https://wa.cohabitt.ci
       WA_BRIDGE_SECRET  même valeur que WEBHOOK_SECRET dans le pont (secret)
     Option B — Whapi.Cloud, service payant :
       WHAPI_TOKEN       jeton d'accès Whapi.Cloud (secret : jamais dans le site)
       WHAPI_CHANNEL_ID  identifiant de la chaîne, au format 1203630…@newsletter

   Meta ne propose pas d'API officielle pour les chaînes : les deux options passent par
   un numéro WhatsApp connecté (administrateur de la chaîne). Utiliser un numéro
   dédié à Cohabitt.
   ========================================================== */

import crypto from 'node:crypto';

const WHAPI_URL = 'https://gate.whapi.cloud/messages/text';
const recent = new Map();          // anti-doublon et limite de débit (au mieux, par instance)
const LIMIT_PER_HOUR = 20;

const clean = (v, max = 80) => String(v ?? '').replace(/[\u0000-\u001f*_~`]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const money = n => new Intl.NumberFormat('fr-FR').format(Math.max(0, Math.round(Number(n) || 0))).replace(/ | /g, ' ');

function message(l, site) {
  const lieu = [clean(l.quartier, 40), clean(l.commune, 30), clean(l.ville, 30)].filter(Boolean).join(', ');
  const kind = l.kind === 'recherche' ? 'recherche' : l.kind === 'location' ? 'location' : 'coloc';
  const head = kind === 'recherche'
    ? `🤝 Cherche ${Math.min(9, Math.max(1, Number(l.besoin) || 1))} colocataire${Number(l.besoin) > 1 ? 's' : ''}`
    : kind === 'location' ? `🏠 ${clean(l.typeTxt || l.type, 30) || 'Logement'} à louer` : '🏠 Place en colocation';
  const prix = kind === 'recherche' ? `budget ${money(l.budget)} F / pers.`
    : kind === 'location' ? `${money(l.loyer)} F / mois` : `${money(l.per)} F / pers. / mois`;
  const link = `${site.replace(/\/+$/, '')}/#${encodeURIComponent(clean(l.id, 40))}`;
  return `${head}\n*${clean(l.title, 70)}*\n📍 ${lieu} · ${prix}\n👉 ${link}`;
}

export default async function handler(req, res) {
  const site = process.env.SITE_URL || '';
  const origin = req.headers.origin || '';
  res.setHeader('Access-Control-Allow-Origin', site || origin || '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST uniquement' });
  if (site && origin && origin !== new URL(site).origin) return res.status(403).json({ ok: false, error: 'Origine refusée' });

  const { WHAPI_TOKEN, WHAPI_CHANNEL_ID, WA_BRIDGE_URL, WA_BRIDGE_SECRET } = process.env;
  const useBridge = Boolean(WA_BRIDGE_URL && WA_BRIDGE_SECRET);
  if (!useBridge && (!WHAPI_TOKEN || !WHAPI_CHANNEL_ID)) return res.status(503).json({ ok: false, error: 'Chaîne non configurée' });

  const l = (req.body && req.body.listing) || {};
  if (!l.id || !l.title || !(l.ville || l.commune)) return res.status(400).json({ ok: false, error: 'Annonce incomplète' });

  // anti-doublon (même annonce envoyée deux fois) et limite de débit par adresse IP
  const now = Date.now();
  for (const [k, t] of recent) if (now - t > 36e5) recent.delete(k);
  if (recent.has('id:' + l.id)) return res.status(200).json({ ok: true, duplicate: true });
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'ip';
  const hits = [...recent.keys()].filter(k => k.startsWith(`ip:${ip}:`)).length;
  if (hits >= LIMIT_PER_HOUR) return res.status(429).json({ ok: false, error: 'Trop de publications, réessayez plus tard' });

  const body = message(l, site || origin || 'https://cohabitt.ci');
  try {
    if (useBridge) {
      // Le pont met l'annonce en file d'attente, la publie, et ignore les doublons (même id).
      const payload = JSON.stringify({ id: String(l.id), titre: clean(l.title, 70), message: body });
      const r = await fetch(`${WA_BRIDGE_URL.replace(/\/+$/, '')}/webhook/annonce`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Signature': 'sha256=' + crypto.createHmac('sha256', WA_BRIDGE_SECRET).update(payload).digest('hex'),
        },
        body: payload,
        signal: AbortSignal.timeout(8000),
      });
      if (!r.ok) return res.status(502).json({ ok: false, error: `Pont ${r.status}` });
      recent.set('id:' + l.id, now);
      recent.set(`ip:${ip}:${now}`, now);
      return res.status(200).json({ ok: true });
    }
    const r = await fetch(WHAPI_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${WHAPI_TOKEN}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ to: WHAPI_CHANNEL_ID, body }),
    });
    if (!r.ok) return res.status(502).json({ ok: false, error: `Whapi ${r.status}` });
    recent.set('id:' + l.id, now);
    recent.set(`ip:${ip}:${now}`, now);
    return res.status(200).json({ ok: true });
  } catch (e) {
    return res.status(502).json({ ok: false, error: 'Service WhatsApp injoignable' });
  }
}
