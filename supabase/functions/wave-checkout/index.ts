// Cohabitt — paiement Wave (Supabase Edge Function « wave-checkout »)
//
//   GET                         → { live }  (true si la clé Wave est configurée)
//   POST { action: 'create', session, offer, listing?, payer?, return_url }
//        → paiement réel : { payment, url }  (ouvrir url : page de paiement Wave)
//        → démonstration : { payment, demo: true, status: 'paid' }
//   POST { action: 'check', session, payment }
//        → { status, wallet, ... }  ; interroge Wave si le paiement est encore en attente
//
// Secrets (Supabase → Edge Functions → Secrets) :
//   WAVE_API_KEY          clé API du portail Wave Business (obligatoire pour les vrais paiements)
//   WAVE_SIGNING_SECRET   seulement si la signature des requêtes est activée sur la clé
//   SITE_URLS             adresses du site autorisées pour le retour, séparées par des virgules
//   PAYMENT_DEMO=on       autorise les paiements simulés (tests uniquement ; désactivés par défaut depuis le lancement)
import { createClient } from 'npm:@supabase/supabase-js@2';

const env = (k: string) => Deno.env.get(k) || '';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'apikey, content-type, authorization, x-client-info',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const WAVE = 'https://api.wave.com';
const live = () => !!env('WAVE_API_KEY');
const SITES = () => (env('SITE_URLS') || 'https://cohabitt.com,https://www.cohabitt.com,https://moncolloc.vercel.app')
  .split(',').map(s => s.trim().replace(/\/+$/, '')).filter(Boolean);

async function hmacHex(secret: string, text: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text));
  return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, '0')).join('');
}
async function wave(method: string, path: string, body?: unknown) {
  const raw = body ? JSON.stringify(body) : '';
  const headers: Record<string, string> = { Authorization: `Bearer ${env('WAVE_API_KEY')}`, 'Content-Type': 'application/json' };
  if (env('WAVE_SIGNING_SECRET')) {
    const t = Math.floor(Date.now() / 1000);
    headers['Wave-Signature'] = `t=${t},v1=${await hmacHex(env('WAVE_SIGNING_SECRET'), t + raw)}`;
  }
  const r = await fetch(WAVE + path, { method, headers, body: body ? raw : undefined });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`wave ${r.status} ${JSON.stringify(data).slice(0, 300)}`);
  return data;
}
const dbErr = (e: { message?: string } | null) => (e && e.message && /^[a-z_]+$/.test(e.message) ? e.message : 'server');

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method === 'GET') return json({ live: live(), webhook: !!env('WAVE_WEBHOOK_SECRET'), demo: !live() && env('PAYMENT_DEMO') === 'on' });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);

  const b = await req.json().catch(() => ({}));
  const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });

  // ---------- Créer un paiement ----------
  if (b.action === 'create') {
    if (!live() && env('PAYMENT_DEMO') !== 'on') return json({ error: 'not_configured' }, 503);
    const { data: p, error } = await db.rpc('pay_open', { p_session: b.session, p_offer: b.offer, p_listing: b.listing || null, p_demo: !live() });
    if (error) return json({ error: dbErr(error) }, 400);

    if (!live()) {                                   // démonstration : confirmé tout de suite
      const { error: e2 } = await db.rpc('pay_complete', { p_payment: p.payment, p_amount: p.amount });
      if (e2) return json({ error: dbErr(e2) }, 400);
      return json({ payment: p.payment, demo: true, status: 'paid' });
    }

    let origin = '';
    try { origin = new URL(String(b.return_url || '')).origin; } catch { /* */ }
    if (!SITES().includes(origin)) origin = SITES()[0];
    const payer = String(b.payer || '').replace(/\D/g, '');
    try {
      const s = await wave('POST', '/v1/checkout/sessions', {
        amount: String(p.amount),
        currency: 'XOF',
        success_url: `${origin}/?wave=ok&p=${p.payment}`,
        error_url: `${origin}/?wave=err&p=${p.payment}`,
        client_reference: p.payment,
        ...(/^0\d{9}$/.test(payer) ? { restrict_payer_mobile: '+225' + payer } : {}),
      });
      await db.rpc('pay_attach', { p_payment: p.payment, p_checkout: s.id, p_url: s.wave_launch_url });
      return json({ payment: p.payment, url: s.wave_launch_url });
    } catch (e) {
      console.error('création du paiement Wave impossible', String(e));
      await db.rpc('pay_fail', { p_payment: p.payment, p_status: 'failed' });
      return json({ error: 'wave_unavailable' }, 502);
    }
  }

  // ---------- Suivre un paiement (et vérifier auprès de Wave s'il est en attente) ----------
  if (b.action === 'check') {
    const read = () => db.rpc('payment_status', { p_session: b.session, p_payment: b.payment });
    let { data: st, error } = await read();
    if (error) return json({ error: dbErr(error) }, 400);
    if (st.status === 'pending' && st.checkout && live()) {
      try {
        const s = await wave('GET', `/v1/checkout/sessions/${encodeURIComponent(st.checkout)}`);
        if (s.payment_status === 'succeeded') {
          await db.rpc('pay_complete', { p_payment: b.payment, p_amount: Number(s.amount), p_transaction: s.transaction_id || null, p_checkout: s.id });
        } else if (s.checkout_status === 'expired') {
          await db.rpc('pay_fail', { p_payment: b.payment, p_status: 'expired' });
        }
        ({ data: st } = await read());
        if (s.last_payment_error && st.status === 'pending') st.error = s.last_payment_error.code;
      } catch (e) { console.error('vérification Wave impossible', String(e)); }
    }
    return json(st);
  }

  // ---------- Remboursement (centre de contrôle, administrateurs uniquement) ----------
  if (b.action === 'refund') {
    const jwt = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    const { data: u } = await db.auth.getUser(jwt);
    const email = (u?.user?.email || '').toLowerCase();
    if (!email) return json({ error: 'forbidden' }, 401);
    const { data: adm } = await db.from('admins').select('email').eq('email', email).maybeSingle();
    if (!adm) return json({ error: 'forbidden' }, 403);
    const { data: p } = await db.from('payments').select('*').eq('id', String(b.payment || '')).maybeSingle();
    if (!p || p.status !== 'paid') return json({ error: 'not_refundable' }, 400);
    if (!p.demo) {                                   // vrai paiement : remboursement par Wave
      if (!live() || !p.checkout_id) return json({ error: 'not_configured' }, 503);
      try { await wave('POST', `/v1/checkout/sessions/${encodeURIComponent(p.checkout_id)}/refund`); }
      catch (e) { console.error('remboursement Wave impossible', String(e)); return json({ error: 'wave_refund_failed' }, 502); }
    }
    await db.from('payments').update({ status: 'refunded' }).eq('id', p.id);
    console.log(`paiement ${p.id} remboursé par ${email}${p.demo ? ' (simulé)' : ''}`);
    return json({ ok: true, real: !p.demo });
  }

  return json({ error: 'action' }, 400);
});
