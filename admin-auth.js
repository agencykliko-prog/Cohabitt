/* ==========================================================
   Cohabitt — Accès au centre de contrôle (prototype)

   ATTENTION : cette protection fonctionne dans le navigateur.
   Elle empêche l'accès par simple curiosité, mais ne remplace pas
   une vraie authentification côté serveur (Supabase Auth avec un
   rôle « admin » et des règles RLS) avant la mise en ligne.

   Les identifiants de démonstration sont dans ACCES-ADMIN-DEMO.md.
   Pour changer le mot de passe : calculer SHA-256(SALT:email:motdepasse)
   et remplacer « hash » ci-dessous.
   ========================================================== */
const COLOC_AUTH = (() => {
  const SALT = '9e18353e038bb619ce839132e6476fc8';
  const ADMINS = [
    { email: 'admin@cohabitt.ci', name: 'Kouadio D.', initials: 'KD', role: 'Administrateur', hash: '264703ddb04e4f830541c1939e9ee7d19fa5a4152791915c43f049fcdac9b548' },
  ];
  const SESSION_KEY = 'coloc_admin_session';
  const LOCK_KEY = 'coloc_admin_lock';
  const SESSION_HOURS = 8, REMEMBER_DAYS = 7, MAX_TRIES = 5, LOCK_SECONDS = 60;

  async function sha256(text) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  }
  const read = store => { try { return JSON.parse(store.getItem(SESSION_KEY)); } catch { return null; } };
  function session() {
    const s = read(sessionStorage) || read(localStorage);
    if (!s || s.until < Date.now() || !ADMINS.some(a => a.email === s.email)) { clear(); return null; }
    return s;
  }
  function clear() { sessionStorage.removeItem(SESSION_KEY); localStorage.removeItem(SESSION_KEY); }
  function lockState() {
    try { return JSON.parse(localStorage.getItem(LOCK_KEY)) || { tries: 0, until: 0 }; } catch { return { tries: 0, until: 0 }; }
  }
  async function login(email, password, remember) {
    const lock = lockState();
    if (lock.until > Date.now()) return { ok: false, locked: Math.ceil((lock.until - Date.now()) / 1000) };
    email = String(email).trim().toLowerCase();
    const admin = ADMINS.find(a => a.email === email);
    const hash = await sha256(`${SALT}:${email}:${password}`);
    if (!admin || hash !== admin.hash) {
      lock.tries += 1;
      if (lock.tries >= MAX_TRIES) { lock.until = Date.now() + LOCK_SECONDS * 1000; lock.tries = 0; }
      localStorage.setItem(LOCK_KEY, JSON.stringify(lock));
      return { ok: false, left: lock.until > Date.now() ? 0 : MAX_TRIES - lock.tries, locked: lock.until > Date.now() ? LOCK_SECONDS : 0 };
    }
    localStorage.removeItem(LOCK_KEY);
    const s = { email: admin.email, name: admin.name, initials: admin.initials, role: admin.role, at: Date.now(),
      until: Date.now() + (remember ? REMEMBER_DAYS * 864e5 : SESSION_HOURS * 36e5) };
    (remember ? localStorage : sessionStorage).setItem(SESSION_KEY, JSON.stringify(s));
    return { ok: true, session: s };
  }
  function guard() {
    const s = session();
    if (!s) {
      const next = encodeURIComponent(location.pathname.split('/').pop() + location.hash);
      location.replace(`connexion-admin.html?next=${next}`);
    }
    return s;
  }
  function logout() { clear(); location.replace('connexion-admin.html?out=1'); }
  return { login, session, guard, logout };
})();
