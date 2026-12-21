// Cohabitt — diffusion des annonces dans la chaîne WhatsApp (Supabase Edge Function « channel-broadcast »)
//
// Réservée aux administrateurs (jeton de session du centre de contrôle vérifié ici).
//   GET                                   → { configured }  (secrets Whapi présents)
//   POST { action: 'broadcast', ids? }    → publie les annonces en ligne pas encore diffusées
//        (ou celles de la liste ids), 10 au plus, puis enregistre listings.channel_at.
//   POST { action: 'preview', ids? }      → les messages prêts à publier (publication manuelle)
//   POST { action: 'mark', ids }          → note comme diffusées des annonces publiées à la main
//
// Le texte de chaque message est construit ici à partir de la base : rien n'est repris du navigateur.
// Meta n'a pas d'API officielle pour les chaînes : la publication passe par Whapi.Cloud
// (numéro WhatsApp administrateur de la chaîne).
//
// Secrets (Supabase → Edge Functions → Secrets) — jamais dans le site :
//   WHAPI_TOKEN        jeton d'accès Whapi.Cloud
//   WHAPI_CHANNEL_ID   identifiant de la chaîne, au format 1203630…@newsletter
//   SITE_URL           facultatif ; adresse publique du site (défaut : https://moncolloc.vercel.app)
import { createClient } from 'npm:@supabase/supabase-js@2';

const env = (k: string) => Deno.env.get(k) || '';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'apikey, content-type, authorization, x-client-info',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const configured = () => !!(env('WHAPI_TOKEN') && env('WHAPI_CHANNEL_ID'));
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

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method === 'GET') return json({ configured: configured() });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);

  const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
  const jwt = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const { data: u } = await db.auth.getUser(jwt);
  const me = (u?.user?.email || '').toLowerCase();
  if (!me) return json({ error: 'forbidden' }, 401);
  const { data: adm } = await db.from('admins').select('email').eq('email', me).maybeSingle();
  if (!adm) return json({ error: 'forbidden' }, 403);

  const b = await req.json().catch(() => ({}));
  if (!['broadcast', 'preview', 'mark'].includes(b.action)) return json({ error: 'action' }, 400);
  if (b.action === 'broadcast' && !configured()) return json({ error: 'not_configured' }, 503);

  let q = db.from('listings').select('id, kind, title, ville, commune, quartier, data')
    .eq('status', 'published').eq('demo', false).gt('until', new Date().toISOString());
  const ids = Array.isArray(b.ids) ? b.ids.map((x: unknown) => String(x)).slice(0, 10) : null;
  q = ids && ids.length ? q.in('id', ids) : q.is('channel_at', null);
  const { data: rows, error } = await q.order('created_at', { ascending: true }).limit(10);
  if (error) return json({ error: 'server' }, 500);
  const site = (env('SITE_URL') || 'https://moncolloc.vercel.app').replace(/\/+$/, '');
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
    try {
      const r = await fetch('https://gate.whapi.cloud/messages/text', {
        method: 'POST',
        headers: { Authorization: `Bearer ${env('WHAPI_TOKEN')}`, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ to: env('WHAPI_CHANNEL_ID'), body: message(l, site) }),
        signal: AbortSignal.timeout(10000),
      });
      if (!r.ok) { failed++; console.error('Whapi', r.status, l.id); continue; }
      await db.from('listings').update({ channel_at: new Date().toISOString() }).eq('id', l.id);
      sent++;
    } catch (e) { failed++; console.error('diffusion impossible', l.id, String(e)); }
    await new Promise(r => setTimeout(r, 1200));   // espacement entre deux messages
  }
  await db.from('admin_log').insert({ text: `Chaîne WhatsApp : ${sent} annonce${sent > 1 ? 's' : ''} diffusée${sent > 1 ? 's' : ''}${failed ? `, ${failed} échec${failed > 1 ? 's' : ''}` : ''}`, email: me }).then(() => {}, () => {});
  return json({ ok: true, sent, failed });
});
