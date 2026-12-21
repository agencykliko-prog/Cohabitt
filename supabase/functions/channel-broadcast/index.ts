// Cohabitt — diffusion des annonces dans la chaîne WhatsApp (Supabase Edge Function « channel-broadcast »)
//
//   GET                                   → { configured, provider }
//   POST { action: 'auto', id? }          → AUTOMATIQUE, sans connexion : appelé par la base à chaque
//        annonce publiée (déclencheur listings_channel_auto) et toutes les 10 min (filet de sécurité).
//        Ne publie que des annonces en ligne pas encore diffusées : aucun appel ne peut publier autre chose.
//   Réservées aux administrateurs (jeton de session du centre de contrôle vérifié ici) :
//   POST { action: 'broadcast', ids? }    → publie les annonces en ligne pas encore diffusées
//        (ou celles de la liste ids), 10 au plus, puis enregistre listings.channel_at.
//   POST { action: 'preview', ids? }      → les messages prêts à publier (publication manuelle)
//   POST { action: 'mark', ids }          → note comme diffusées des annonces publiées à la main
//
// Le texte de chaque message est construit ici à partir de la base : rien n'est repris du navigateur.
// Chaque annonce est « réservée » (channel_at) avant l'envoi : deux appels simultanés ne la publient
// jamais deux fois ; en cas d'échec la réservation est annulée et l'annonce repart au passage suivant.
//
// Envoi, par ordre de préférence (Meta n'a pas d'API officielle pour les chaînes) :
//   1. Pont WhatsApp auto-hébergé (dossier whatsapp-bridge/, gratuit, sans intermédiaire) :
//        WA_BRIDGE_URL      adresse du pont, ex. https://wa.cohabitt.ci
//        WA_BRIDGE_SECRET   la valeur WEBHOOK_SECRET du pont
//   2. Whapi.Cloud (service payant), seulement si le pont n'est pas configuré :
//        WHAPI_TOKEN, WHAPI_CHANNEL_ID
//   SITE_URL   facultatif ; adresse publique du site (défaut : https://cohabitt.com)
// Secrets : Supabase → Edge Functions → Secrets — jamais dans le site.
import { createClient } from 'npm:@supabase/supabase-js@2';

const env = (k: string) => Deno.env.get(k) || '';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'apikey, content-type, authorization, x-client-info',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const hasBridge = () => !!(env('WA_BRIDGE_URL') && env('WA_BRIDGE_SECRET'));
const hasWhapi = () => !!(env('WHAPI_TOKEN') && env('WHAPI_CHANNEL_ID'));
const provider = () => hasBridge() ? 'bridge' : hasWhapi() ? 'whapi' : null;
const configured = () => provider() !== null;
const clean = (v: unknown, max = 80) => String(v ?? '').replace(/[\u0000-\u001f*_~`]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const money = (n: unknown) => new Intl.NumberFormat('fr-FR').format(Math.max(0, Math.round(Number(n) || 0))).replace(/\u202f|\u00a0/g, ' ');

type Row = { id: string; kind: string; title: string; ville: string; commune: string | null; quartier: string | null; data: Record<string, unknown> };
function message(l: Row, site: string) {
  const d = l.data || {};
  const lieu = [clean(l.quartier, 40), clean(l.commune, 30), clean(l.ville, 30)].filter(Boolean).join(', ');
  const occupants = Number(d.occupants) || 1, chambres = Number(d.chambres) || 1;
  const head = l.kind === 'recherche'
    ? `🤝 Cherche ${Math.min(9, Math.max(1, Number(d.besoin) || 1))} colocataire${Number(d.besoin) > 1 ? 's' : ''}`
    : l.kind === 'location' ? `🏠 ${clean(d.type, 30) || 'Logement'} à louer` : '🏠 Place en colocation';
  const prix = l.kind === 'recherche' ? `budget ${money(d.budget)} F / pers.`
    : l.kind === 'location' ? (d.coloc ? `${money(Number(d.loyer) / occupants)} F / pers. / mois` : `${money(d.loyer)} F / mois`)
    : `${money(Number(d.loyer) / chambres)} F / pers. / mois`;
  return `${head}\n*${clean(l.title, 70)}*\n📍 ${lieu} · ${prix}\n👉 ${site}/#${encodeURIComponent(clean(l.id, 40))}`;
}
// Première photo publique de l'annonce (stockage Supabase uniquement), pour un message photo + légende
function photoOf(l: Row): string | null {
  const photos = Array.isArray(l.data?.photos) ? l.data.photos as Array<Record<string, unknown>> : [];
  const src = String(photos[0]?.src || '');
  return src.startsWith(`${env('SUPABASE_URL')}/storage/v1/object/public/`) ? src : null;
}

async function hmacHex(secret: string, body: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body));
  return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// Envoie une annonce ; lève une erreur si le fournisseur refuse
async function send(l: Row, site: string) {
  const text = message(l, site);
  if (hasBridge()) {
    // Le pont met l'annonce en file, la publie (photo + légende), réessaie en cas d'échec et ignore les doublons
    const body = JSON.stringify({ id: l.id, titre: clean(l.title, 70), message: text, image: photoOf(l) });
    const r = await fetch(`${env('WA_BRIDGE_URL').replace(/\/+$/, '')}/webhook/annonce`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Signature': 'sha256=' + await hmacHex(env('WA_BRIDGE_SECRET'), body) },
      body,
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) throw new Error(`pont ${r.status}`);
    return;
  }
  const r = await fetch('https://gate.whapi.cloud/messages/text', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env('WHAPI_TOKEN')}`, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ to: env('WHAPI_CHANNEL_ID'), body: text }),
    signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) throw new Error(`Whapi ${r.status}`);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method === 'GET') return json({ configured: configured(), provider: provider() });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);

  const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
  const b = await req.json().catch(() => ({}));
  if (!['auto', 'broadcast', 'preview', 'mark'].includes(b.action)) return json({ error: 'action' }, 400);

  // Les actions manuelles sont réservées aux administrateurs ; « auto » ne publie que ce qui doit l'être
  let me = 'automatique';
  if (b.action !== 'auto') {
    const jwt = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    const { data: u } = await db.auth.getUser(jwt);
    me = (u?.user?.email || '').toLowerCase();
    if (!me) return json({ error: 'forbidden' }, 401);
    const { data: adm } = await db.from('admins').select('email').eq('email', me).maybeSingle();
    if (!adm) return json({ error: 'forbidden' }, 403);
  }
  if ((b.action === 'broadcast' || b.action === 'auto') && !configured()) return json({ ok: false, error: 'not_configured' }, b.action === 'auto' ? 200 : 503);

  let q = db.from('listings').select('id, kind, title, ville, commune, quartier, data')
    .eq('status', 'published').eq('demo', false).gt('until', new Date().toISOString());
  const ids = b.action === 'auto'
    ? (b.id ? [String(b.id)] : null)
    : Array.isArray(b.ids) ? b.ids.map((x: unknown) => String(x)).slice(0, 10) : null;
  // « auto » ne reprend jamais une annonce déjà diffusée, même si son identifiant est donné
  q = ids && ids.length ? q.in('id', ids) : q;
  if (b.action === 'auto' || !(ids && ids.length)) q = q.is('channel_at', null);
  const { data: rows, error } = await q.order('created_at', { ascending: true }).limit(10);
  if (error) return json({ error: 'server' }, 500);
  const site = (env('SITE_URL') || 'https://cohabitt.com').replace(/\/+$/, '');
  if (b.action === 'preview') return json({ ok: true, configured: configured(), items: (rows as Row[] || []).map(l => ({ id: l.id, title: l.title, text: message(l, site) })) });
  if (b.action === 'mark') {
    if (!ids || !ids.length || !rows || !rows.length) return json({ ok: true, marked: 0 });
    await db.from('listings').update({ channel_at: new Date().toISOString() }).in('id', rows.map(r => r.id));
    await db.from('admin_log').insert({ text: `Chaîne WhatsApp : ${rows.length} annonce${rows.length > 1 ? 's' : ''} publiée${rows.length > 1 ? 's' : ''} à la main`, email: me }).then(() => {}, () => {});
    return json({ ok: true, marked: rows.length });
  }
  if (!rows || !rows.length) return json({ ok: true, sent: 0, failed: 0 });

  let sent = 0, failed = 0;
  for (const l of rows as Row[]) {
    // Réservation : seul l'appel qui pose channel_at envoie l'annonce
    const stamp = new Date().toISOString();
    let claim = db.from('listings').update({ channel_at: stamp }).eq('id', l.id);
    if (b.action === 'auto' || !(ids && ids.length)) claim = claim.is('channel_at', null);
    const { data: got } = await claim.select('id');
    if (!got || !got.length) continue;
    try {
      await send(l, site);
      sent++;
    } catch (e) {
      failed++;
      console.error('diffusion impossible', l.id, String(e));
      await db.from('listings').update({ channel_at: null }).eq('id', l.id).eq('channel_at', stamp);
    }
    if (!hasBridge()) await new Promise(r => setTimeout(r, 1200));   // le pont espace lui-même les messages
  }
  if (sent || failed) {
    await db.from('admin_log').insert({ text: `Chaîne WhatsApp${b.action === 'auto' ? ' (automatique)' : ''} : ${sent} annonce${sent > 1 ? 's' : ''} diffusée${sent > 1 ? 's' : ''}${failed ? `, ${failed} échec${failed > 1 ? 's' : ''}` : ''}`, email: me }).then(() => {}, () => {});
  }
  return json({ ok: true, provider: provider(), sent, failed });
});
