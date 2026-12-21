// Cohabitt — paiement mobile money via SasPay (Supabase Edge Function « saspay »)
//
//   GET                         → { live, webhook }  (live = clé SasPay configurée)
//   POST { action: 'create', session, offer, listing?, payer?, return_url }
//        → { payment, url }       ouvrir url : page de paiement hébergée SasPay
//                                 (le site présente le paiement comme un paiement Wave)
//   POST { action: 'check', session, payment }
//        → { status, wallet, ... } ; interroge SasPay si le paiement est encore en attente
//   POST { action: 'refund', payment }  (administrateurs) → SasPay n'expose pas de remboursement
//        par API : le centre de contrôle demande un remboursement manuel, puis le marque ici.
//
// Règles SasPay respectées : clé uniquement côté serveur, montants en chaînes décimales,
// livraison seulement quand GET /payments/{id}/verify/ renvoie SUCCESS, une seule fois (pay_complete).
//
// Secrets (Supabase → Edge Functions → Secrets) — jamais dans le dépôt :
//   SASPAY_API_KEY          sk_test_... (essais) puis sk_live_... (production)
//   SASPAY_WEBHOOK_SECRET   secret de signature du webhook (affiché une seule fois)
//   SASPAY_API_BASE         facultatif ; par défaut https://api.saspay.me/api/v1
//   SASPAY_FEE_MODE         facultatif ; DEDUCTED (par défaut : le client paie le prix affiché)
//                           ou ADD_ON (les frais s'ajoutent au prix pour le client)
//   SASPAY_CUSTOMER_EMAIL   facultatif ; e-mail de secours transmis à SasPay si le compte n'en a pas
//                           (l'e-mail du compte est utilisé en priorité) ; par défaut support@cohabitt.com
//   SITE_URLS               adresses du site autorisées pour le retour, séparées par des virgules
import { createClient } from 'npm:@supabase/supabase-js@2';

const env = (k: string) => Deno.env.get(k) || '';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'apikey, content-type, authorization, x-client-info',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const BASE = () => (env('SASPAY_API_BASE') || 'https://api.saspay.me/api/v1').replace(/\/+$/, '');
const live = () => /^sk_(test|live)_/.test(env('SASPAY_API_KEY'));
const SITES = () => (env('SITE_URLS') || 'https://cohabitt.com,https://www.cohabitt.com,https://moncolloc.vercel.app')
  .split(',').map(s => s.trim().replace(/\/+$/, '')).filter(Boolean);
const dbErr = (e: { message?: string } | null) => (e && e.message && /^[a-z_]+$/.test(e.message) ? e.message : 'server');

class SasPayError extends Error { constructor(public status: number, public code: string) { super(`saspay ${status} ${code}`); } }
async function saspay(method: string, path: string, body?: unknown) {
  const r = await fetch(BASE() + path, {
    method,
    headers: { Authorization: `Bearer ${env('SASPAY_API_KEY')}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const raw = await r.json().catch(() => ({}));
  if (!r.ok) {
    // 401 clé invalide · 403 scope/compte · 404 introuvable · 409 conflit · 422 impossible en l'état · 429 trop d'appels
    const code = raw?.error?.code || raw?.code || String(r.status);
    console.error(`SasPay ${method} ${path} → ${r.status} ${code}`);
    throw new SasPayError(r.status, String(code));
  }
  return raw && raw.success === true && raw.data ? raw.data : raw;   // enveloppe { success, data } ou objet direct
}

// Statut réel d'un paiement : session hébergée → transaction → vérification
async function settle(db: ReturnType<typeof createClient>, payment: { id: string; checkout_id: string | null; amount: number }) {
  if (!payment.checkout_id) return 'pending';
  const s = await saspay('GET', `/checkout-sessions/${encodeURIComponent(payment.checkout_id)}/status/`);
  if (s.transaction_id) {
    const v = await saspay('GET', `/payments/${encodeURIComponent(s.transaction_id)}/verify/`);
    if (v.status === 'SUCCESS') {
      const amount = Math.round(Number(v.requested_amount ?? v.amount ?? 0));
      const { error } = await db.rpc('pay_complete', { p_payment: payment.id, p_amount: amount, p_transaction: String(v.id || s.transaction_id), p_checkout: payment.checkout_id });
      if (error) { console.error('crédit impossible', payment.id, error.message); return 'pending'; }
      return 'paid';
    }
    if (v.status === 'FAILED' || v.status === 'CANCELLED') {
      await db.rpc('pay_fail', { p_payment: payment.id, p_status: 'failed' });
      return 'failed';
    }
  }
  if (s.status === 'EXPIRED' || s.status === 'CANCELLED') {
    await db.rpc('pay_fail', { p_payment: payment.id, p_status: 'expired' });
    return 'expired';
  }
  return 'pending';
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method === 'GET') return json({ live: live(), webhook: !!env('SASPAY_WEBHOOK_SECRET'), test: env('SASPAY_API_KEY').startsWith('sk_test_') });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);

  const b = await req.json().catch(() => ({}));
  const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });

  // ---------- Créer un paiement ----------
  if (b.action === 'create') {
    if (!live()) return json({ error: 'not_configured' }, 503);
    const { data: p, error } = await db.rpc('pay_open', { p_session: b.session, p_offer: b.offer, p_listing: b.listing || null, p_demo: false });
    if (error) return json({ error: dbErr(error) }, 400);
    await db.from('payments').update({ provider: 'saspay' }).eq('id', p.payment);

    let origin = '';
    try { origin = new URL(String(b.return_url || '')).origin; } catch { /* */ }
    if (!SITES().includes(origin)) origin = SITES()[0];
    const payer = String(b.payer || '').replace(/\D/g, '');
    const { data: acc } = await db.from('payments').select('tel, label').eq('id', p.payment).maybeSingle();
    const { data: who } = acc ? await db.from('accounts').select('prenom, email').eq('tel', acc.tel).maybeSingle() : { data: null };
    const fee = env('SASPAY_FEE_MODE') === 'ADD_ON' ? 'ADD_ON' : 'DEDUCTED';
    try {
      const s = await saspay('POST', '/checkout-sessions/', {
        amount: `${Math.round(Number(p.amount))}.00`,          // chaîne décimale, jamais un nombre
        currency: 'XOF',
        country: 'CI',
        description: `Cohabitt · ${acc?.label || 'achat'}`.slice(0, 120),
        customer_name: who?.prenom || 'Client Cohabitt',
        customer_email: who?.email || env('SASPAY_CUSTOMER_EMAIL') || 'support@cohabitt.com',
        ...(/^0\d{9}$/.test(payer) ? { customer_phone: '+225' + payer } : {}),
        return_url: `${origin}/?pay=ok&p=${p.payment}`,
        metadata: { payment: p.payment },
        fee_charge_mode: fee,
      });
      if (!s.id || !s.checkout_url) throw new SasPayError(502, 'no_checkout_url');
      await db.rpc('pay_attach', { p_payment: p.payment, p_checkout: String(s.id), p_url: String(s.checkout_url) });
      return json({ payment: p.payment, url: s.checkout_url });
    } catch (e) {
      await db.rpc('pay_fail', { p_payment: p.payment, p_status: 'failed' });
      const code = e instanceof SasPayError && e.status === 429 ? 'busy' : 'saspay_unavailable';
      return json({ error: code }, 502);
    }
  }

  // ---------- Suivre un paiement (et vérifier auprès de SasPay s'il est en attente) ----------
  if (b.action === 'check') {
    const read = () => db.rpc('payment_status', { p_session: b.session, p_payment: b.payment });
    let { data: st, error } = await read();
    if (error) return json({ error: dbErr(error) }, 400);
    if (st.status === 'pending' && st.checkout && live()) {
      const { data: p } = await db.from('payments').select('id, checkout_id, amount, provider').eq('id', b.payment).maybeSingle();
      if (p && p.provider === 'saspay') {
        try { await settle(db, p); } catch (e) { console.error('vérification SasPay impossible', String(e)); }
        ({ data: st } = await read());
      }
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
    if (p.provider !== 'saspay') return json({ error: 'other_provider' }, 409);
    // L'API SasPay n'a pas de route de remboursement : le remboursement se fait depuis le tableau
    // de bord SasPay (ou par un retrait), puis l'administrateur le confirme ici.
    if (!b.manual_done) return json({ error: 'manual_refund', transaction: p.transaction_id }, 409);
    await db.from('payments').update({ status: 'refunded' }).eq('id', p.id);
    console.log(`paiement ${p.id} remboursé manuellement (SasPay) par ${email}`);
    return json({ ok: true, real: true });
  }

  return json({ error: 'action' }, 400);
});
