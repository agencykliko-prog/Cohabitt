// Cohabitt — confirmations de paiement envoyées par Wave (Supabase Edge Function « wave-webhook »)
//
// À déclarer dans le portail Wave Business → Développeur → Webhooks :
//   URL : https://nwavbauqfmgliknjowwa.supabase.co/functions/v1/wave-webhook
//   Événements : checkout.session.completed (et checkout.session.payment_failed si proposé)
//   Sécurité : « Signing secret » (recommandé) ou « Shared secret »
// Secret Supabase : WAVE_WEBHOOK_SECRET = le secret affiché une seule fois par Wave (wave_sn_WHS_…)
//
// Signature Wave : en-tête « Wave-Signature: t=<horodatage>,v1=<hex>[,v1=<hex>] »,
// HMAC-SHA256 hexadécimal de (horodatage + corps brut) avec le secret ; refus au-delà de 5 minutes.
import { createClient } from 'npm:@supabase/supabase-js@2';

const env = (k: string) => Deno.env.get(k) || '';
const ok = (body: unknown = { ok: true }, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

async function hmacHex(secret: string, text: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text));
  return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, '0')).join('');
}
function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
async function verify(req: Request, raw: string) {
  const secret = env('WAVE_WEBHOOK_SECRET');
  if (!secret) return false;
  const header = req.headers.get('wave-signature');
  if (header) {
    const parts = header.split(',').map(p => p.trim().split('='));
    const t = (parts.find(([k]) => k === 't') || [])[1] || '';
    const sigs = parts.filter(([k]) => k === 'v1').map(([, v]) => v);
    if (!/^\d+$/.test(t) || Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
    const expected = await hmacHex(secret, t + raw);
    return sigs.some(s => safeEqual(s, expected));
  }
  const auth = req.headers.get('authorization') || '';        // mode « Shared secret »
  return safeEqual(auth, `Bearer ${secret}`);
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return ok({ error: 'method' }, 405);
  const raw = await req.text();                               // corps brut : indispensable pour la signature
  if (!(await verify(req, raw))) return ok({ error: 'signature' }, 401);

  let event: { id?: string; type?: string; data?: Record<string, unknown> };
  try { event = JSON.parse(raw); } catch { return ok({ error: 'json' }, 400); }
  const d = event.data || {};
  const ref = String(d.client_reference || '');
  const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });

  if (event.type === 'checkout.session.completed' && d.payment_status === 'succeeded' && ref) {
    const { error } = await db.rpc('pay_complete', {
      p_payment: ref, p_amount: Number(d.amount), p_transaction: (d.transaction_id as string) || null, p_checkout: (d.id as string) || null,
    });
    if (error) console.error(`confirmation ${ref} refusée : ${error.message}`);   // ex. montant différent : à examiner
    else console.log(`paiement ${ref} confirmé par Wave (${d.transaction_id})`);
  } else if (event.type === 'checkout.session.payment_failed') {
    console.log(`échec de paiement ${ref} : ${JSON.stringify(d.last_payment_error || {})}`);  // le client peut réessayer
  } else {
    console.log(`événement ignoré : ${event.type}`);
  }
  return ok();                                                // toujours 2xx une fois la signature validée (Wave peut renvoyer)
});
