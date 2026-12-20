// Cohabitt — webhook SasPay (Supabase Edge Function « saspay-webhook », sans JWT)
//
// URL à déclarer dans le tableau de bord SasPay (Développeur → Webhooks) :
//   https://nwavbauqfmgliknjowwa.supabase.co/functions/v1/saspay-webhook
// Événements : transaction.success, transaction.failed (et webhook.test pour l'essai).
//
// Sécurité (doc SasPay) : rejet si X-Webhook-Timestamp s'écarte de plus de 300 s, puis HMAC SHA-256
// de `${timestamp}.${corps brut}` avec SASPAY_WEBHOOK_SECRET, comparé en temps constant.
// Le webhook ne crédite jamais directement : il relance la vérification officielle
// (session → GET /payments/{id}/verify/ = SUCCESS) puis pay_complete, qui ne crédite qu'une fois.
import { createClient } from 'npm:@supabase/supabase-js@2';

const env = (k: string) => Deno.env.get(k) || '';
const BASE = () => (env('SASPAY_API_BASE') || 'https://api.saspay.me/api/v1').replace(/\/+$/, '');
const ok = (body: unknown = { ok: true }, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

async function hmacHex(secret: string, text: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text));
  return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, '0')).join('');
}
function sameText(a: string, b: string) {                 // comparaison en temps constant
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
async function saspay(path: string) {
  const r = await fetch(BASE() + path, { headers: { Authorization: `Bearer ${env('SASPAY_API_KEY')}` } });
  const raw = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`saspay ${r.status} ${raw?.error?.code || raw?.code || ''}`);
  return raw && raw.success === true && raw.data ? raw.data : raw;
}

Deno.serve(async (req) => {
  if (req.method === 'GET' || req.method === 'HEAD') return ok({ ok: true, endpoint: 'saspay-webhook' });
  if (req.method !== 'POST') return ok({ error: 'method' }, 405);
  const secret = env('SASPAY_WEBHOOK_SECRET');
  // SasPay vérifie l'URL à la création du webhook, AVANT de fournir le secret de signature :
  // sans secret, on accuse réception (200) sans rien traiter. Aucun crédit n'est possible dans ce cas.
  if (!secret) { await req.text().catch(() => ''); return ok({ ok: true, configured: false }); }

  const raw = await req.text();                            // corps BRUT, jamais re-sérialisé
  const ts = req.headers.get('x-webhook-timestamp') || '';
  const sig = (req.headers.get('x-webhook-signature') || '').toLowerCase();
  if (!/^\d+$/.test(ts) || Math.abs(Math.floor(Date.now() / 1000) - Number(ts)) > 300) return ok({ error: 'stale' }, 403);
  if (!sameText(await hmacHex(secret, `${ts}.${raw}`), sig)) return ok({ error: 'signature' }, 403);

  let evt: { event?: string; data?: { id?: string; status?: string } } = {};
  try { evt = JSON.parse(raw); } catch { return ok({ error: 'body' }, 400); }
  const type = evt.event || req.headers.get('x-webhook-event') || '';
  if (type === 'webhook.test') return ok({ ok: true, test: true });
  if (!['transaction.success', 'transaction.failed', 'transaction.cancelled'].includes(type)) return ok({ ok: true, ignored: type });

  // Répondre vite : le rapprochement continue en tâche de fond (SasPay attend 15 s maximum)
  const work = (async () => {
    const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
    const since = new Date(Date.now() - 48 * 36e5).toISOString();
    const { data: pending } = await db.from('payments').select('id, checkout_id, amount')
      .eq('provider', 'saspay').eq('status', 'pending').not('checkout_id', 'is', null).gte('created_at', since).limit(50);
    for (const p of pending || []) {
      try {
        const s = await saspay(`/checkout-sessions/${encodeURIComponent(p.checkout_id)}/status/`);
        if (!s.transaction_id) continue;
        if (evt.data?.id && s.transaction_id !== evt.data.id) continue;   // seulement la transaction annoncée
        const v = await saspay(`/payments/${encodeURIComponent(s.transaction_id)}/verify/`);
        if (v.status === 'SUCCESS') {
          const amount = Math.round(Number(v.requested_amount ?? v.amount ?? 0));
          const { error } = await db.rpc('pay_complete', { p_payment: p.id, p_amount: amount, p_transaction: String(v.id || s.transaction_id), p_checkout: p.checkout_id });
          if (error) console.error('crédit impossible', p.id, error.message);
        } else if (v.status === 'FAILED' || v.status === 'CANCELLED') {
          await db.rpc('pay_fail', { p_payment: p.id, p_status: 'failed' });
        }
      } catch (e) { console.error('rapprochement SasPay', p.id, String(e)); }
    }
  })();
  // @ts-ignore EdgeRuntime existe dans Supabase Edge Functions
  if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work); else await work;
  return ok();
});
