// Cohabitt — justificatifs de vérification (Supabase Edge Function « verif-docs »)
//
//   POST { action: 'start', session, kind, listing?, declared?, files: [{ type }] }
//        → { id, uploads: [{ path, url }] }  : liens d'envoi temporaires (PUT du fichier sur url)
//          kind : identity (pièce + selfie) | occupancy (bail, accord du bailleur…) | ownership (titre, mandat)
//   POST { action: 'view', id }  + en-tête Authorization: Bearer <jeton admin>
//        → { docs: [{ path, url }] } : liens de lecture valables 10 minutes (administrateurs uniquement)
//   POST { action: 'purge' }
//        → { purged }  : efface les fichiers des vérifications décidées depuis plus de 30 jours.
//          Appelée chaque nuit par la base (pg_cron). Sans paramètre et sans effet sur ce qui n'est
//          pas encore échu : un appel de plus ne fait qu'avancer le ménage déjà prévu.
//          Supprime aussi les fichiers dont la vérification n'existe plus (compte supprimé).
//
// Les justificatifs sont dans le stockage privé « verif-docs » : jamais publics.
import { createClient } from 'npm:@supabase/supabase-js@2';

const env = (k: string) => Deno.env.get(k) || '';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'apikey, content-type, authorization, x-client-info',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };
const dbErr = (e: { message?: string } | null) => (e && e.message && /^[a-z_]+$/.test(e.message) ? e.message : 'server');

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const b = await req.json().catch(() => ({}));
  const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });

  if (b.action === 'start') {
    const files = Array.isArray(b.files) ? b.files.slice(0, 4) : [];
    if (!files.length || files.some((f: { type?: string }) => !EXT[String(f && f.type)])) return json({ error: 'bad_file' }, 400);
    const { data: v, error } = await db.rpc('verif_open', { p_session: b.session, p_kind: b.kind, p_listing: b.listing || null, p_declared: b.declared || {} });
    if (error) return json({ error: dbErr(error) }, 400);
    const uploads = [];
    for (let i = 0; i < files.length; i++) {
      const path = `${v.tel}/${v.id}/${i + 1}.${EXT[files[i].type]}`;
      const { data: s, error: e2 } = await db.storage.from('verif-docs').createSignedUploadUrl(path);
      if (e2 || !s) return json({ error: 'storage' }, 500);
      uploads.push({ path, url: s.signedUrl });
    }
    await db.rpc('verif_set_docs', { p_id: v.id, p_docs: uploads.map(u => u.path) });
    return json({ id: v.id, uploads });
  }

  if (b.action === 'view') {
    const jwt = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    const { data: u } = await db.auth.getUser(jwt);
    const email = (u?.user?.email || '').toLowerCase();
    if (!email) return json({ error: 'forbidden' }, 401);
    const { data: adm } = await db.from('admins').select('email').eq('email', email).maybeSingle();
    if (!adm) return json({ error: 'forbidden' }, 403);
    const { data: v } = await db.from('verifications').select('docs').eq('id', String(b.id || '')).maybeSingle();
    if (!v) return json({ error: 'not_found' }, 404);
    const docs = [];
    for (const path of (v.docs || []) as string[]) {
      const { data: s } = await db.storage.from('verif-docs').createSignedUrl(path, 600);
      docs.push({ path, url: s ? s.signedUrl : null });
    }
    return json({ docs });
  }

  if (b.action === 'purge') {
    const limit = new Date(Date.now() - 30 * 864e5).toISOString();
    const { data: rows, error } = await db.from('verifications').select('id, docs')
      .in('status', ['approved', 'rejected']).lt('reviewed_at', limit).is('purged_at', null).limit(200);
    if (error) return json({ error: 'server' }, 500);
    let purged = 0;
    for (const v of rows || []) {
      const paths = ((v.docs || []) as string[]).filter(Boolean);
      if (paths.length) {
        const { error: e2 } = await db.storage.from('verif-docs').remove(paths);
        if (e2) continue;   // nouvel essai la nuit suivante
      }
      const { error: e3 } = await db.from('verifications').update({ docs: [], purged_at: new Date().toISOString() }).eq('id', v.id);
      if (!e3) purged++;
    }
    // Fichiers sans vérification (compte supprimé, ligne effacée) : supprimés aussi
    const { data: orphans } = await db.rpc('verif_orphans');
    const names = ((orphans || []) as string[]).filter(Boolean);
    let orphansRemoved = 0;
    if (names.length) {
      const { error: e4 } = await db.storage.from('verif-docs').remove(names);
      if (!e4) orphansRemoved = names.length;
    }
    return json({ purged, orphans: orphansRemoved });
  }

  return json({ error: 'action' }, 400);
});
