// Cohabitt — envoi d'une notification du site par WhatsApp (Supabase Edge Function « wa-notify »)
//
// Appelée par la base (déclencheur notif_whatsapp) avec { id } d'une notification qui vient d'être créée.
// La fonction relit la notification dans la base, vérifie qu'elle est récente, d'un type autorisé et
// pas encore envoyée, puis l'envoie au numéro WhatsApp de son destinataire et note wa_at.
// Rien n'est repris de l'appel à part l'identifiant : un appel extérieur ne peut ni choisir le texte
// ni le destinataire, ni faire renvoyer un message déjà parti.
//
// Secrets (Supabase → Edge Functions → Secrets), les mêmes que pour la chaîne :
//   WHAPI_TOKEN   jeton d'accès Whapi.Cloud (numéro WhatsApp de Cohabitt connecté à Whapi)
//   SITE_URL      facultatif ; adresse publique du site (défaut : https://cohabitt.com)
import { createClient } from 'npm:@supabase/supabase-js@2';

const env = (k: string) => Deno.env.get(k) || '';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const KINDS = new Set(['verify_docs', 'profile_todo']);
const LINKS: Record<string, string> = { 'account:verif': '/?compte=verifications', 'account:todo': '/?compte=profil' };

Deno.serve(async (req) => {
  if (req.method === 'GET') return json({ configured: !!env('WHAPI_TOKEN') });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const { id } = await req.json().catch(() => ({}));
  if (!/^[0-9a-f-]{36}$/i.test(String(id || ''))) return json({ error: 'bad_id' }, 400);
  if (!env('WHAPI_TOKEN')) return json({ ok: false, error: 'not_configured' });

  const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
  const { data: n } = await db.from('notifications').select('id, tel, kind, title, body, link, created_at, wa_at').eq('id', id).maybeSingle();
  if (!n || n.wa_at || !KINDS.has(n.kind) || Date.now() - Date.parse(n.created_at) > 15 * 60e3) return json({ ok: false, error: 'skip' });
  if (!/^0[0-9]{9}$/.test(n.tel)) return json({ ok: false, error: 'bad_tel' });

  // Réserve l'envoi avant d'envoyer : deux appels simultanés ne partent pas deux fois
  const { data: claimed } = await db.from('notifications').update({ wa_at: new Date().toISOString() }).eq('id', id).is('wa_at', null).select('id');
  if (!claimed || !claimed.length) return json({ ok: false, error: 'skip' });

  const site = (env('SITE_URL') || 'https://cohabitt.com').replace(/\/+$/, '');
  const { data: acc } = await db.from('accounts').select('prenom').eq('tel', n.tel).maybeSingle();
  const hello = acc?.prenom ? `Bonjour ${String(acc.prenom).split(' ')[0]},\n\n` : 'Bonjour,\n\n';
  const text = `${hello}*${n.title}*\n${n.body || ''}${LINKS[n.link] ? `\n\n👉 ${site}${LINKS[n.link]}` : ''}\n\n— L’équipe Cohabitt`;
  try {
    const r = await fetch('https://gate.whapi.cloud/messages/text', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env('WHAPI_TOKEN')}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ to: '225' + n.tel, body: text }),
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) throw new Error(`Whapi ${r.status}`);
    return json({ ok: true });
  } catch (e) {
    console.error('envoi WhatsApp impossible', n.id, String(e));
    await db.from('notifications').update({ wa_at: null }).eq('id', id);
    return json({ ok: false, error: 'send_failed' }, 502);
  }
});
