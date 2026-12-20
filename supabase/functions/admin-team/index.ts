// Cohabitt — équipe du centre de contrôle (Supabase Edge Function « admin-team », sans vérification JWT
// automatique : la fonction vérifie elle-même que l'appelant est administrateur).
//
//   POST { action: 'add', email, name, password }  → crée l'accès de connexion (e-mail + mot de passe
//        temporaire, au moins 10 caractères) et ajoute la personne à la table admins.
//        Si l'accès existe déjà, seul le rôle d'administrateur est ajouté (mot de passe inchangé).
//   POST { action: 'remove', email }               → retire l'administrateur et supprime son accès.
//        Impossible de se retirer soi-même ou de retirer le dernier administrateur.
//
// Le premier administrateur se crée dans Supabase (voir GUIDE-EQUIPE.md, « Créer le premier administrateur »).
import { createClient } from 'npm:@supabase/supabase-js@2';

const env = (k: string) => Deno.env.get(k) || '';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'apikey, content-type, authorization, x-client-info',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const initials = (name: string) => {
  const parts = name.trim().split(/\s+/);
  return ((parts[0] || '').charAt(0) + (parts[1] || '').charAt(0)).toUpperCase() || 'A';
};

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
  const email = String(b.email || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: 'bad_email' }, 400);

  // Recherche d'un accès existant (liste paginée de l'API d'administration)
  async function findUser() {
    for (let page = 1; page <= 20; page++) {
      const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 });
      if (error) throw error;
      const hit = data.users.find(x => (x.email || '').toLowerCase() === email);
      if (hit) return hit;
      if (data.users.length < 200) return null;
    }
    return null;
  }

  if (b.action === 'add') {
    const name = String(b.name || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    if (name.length < 2) return json({ error: 'bad_name' }, 400);
    const existing = await findUser().catch(() => null);
    if (!existing) {
      const password = String(b.password || '');
      if (password.length < 10) return json({ error: 'weak_password' }, 400);
      const { error } = await db.auth.admin.createUser({ email, password, email_confirm: true });
      if (error) { console.error('création de l\'accès impossible', error.message); return json({ error: /weak|password/i.test(error.message) ? 'weak_password' : 'create_failed' }, 400); }
    }
    const { error: e2 } = await db.from('admins').upsert({ email, name, initials: initials(name) });
    if (e2) return json({ error: 'server' }, 500);
    await db.from('admin_log').insert({ text: `Administrateur ajouté : ${email}`, email: me }).then(() => {}, () => {});
    return json({ ok: true, created: !existing });
  }

  if (b.action === 'remove') {
    if (email === me) return json({ error: 'self' }, 400);
    const { count } = await db.from('admins').select('email', { count: 'exact', head: true });
    if ((count || 0) <= 1) return json({ error: 'last' }, 400);
    const { data: row } = await db.from('admins').select('email').eq('email', email).maybeSingle();
    if (!row) return json({ error: 'not_found' }, 404);
    await db.from('admins').delete().eq('email', email);
    const existing = await findUser().catch(() => null);
    if (existing) await db.auth.admin.deleteUser(existing.id).catch(() => {});
    await db.from('admin_log').insert({ text: `Administrateur retiré : ${email}`, email: me }).then(() => {}, () => {});
    return json({ ok: true });
  }

  return json({ error: 'action' }, 400);
});
