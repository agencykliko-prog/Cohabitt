// Cohabitt — suppression définitive d'un utilisateur (Supabase Edge Function « user-delete », sans vérification
// JWT automatique : la fonction vérifie elle-même que l'appelant est administrateur).
//
//   POST { tel, reason? }  + en-tête Authorization: Bearer <jeton admin>
//        → { ok, listings, payments, files, filesLeft }
//          Efface le compte, ses annonces et ses fichiers (photos, pièces d'identité).
//          Les paiements restent dans la comptabilité, sans nom ni numéro.
import { createClient } from 'npm:@supabase/supabase-js@2';

const env = (k: string) => Deno.env.get(k) || '';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'apikey, content-type, authorization, x-client-info',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);

  const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
  const jwt = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const { data: u } = await db.auth.getUser(jwt);
  const me = (u?.user?.email || '').toLowerCase();
  if (!me) return json({ error: 'forbidden' }, 401);
  const { data: isAdmin } = await db.from('admins').select('email').eq('email', me).maybeSingle();
  if (!isAdmin) return json({ error: 'forbidden' }, 403);

  const b = await req.json().catch(() => ({}));
  const tel = String(b.tel || '');
  if (!tel) return json({ error: 'not_found' }, 400);

  const { data, error } = await db.rpc('account_delete', { p_tel: tel, p_admin: me, p_reason: String(b.reason || '').slice(0, 150) });
  if (error) {
    const known = /^(forbidden|not_found|payment_pending)$/.test(error.message);
    if (!known) console.error('suppression impossible', error.message);
    return json({ error: known ? error.message : 'server' }, known ? 400 : 500);
  }

  // Fichiers : par paquets de 100. Un échec n'annule pas la suppression du compte ; il est signalé à l'administrateur.
  let files = 0, filesLeft = 0;
  for (const [bucket, names] of [['listing-photos', data.photos], ['verif-docs', data.docs]] as [string, string[]][]) {
    for (let i = 0; i < names.length; i += 100) {
      const part = names.slice(i, i + 100);
      const { error: e } = await db.storage.from(bucket).remove(part);
      if (e) { filesLeft += part.length; console.error('fichiers non effacés', bucket, part.join(' '), e.message); }
      else files += part.length;
    }
  }
  return json({ ok: true, listings: data.listings, payments: data.payments, files, filesLeft });
});
