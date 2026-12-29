// Cohabitt — notification sur l'écran du téléphone (Supabase Edge Function « push-notify », Web Push)
//
//   GET                → { publicKey } : clé publique à donner au navigateur pour s'abonner
//   POST { id }        → appelé par la base (déclencheur notif_push) quand un rappel est créé.
//        Le texte et le destinataire sont relus dans la base : un appel extérieur ne peut ni les
//        choisir, ni faire renvoyer un message déjà parti (push_at).
//
// Aucun secret à configurer : la paire de clés (VAPID) est créée au premier appel et gardée dans
// public.push_keys, lisible uniquement avec la clé de service. Chiffrement : voir webpush.js.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { encrypt, newKeys, PUSH_HOST, vapid } from './webpush.js';

const env = (k: string) => Deno.env.get(k) || '';
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'apikey, content-type, authorization, x-client-info' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const KINDS = new Set(['profile_todo']);
const LINKS: Record<string, string> = { 'account:todo': '/?compte=profil' };

const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
async function keys() {
  const read = async () => (await db.from('push_keys').select('public_key, private_jwk').eq('id', 1).maybeSingle()).data;
  let k = await read();
  if (!k) {
    const n = await newKeys();
    await db.from('push_keys').insert({ id: 1, public_key: n.publicKey, private_jwk: n.jwk });   // en cas d'appels simultanés, la première paire gagne
    k = await read();
  }
  if (!k) throw new Error('clés indisponibles');
  return k as { public_key: string; private_jwk: JsonWebKey };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method === 'GET') {
    try { return json({ publicKey: (await keys()).public_key }); } catch (e) { console.error(String(e)); return json({ error: 'server' }, 500); }
  }
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const { id } = await req.json().catch(() => ({}));
  if (!/^[0-9a-f-]{36}$/i.test(String(id || ''))) return json({ error: 'bad_id' }, 400);

  const { data: n } = await db.from('notifications').select('id, tel, kind, title, body, link, created_at, read_at, push_at').eq('id', id).maybeSingle();
  if (!n || n.push_at || n.read_at || !KINDS.has(n.kind) || Date.now() - Date.parse(n.created_at) > 15 * 60e3) return json({ ok: false, error: 'skip' });
  // Réserve l'envoi : deux appels simultanés ne partent pas deux fois
  const { data: claimed } = await db.from('notifications').update({ push_at: new Date().toISOString() }).eq('id', id).is('push_at', null).select('id');
  if (!claimed || !claimed.length) return json({ ok: false, error: 'skip' });

  const { data: subs } = await db.from('push_subs').select('endpoint, p256dh, auth').eq('tel', n.tel);
  const k = await keys();
  const payload = new TextEncoder().encode(JSON.stringify({ title: n.title, body: n.body || '', url: LINKS[n.link] || '/', tag: n.kind }));
  let sent = 0;
  await Promise.all((subs || []).map(async (s) => {
    try {
      if (!PUSH_HOST.test(s.endpoint)) return;
      const r = await fetch(s.endpoint, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
        headers: { Authorization: await vapid(s.endpoint, k.public_key, k.private_jwk), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'normal' },
        body: await encrypt(payload, s.p256dh, s.auth),
      });
      if (r.ok) sent++;
      else if (r.status === 404 || r.status === 410) await db.from('push_subs').delete().eq('endpoint', s.endpoint);   // application désinstallée ou autorisation retirée
      else console.error('push refusé', r.status, (await r.text()).slice(0, 200));
    } catch (e) { console.error('push impossible', String(e)); }
  }));
  return json({ ok: true, sent });
});
