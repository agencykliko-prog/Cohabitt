/* ==========================================================
   Cohabitt — Accès au centre de contrôle (Supabase Auth)

   - Le mot de passe est vérifié par Supabase (serveur), jamais par le site.
   - Seuls les e-mails présents dans la table public.admins entrent dans le
     centre de contrôle (règle RLS : chacun ne lit que sa propre fiche).
   - Ajouter un administrateur : créer son compte dans Supabase
     (Authentication → Users → Add user) puis l'ajouter à public.admins.
   La clé ci-dessous est la clé PUBLIQUE du projet : elle peut être dans le site.
   ========================================================== */
const COLOC_AUTH = (() => {
  const SB_URL = 'https://nwavbauqfmgliknjowwa.supabase.co';
  const SB_KEY = 'sb_publishable_1e2GYZmpcWHUfJ6iBwFpUg_jjosKYhF';
  const SESSION_KEY = 'coloc_admin_session';
  const LOCK_KEY = 'coloc_admin_lock';
  const SESSION_HOURS = 8, REMEMBER_DAYS = 7, MAX_TRIES = 5, LOCK_SECONDS = 60;

  async function api(path, { method = 'GET', token, body } = {}) {
    const r = await fetch(SB_URL + path, {
      method,
      headers: { apikey: SB_KEY, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await r.json().catch(() => ({}));
    return { ok: r.ok, status: r.status, data };
  }

  const read = store => { try { return JSON.parse(store.getItem(SESSION_KEY)); } catch { return null; } };
  const storeOf = s => (s && s.remember ? localStorage : sessionStorage);
  function save(s) { clear(); storeOf(s).setItem(SESSION_KEY, JSON.stringify(s)); }
  function clear() { sessionStorage.removeItem(SESSION_KEY); localStorage.removeItem(SESSION_KEY); }
  function session() {
    const s = read(sessionStorage) || read(localStorage);
    if (!s || !s.access_token || s.until < Date.now()) { clear(); return null; }
    return s;
  }
  function lockState() {
    try { return JSON.parse(localStorage.getItem(LOCK_KEY)) || { tries: 0, until: 0 }; } catch { return { tries: 0, until: 0 }; }
  }
  function fail(lock) {
    lock.tries += 1;
    if (lock.tries >= MAX_TRIES) { lock.until = Date.now() + LOCK_SECONDS * 1000; lock.tries = 0; }
    localStorage.setItem(LOCK_KEY, JSON.stringify(lock));
    return { ok: false, left: lock.until > Date.now() ? 0 : MAX_TRIES - lock.tries, locked: lock.until > Date.now() ? LOCK_SECONDS : 0 };
  }

  // Fiche admin de l'utilisateur connecté (vide s'il n'est pas dans l'équipe)
  async function adminProfile(token) {
    const r = await api('/rest/v1/admins?select=email,name,initials,role', { token });
    return r.ok && Array.isArray(r.data) && r.data[0] ? r.data[0] : null;
  }
  function build(tok, profile, remember, since) {
    return {
      email: profile.email, name: profile.name, initials: profile.initials || profile.name.slice(0, 2).toUpperCase(), role: profile.role,
      access_token: tok.access_token, refresh_token: tok.refresh_token,
      expires_at: (tok.expires_at ? tok.expires_at * 1000 : Date.now() + (tok.expires_in || 3600) * 1000),
      remember: !!remember, at: since || Date.now(),
      until: (since || Date.now()) + (remember ? REMEMBER_DAYS * 864e5 : SESSION_HOURS * 36e5),
    };
  }

  async function login(email, password, remember) {
    const lock = lockState();
    if (lock.until > Date.now()) return { ok: false, locked: Math.ceil((lock.until - Date.now()) / 1000) };
    email = String(email).trim().toLowerCase();
    let r;
    try { r = await api('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } }); }
    catch { return { ok: false, network: true }; }
    if (!r.ok) {
      if (r.status === 429) return { ok: false, locked: LOCK_SECONDS };
      if (/not.confirmed/i.test(r.data.error_code || r.data.msg || r.data.error_description || '')) return { ok: false, unconfirmed: true };
      return fail(lock);
    }
    const profile = await adminProfile(r.data.access_token);
    if (!profile) {                         // bon mot de passe, mais pas dans l'équipe
      api('/auth/v1/logout', { method: 'POST', token: r.data.access_token }).catch(() => {});
      return { ok: false, notAdmin: true };
    }
    localStorage.removeItem(LOCK_KEY);
    const s = build(r.data, profile, remember);
    save(s);
    return { ok: true, session: s };
  }

  // Jeton Supabase valable 1 h : renouvelé en arrière-plan tant que la session Cohabitt est ouverte
  let refreshing = null;
  async function refresh(force) {
    const s = session();
    if (!s) return null;
    if (!force && s.expires_at - Date.now() > 5 * 60 * 1000) return s;
    if (refreshing) return refreshing;
    refreshing = (async () => {
      try {
        const r = await api('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: s.refresh_token } });
        if (!r.ok) { if (r.status >= 400 && r.status < 500) clear(); return session(); }
        const profile = await adminProfile(r.data.access_token);
        if (!profile) { clear(); return null; }   // retiré de l'équipe entre-temps
        const n = build(r.data, profile, s.remember, s.at);
        save(n);
        return n;
      } catch { return s; }                       // hors ligne : on garde la session locale
      finally { refreshing = null; }
    })();
    return refreshing;
  }

  function guard() {
    const s = session();
    if (!s) {
      const next = encodeURIComponent(location.pathname.split('/').pop() + location.hash);
      location.replace(`connexion-admin.html?next=${next}`);
      return null;
    }
    // Vérification serveur juste après l'ouverture (compte supprimé, retiré de l'équipe…)
    refresh(true).then(ok => { if (!ok) location.replace('connexion-admin.html?expired=1'); });
    setInterval(() => refresh(false).then(ok => { if (!ok) location.replace('connexion-admin.html?expired=1'); }), 4 * 60 * 1000);
    return s;
  }

  function logout() {
    const s = session();
    clear();
    const go = () => location.replace('connexion-admin.html?out=1');
    if (s) api('/auth/v1/logout', { method: 'POST', token: s.access_token }).finally(go); else go();
  }

  // Mot de passe oublié : Supabase envoie un lien qui ramène sur la page de connexion
  async function sendReset(email) {
    const redirect = location.origin + location.pathname.replace(/[^/]*$/, '') + 'connexion-admin.html';
    try {
      await api(`/auth/v1/recover?redirect_to=${encodeURIComponent(redirect)}`, { method: 'POST', body: { email: String(email).trim().toLowerCase() } });
    } catch {}
    return { ok: true };                    // même réponse dans tous les cas : ne révèle pas si le compte existe
  }
  // Retour du lien reçu par e-mail : #access_token=…&type=recovery
  function recoveryToken() {
    const h = new URLSearchParams(location.hash.slice(1));
    return h.get('type') === 'recovery' && h.get('access_token') ? h.get('access_token') : null;
  }
  async function setPassword(token, password) {
    const r = await api('/auth/v1/user', { method: 'PUT', token, body: { password } });
    return { ok: r.ok, weak: /weak|short|least/i.test(JSON.stringify(r.data)), msg: r.data.msg || r.data.error_description || '' };
  }

  return { login, session, guard, logout, refresh, sendReset, recoveryToken, setPassword };
})();
