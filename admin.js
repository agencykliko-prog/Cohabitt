/* ==========================================================
   Cohabitt — Centre de contrôle
   Annonces, utilisateurs et paiements : base Supabase (fonctions réservées aux admins).
   Signalements, réglages (tarifs appliqués par le serveur) et journal : base Supabase.
   ========================================================== */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const fmt = n => new Intl.NumberFormat('fr-FR').format(Math.round(n)).replace(/ | /g, ' ');
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icons = () => window.lucide && lucide.createIcons();
const DAY = 864e5;
const NOW = Date.now();
const dFr = (t, o = { day: 'numeric', month: 'short' }) => new Date(t).toLocaleDateString('fr-FR', o);
const hFr = t => new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
const ago = t => { const h = Math.round((NOW - t) / 36e5); return h < 1 ? 'à l’instant' : h < 24 ? `il y a ${h} h` : `il y a ${Math.round(h / 24)} j`; };
const photo = (id, w = 160, h = 120) => /^https?:/.test(id || '') ? id : `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=${w}&h=${h}&q=60`;
const KEY = 'coloc_admin_local_v1';   // réglages, journal
/* Grille tarifaire (FCFA) : clé, montant, libellé, public */
const PRODUCTS = [
  ['own3', 1000, 'Pack découverte · 3 annonces', 'own'], ['own10', 2000, 'Pack standard · 10 annonces', 'own'], ['ownPro', 5000, 'Pack professionnel · illimité 14 j', 'own'],
  ['sk2', 1000, 'Pack découverte · 2 annonces', 'sk'], ['sk5', 2000, 'Pack standard · 5 annonces', 'sk'],
  ['c3', 1000, 'Pack découverte · 3 contacts', 'contact'], ['week', 2500, 'Pass semaine · contacts 7 j', 'contact'],
];
/* Chaîne WhatsApp : annonces publiées sur le site, en attente de diffusion (même navigateur que le site) */
const CHANNEL_URL = 'https://whatsapp.com/channel/0029VbEzXPEJ93wYmmn2ML3m';
const AUD = { own: 'Propriétaires', sk: 'Colocataires', contact: 'Recherche de logement' };

/* ---------- Données : base Supabase ---------- */
const SB_URL = 'https://nwavbauqfmgliknjowwa.supabase.co';
const SB_KEY = 'sb_publishable_1e2GYZmpcWHUfJ6iBwFpUg_jjosKYhF';
async function adminRpc(fn, args = {}) {
  const call = async s => fetch(`${SB_URL}/rest/v1/rpc/${fn}`, { method: 'POST',
    headers: { apikey: SB_KEY, Authorization: `Bearer ${s.access_token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
  let s = await COLOC_AUTH.refresh(false);
  if (!s) { location.replace('connexion-admin.html?expired=1'); throw new Error('session'); }
  let r = await call(s);
  if (r.status === 401) { s = await COLOC_AUTH.refresh(true); if (!s) { location.replace('connexion-admin.html?expired=1'); throw new Error('session'); } r = await call(s); }
  const data = await r.json().catch(() => null);
  if (!r.ok) throw new Error((data && data.message) || 'erreur');
  return data;
}
const ROLE = { proprietaire: 'Propriétaire', locataire: 'Cherche des colocataires', cherche: 'Cherche un logement' };
const ms = t => (t ? Date.parse(t) : 0);
function mapListing(r) {
  const d = r.data || {};
  const kind = r.kind;
  const colocs = kind === 'recherche' ? (d.besoin || 1) + 1 : kind === 'location' ? (d.coloc ? d.occupants || 1 : 1) : d.chambres || 1;
  const total = kind === 'recherche' ? (d.budget || 0) * colocs : d.loyer || 0;
  const ph = (d.photos || [])[0];
  return {
    id: r.id, title: r.title, ville: r.ville, lieu: [r.quartier, r.commune || r.ville].filter(Boolean).join(', ') || r.ville,
    total, colocs, per: kind === 'recherche' ? d.budget || 0 : total / colocs, status: r.status, kind, demo: r.demo,
    owner: r.owner_tel || r.owner_key, created: ms(r.created_at), until: ms(r.until),
    photo: ph ? ph.thumb || ph.src || ph.id : null, photos: (d.photos || []).length, paidWith: r.paid_with,
    reason: r.reason, creditBack: r.credit_back, channelAt: ms(r.channel_at), data: r.data || {}, trust: r.trust || {}, housing: r.housing_verified, role: r.role, views: 0, unlocks: r.unlocks || 0, siteId: r.id, avail: { s: 'dispo' },
  };
}
try { localStorage.removeItem(KEY); } catch {}   // ancien stockage local (réglages, journal)
let DB = {
  users: [], listings: [], payments: [], reports: [], resa: [], unlocks: [], wallets: {}, admins: [], me: '', verifs: [],
  settings: { own3: 1000, own10: 2000, ownPro: 5000, sk2: 1000, sk5: 2000, c3: 1000, week: 2500, whatsapp: '', email: 'support@cohabitt.com', hours: '7j/7, de 8 h à 20 h' },
  log: [],
};
let loaded = false, loadError = '';
async function load() {
  try {
    const d = await adminRpc('admin_dump');
    DB.users = (d.accounts || []).map(a => ({ id: a.tel, name: a.prenom, tel: a.tel, role: ROLE[a.role] || a.role, since: ms(a.created_at), id_status: a.id_status, suspended: a.suspended }));
    DB.listings = (d.listings || []).map(mapListing);
    DB.reports = (d.reports || []).map(r => ({ id: r.id, at: ms(r.created_at), listing: r.listing_id, by: r.tel, reason: r.reason, text: r.text || '', status: r.status, closedAt: ms(r.closed_at), closedBy: r.closed_by }));
    DB.payments = (d.payments || []).map(p => ({ id: p.id, at: ms(p.created_at), user: p.tel, product: p.product, label: p.label, amount: p.amount, status: p.status, listing: p.listing_id, demo: p.demo }));
    if (d.settings) DB.settings = { ...d.settings.prices, whatsapp: d.settings.whatsapp, email: d.settings.email, hours: d.settings.hours, updatedAt: ms(d.settings.updated_at), updatedBy: d.settings.updated_by };
    DB.resa = (d.reservations || []).map(r => ({ id: r.id, listing: r.listing_id, state: r.state, prenom: r.prenom || (r.demo ? 'Exemple' : ''), demo: r.demo,
      until: ms(r.until), closedAt: ms(r.closed_at), intentTenant: r.intent_tenant, intentOwner: r.intent_owner, finalTenant: r.final_tenant, finalOwner: r.final_owner }));
    DB.verifs = (d.verifications || []).map(v => ({ id: v.id, tel: v.tel, prenom: v.prenom, kind: v.kind, listing: v.listing_id, listingTitle: v.listing_title, status: v.status,
      declared: v.declared || {}, docs: v.docs || [], purgedAt: ms(v.purged_at), note: v.note, at: ms(v.created_at), reviewedAt: ms(v.reviewed_at), reviewedBy: v.reviewed_by }));
    DB.unlocks = (d.unlocks || []).map(u => ({ at: ms(u.at), listing: u.listing }));
    DB.scores = await adminRpc('trust_scores').catch(() => ({})) || {};
    DB.reviews = (await adminRpc('admin_reviews').catch(() => []) || []).map(r => ({ ...r, at: ms(r.at) }));
    DB.visits = await adminRpc('admin_visits').catch(() => null);
    if (DB.visits) DB.listings.forEach(l => { l.views = DB.visits.byListing[l.id] || 0; });
    DB.wallets = d.wallets || {};
    DB.admins = (d.admins || []).map(a => ({ email: a.email, name: a.name, role: a.role, since: ms(a.created_at), photo: a.photo || '' }));
    DB.me = d.me || '';
    DB.log = (d.log || []).map(x => ({ at: ms(x.at), text: x.text, email: x.email }));
    loaded = true; loadError = '';
  } catch (e) { loadError = 'Impossible de charger les données. Vérifiez la connexion puis rechargez la page.'; }
}
// Action serveur, puis rechargement des données et de la vue
async function act(fn, args, ok, log) {
  try { await adminRpc(fn, args); }
  catch (e) { toast(`Action refusée : ${e.message === 'forbidden' ? 'compte non administrateur' : 'réessayez'}`, 'circle-alert'); return false; }
  if (log) await logAction(log);
  await load();
  if (panel.open) panel.close();
  render(); toast(ok);
  return true;
}
const save = () => {};   // tout est enregistré côté serveur
const user = id => DB.users.find(u => u.id === id) || (id == null ? { name: 'Compte supprimé', tel: '', role: '', id_status: 'none' } : String(id).startsWith('demo:') ? { name: 'Annonceur d’exemple', tel: '', role: 'Annonce de démonstration', id_status: 'none' } : { name: 'Inconnu', tel: '', role: '', id_status: 'none' });
const listing = id => DB.listings.find(l => l.id === id);
const tel = t => (t ? '+225 ' + String(t).replace(/(\d{2})(?=\d)/g, '$1 ') : '');
// Export CSV (séparateur « ; » et BOM : s'ouvre directement dans Excel en français)
function csv(name, head, rows) {
  const cell = v => { const t = String(v ?? ''); return /[;"\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const text = '\ufeff' + [head, ...rows].map(r => r.map(cell).join(';')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  a.download = `cohabitt-${name}-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  logAction(`Export CSV : ${name} (${rows.length} lignes)`);
}
const dIso = t => (t ? new Date(t).toLocaleString('fr-FR') : '');
const isExpired = l => !l.demo && l.until && l.until < Date.now();
const expiresSoon = l => !l.demo && l.until && l.until >= Date.now() && l.until - Date.now() < 7 * DAY;
// Journal partagé par l'équipe : enregistré dans la base avec l'e-mail de l'administrateur connecté
function logAction(text) {
  DB.log.unshift({ at: Date.now(), text, email: (window.COLOC_SESSION || {}).email });
  DB.log = DB.log.slice(0, 50);
  return adminRpc('admin_log_add', { p_text: text }).catch(() => toast('Action faite, mais non inscrite au journal', 'triangle-alert'));
}


/* ---------- Disponibilité (Disponible → En cours de réservation 72 h → Loué) ----------
   Réservations enregistrées dans la base (table reservations), confirmées par les deux parties sur le site. */
const RESA_H = 72;
function avail(l) {
  const rs = DB.resa.filter(r => r.listing === l.id);
  const rented = rs.find(r => r.state === 'rented');
  if (rented) return { s: 'loue', at: rented.closedAt, who: rented.prenom };
  const res = rs.find(r => r.state === 'reserved' && r.until > Date.now());
  if (res) return { s: 'reserve', until: res.until, who: res.prenom, demo: res.demo, intent: { tenant: res.intentTenant, owner: res.intentOwner }, final: { tenant: res.finalTenant, owner: res.finalOwner } };
  const exp = rs.filter(r => r.state === 'expired').sort((a, b) => b.closedAt - a.closedAt)[0];
  return { s: 'dispo', expired: exp ? exp.closedAt : 0, requests: rs.filter(r => r.state === 'intent').length };
}
const leftTxt = until => { const m = Math.max(0, Math.round((until - Date.now()) / 60000)); const h = Math.floor(m / 60); return h >= 24 ? `${Math.floor(h / 24)} j ${h % 24} h` : h ? `${h} h ${String(m % 60).padStart(2, '0')}` : `${m} min`; };
function availBadge(l, withTime = true) {
  const a = avail(l);
  if (a.s === 'loue') return `<span class="av-st av-st--red"><i data-lucide="key-round"></i>Loué</span>`;
  if (a.s === 'reserve') return `<span class="av-st av-st--orange"><i data-lucide="hourglass"></i>En réservation${withTime ? ` · ${leftTxt(a.until)}` : ''}</span>`;
  return `<span class="av-st av-st--green"><i data-lucide="circle-check"></i>Disponible</span>`;
}
function resaMeter(a) {
  const left = Math.max(0, a.until - Date.now()), pct = Math.min(100, left / (RESA_H * 36e5) * 100);
  return `<span class="meter2${left < 12 * 36e5 ? ' is-low' : ''}" role="progressbar" aria-label="Temps restant de la réservation" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct)}"><span style="width:${pct}%"></span></span>`;
}
const steps = a => {
  const ok = (v, t) => `<li class="${v ? 'is-done' : ''}"><i data-lucide="${v ? 'circle-check' : 'circle-dashed'}"></i>${t}</li>`;
  const i = a.intent || {}, f = a.final || {};
  return `<ul class="av-steps">${ok(i.tenant, 'Intention du colocataire')}${ok(i.owner, 'Intention de l’annonceur')}${ok(f.tenant, 'Location confirmée par le colocataire')}${ok(f.owner, 'Location confirmée par l’annonceur')}</ul>`;
};

/* ---------- UI helpers ---------- */
const toastEl = $('#toast'); let toastT;
function toast(msg, icon = 'circle-check') {
  toastEl.innerHTML = `<i data-lucide="${icon}"></i><span></span>`; toastEl.querySelector('span').textContent = msg; icons();
  toastEl.classList.add('is-on'); clearTimeout(toastT);
  toastT = setTimeout(() => toastEl.classList.remove('is-on'), 3000);
}
const STATUS = {
  published: ['En ligne', 'ok'], refused: ['Retirée', 'bad'], hidden: ['Masquée', 'mute'], pending: ['À valider', 'wait'],
  verified: ['Vérifiée', 'ok'], none: ['Non fournie', 'mute'],
  paid: ['Payé', 'ok'], refunded: ['Remboursé', 'mute'], failed: ['Échoué', 'bad'], expired: ['Expiré', 'mute'],
  open: ['À traiter', 'bad'], closed: ['Classé', 'mute'],
};
const KIND = { coloc: 'Chambre dans un logement occupé', location: 'Logement à louer', recherche: 'Cherche colocataires' };
const STATUS_ICON = { ok: 'circle-check', wait: 'clock-3', bad: 'circle-alert', mute: 'circle-minus' };
const badge = (k, override) => { const [t, c] = STATUS[k] || [k, 'mute']; return `<span class="st st--${c}"><i data-lucide="${STATUS_ICON[c]}"></i>${override || t}</span>`; };

const cf = $('#confirm');
function confirmBox({ title, body, ok = 'Confirmer', danger = false, onOk }) {
  $('#cfTitle').textContent = title;
  $('#cfBody').innerHTML = body;
  const b = $('#cfOk'); b.textContent = ok; b.className = `btn ${danger ? 'btn--danger' : 'btn--dark'}`;
  $('#cfForm').onsubmit = e => { e.preventDefault(); const fd = new FormData($('#cfForm')); cf.close(); onOk(fd); };
  icons(); cf.showModal();
}
const panel = $('#panel');
function openPanel(title, body, foot = '') { $('#panelTitle').textContent = title; $('#panelBody').innerHTML = body; $('#panelFoot').innerHTML = foot; icons(); if (!panel.open) panel.showModal(); }
$$('[data-close]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));
[panel, cf].forEach(d => d.addEventListener('click', e => { if (e.target === d) d.close(); }));

/* ---------- Counts in nav ---------- */
function counts() {
  const c = {
    annonces: 0,
    utilisateurs: DB.users.filter(u => u.id_status === 'pending').length,
    signalements: DB.reports.filter(r => r.status === 'open').length,
    verifications: DB.verifs.filter(v => v.status === 'pending').length,
    avis: (DB.reviews || []).filter(r => r.status === 'published' && r.rating <= 2 && Date.now() - r.at < 7 * 864e5).length,
  };
  $$('[data-count]').forEach(e => { const n = c[e.dataset.count]; e.textContent = n || ''; e.hidden = !n; });
  return c;
}

/* ==========================================================
   VUES
   ========================================================== */
const VIEWS = {};
const TITLES = { visiteurs: 'Visiteurs', equipe: 'Équipe', journal: 'Journal d’activité', avis: 'Avis des locataires', verifications: 'Vérifications', vue: 'Vue d’ensemble', annonces: 'Annonces', utilisateurs: 'Utilisateurs', paiements: 'Paiements', signalements: 'Signalements', stats: 'Statistiques', reglages: 'Réglages' };

/* ---- Chaîne WhatsApp : diffusion des nouvelles annonces en 1 clic (fonction channel-broadcast) ---- */
const toChannel = () => DB.listings.filter(l => l.status === 'published' && !l.demo && !l.channelAt && !isExpired(l)).sort((a, b) => a.created - b.created);
function channelMsg(l) {
  const d = l.data || {}, money = n => fmt(Math.max(0, Number(n) || 0));
  const head = l.kind === 'recherche' ? `🤝 Cherche ${Math.max(1, Number(d.besoin) || 1)} colocataire${Number(d.besoin) > 1 ? 's' : ''}` : l.kind === 'location' ? `🏠 ${d.type || 'Logement'} à louer` : '🏠 Place en colocation';
  const prix = l.kind === 'recherche' ? `budget ${money(d.budget)} F / pers.` : l.kind === 'location' && !d.coloc ? `${money(d.loyer)} F / mois` : `${money(l.per)} F / pers. / mois`;
  return `${head}\n*${l.title}*\n📍 ${l.lieu} · ${prix}\n👉 https://cohabitt.com/#${l.id}`;
}
function channelCard() {
  const list = toChannel(), sent = DB.listings.filter(l => l.channelAt).sort((a, b) => b.channelAt - a.channelAt);
  return `<section class="card channel" aria-labelledby="chTitle">
    <header class="bd-head"><h2 id="chTitle">${icoBox('send', 'white')} Chaîne WhatsApp</h2><span class="chip2${list.length ? '' : ' chip2--mute'}">${list.length ? `${list.length} à diffuser` : 'Tout est diffusé'}</span></header>
    ${list.length ? `<ul class="chq">${list.slice(0, 4).map(l => `<li><strong>${esc(l.title)}</strong><small>${esc(l.lieu)} · publiée ${ago(l.created)}</small></li>`).join('')}</ul>
      ${list.length > 4 ? `<p class="muted chq__more">+ ${list.length - 4} autre${list.length - 4 > 1 ? 's' : ''} (10 par diffusion)</p>` : ''}
      <button class="btn btn--dark btn--block" type="button" id="chSend"><i data-lucide="send"></i> Diffuser ${Math.min(10, list.length)} annonce${Math.min(10, list.length) > 1 ? 's' : ''} dans la chaîne</button>
      ${CH_AUTO === false ? '<p class="muted chq__mode"><i data-lucide="info"></i> Publication automatique pas encore branchée : le bouton prépare les messages, vous les collez dans la chaîne.</p>' : ''}`
      : `<p class="empty-line muted">Les nouvelles annonces apparaissent ici. Un clic les publie dans la chaîne.</p>`}
    <a class="chq__open" href="${CHANNEL_URL}" target="_blank" rel="noopener">Ouvrir la chaîne <i data-lucide="arrow-up-right"></i></a>
    ${sent.length ? `<p class="muted chq__last">Dernière diffusion ${ago(sent[0].channelAt)}</p>` : ''}
  </section>`;
}
// Publication automatique (Whapi) branchée ? Lu une fois au chargement, sans secret
let CH_AUTO = null;
fetch(`${SB_URL}/functions/v1/channel-broadcast`, { headers: { apikey: SB_KEY } }).then(r => r.json()).then(d => { CH_AUTO = !!d.configured; if (location.hash.slice(1).split('/')[0] === 'vue' || !location.hash) render(); }).catch(() => {});

// Publication guidée : les messages (rédigés par le serveur) à copier un par un dans la chaîne,
// puis « C'est publié » enregistre la diffusion pour qu'elles quittent la file d'attente
async function channelManual(list, s) {
  const call = body => fetch(`${SB_URL}/functions/v1/channel-broadcast`, { method: 'POST', headers: { apikey: SB_KEY, Authorization: `Bearer ${s.access_token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());
  let d;
  try { d = await call({ action: 'preview', ids: list.map(l => l.id) }); } catch { d = {}; }
  const items = d.items && d.items.length ? d.items : list.map(l => ({ id: l.id, title: l.title, text: channelMsg(l) }));
  openPanel('Publier dans la chaîne', `
    <ol class="chm__steps">
      <li><strong>Copiez</strong> un message (bouton « Copier »).</li>
      <li><strong>Ouvrez la chaîne</strong> Cohabitt dans WhatsApp et collez-le comme nouvelle publication.</li>
      <li>Quand tout est publié, touchez <strong>« C’est publié »</strong>.</li>
    </ol>
    <ul class="chm">${items.map((x, i) => `<li class="chm__item"><pre class="chm__text" id="chm${i}">${esc(x.text)}</pre>
      <button type="button" class="btn btn--ghost btn--sm" data-chm-copy="${i}"><i data-lucide="clipboard-copy"></i> Copier</button></li>`).join('')}</ul>
    <p class="muted chm__note"><i data-lucide="info"></i> Pour publier automatiquement en un clic, il faut brancher Whapi.Cloud (secrets WHAPI_TOKEN et WHAPI_CHANNEL_ID dans Supabase).</p>`,
    `<a class="btn btn--ghost" href="${CHANNEL_URL}" target="_blank" rel="noopener"><i data-lucide="external-link"></i> Ouvrir la chaîne</a>
     <button type="button" class="btn btn--dark" id="chmDone"><i data-lucide="check"></i> C’est publié</button>`);
  $$('[data-chm-copy]').forEach(b => b.addEventListener('click', async () => {
    const t = items[+b.dataset.chmCopy].text;
    let ok = false;
    try { await navigator.clipboard.writeText(t); ok = true; } catch {
      const r = document.createRange(); r.selectNodeContents($(`#chm${b.dataset.chmCopy}`)); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
      try { ok = document.execCommand('copy'); } catch {}
    }
    b.innerHTML = ok ? '<i data-lucide="check"></i> Copié' : '<i data-lucide="info"></i> Sélectionné : copiez-le'; b.classList.toggle('is-done', ok); icons();
    toast(ok ? 'Message copié : collez-le dans la chaîne' : 'Texte sélectionné : faites Copier', ok ? 'clipboard-copy' : 'info');
  }));
  $('#chmDone').addEventListener('click', async e => {
    e.currentTarget.disabled = true;
    let r = {};
    try { r = await call({ action: 'mark', ids: items.map(x => x.id) }); } catch {}
    if (!r.ok) { e.currentTarget.disabled = false; return toast('Enregistrement impossible, réessayez', 'circle-alert'); }
    panel.close(); await load(); render();
    toast(`${r.marked} annonce${r.marked > 1 ? 's' : ''} notée${r.marked > 1 ? 's' : ''} comme diffusée${r.marked > 1 ? 's' : ''}`, 'circle-check');
  });
}

async function channelSend(btn) {
  const list = toChannel().slice(0, 10);
  if (!list.length) return;
  btn.disabled = true; btn.innerHTML = '<i data-lucide="loader"></i> Diffusion en cours…'; icons();
  const s = await COLOC_AUTH.refresh(false);
  if (!s) return location.replace('connexion-admin.html?expired=1');
  let r, d;
  try { r = await fetch(`${SB_URL}/functions/v1/channel-broadcast`, { method: 'POST', headers: { apikey: SB_KEY, Authorization: `Bearer ${s.access_token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'broadcast', ids: list.map(l => l.id) }) }); d = await r.json().catch(() => ({})); }
  catch { d = { error: 'network' }; }
  if (d.ok) { await load(); render(); return toast(d.failed ? `${d.sent} diffusée${d.sent > 1 ? 's' : ''}, ${d.failed} en échec : réessayez` : `${d.sent} annonce${d.sent > 1 ? 's' : ''} diffusée${d.sent > 1 ? 's' : ''} dans la chaîne`, d.failed ? 'triangle-alert' : 'circle-check'); }
  if (d.error === 'not_configured') { CH_AUTO = false; render(); return channelManual(list, s); }
  render();
  toast(d.error === 'forbidden' ? 'Compte non administrateur' : 'Diffusion impossible pour le moment, réessayez', 'circle-alert');
}

/* ---- Vue d’ensemble ---- */
// Chiffre d'affaires : période affichée en tête de la vue d'ensemble
const REV_P = [['today', 'Aujourd’hui'], ['d7', '7 jours'], ['d30', '30 jours'], ['month', 'Ce mois-ci'], ['all', 'Depuis le lancement']];
let revPeriod = 'month';
function revWindow(k) {
  const now = Date.now(), sod = new Date(); sod.setHours(0, 0, 0, 0);
  if (k === 'today') return { from: sod.getTime(), to: now, pf: sod.getTime() - DAY, pt: now - DAY, vs: 'par rapport à hier à la même heure' };
  if (k === 'd7' || k === 'd30') { const n = k === 'd7' ? 7 : 30; return { from: now - n * DAY, to: now, pf: now - 2 * n * DAY, pt: now - n * DAY, vs: `par rapport aux ${n} jours précédents` }; }
  if (k === 'month') { const m = new Date(sod); m.setDate(1); const pm = new Date(m); pm.setMonth(pm.getMonth() - 1); return { from: m.getTime(), to: now, pf: pm.getTime(), pt: pm.getTime() + (now - m.getTime()), vs: 'par rapport au mois dernier à la même date' }; }
  return { from: 0, to: now };
}
const REV_AUD = [['own', '#1F3D2B'], ['sk', '#7F9A3A'], ['contact', '#C9E07A']];
const icoBox = (ico, tone = '') => `<span class="ibox${tone ? ` ibox--${tone}` : ''}"><i data-lucide="${ico}"></i></span>`;
const pillSel = (id, label, opts, cur) => `<span class="psel"><select id="${id}" aria-label="${label}">${opts.map(([k, t]) => `<option value="${k}"${k === cur ? ' selected' : ''}>${t}</option>`).join('')}</select></span>`;
// Graduation ronde juste au-dessus d'un montant : 1, 2, 4, 5, 8 ou 10 × une puissance de 10
const niceMax = v => { if (v <= 0) return 0; const p = 10 ** Math.floor(Math.log10(v)); return [1, 2, 4, 5, 8, 10].find(m => m * p >= v) * p; };
function finCard() {
  const w = revWindow(revPeriod);
  const inW = (p, a, b) => p.at >= a && p.at < b, sum = l => l.reduce((a, p) => a + p.amount, 0);
  const paid = DB.payments.filter(p => p.status === 'paid');
  const cur = paid.filter(p => inW(p, w.from, w.to)), ca = sum(cur);
  const prev = w.pf != null ? sum(paid.filter(p => inW(p, w.pf, w.pt))) : null;
  const delta = prev ? Math.round((ca - prev) / prev * 100) : null;
  const refunded = sum(DB.payments.filter(p => p.status === 'refunded' && inW(p, w.from, w.to)));
  const pendList = DB.payments.filter(p => p.status === 'pending'), pend = sum(pendList);
  const chip = delta != null ? `<span class="fin-chip ${delta >= 0 ? 'is-up' : 'is-down'}">${delta >= 0 ? '+' : ''}${fmt(delta)} %</span>` : prev === 0 && ca ? '<span class="fin-chip is-up">Premières ventes</span>' : '';
  const audOf = id => (PRODUCTS.find(p => p[0] === id) || [])[3];
  const seg = REV_AUD.map(([k, color]) => ({ k, color, v: sum(cur.filter(p => audOf(p.product) === k)) }));
  // Jauge : encaissé par public, puis en hachuré ce qui attend la confirmation de SasPay
  const max = niceMax(ca + pend), pc = v => (max ? v / max * 100 : 0), at = pc(ca + pend / 2);
  return `<section class="card bd-top" aria-labelledby="finTitle">
    <header class="bd-head"><h2 id="finTitle">${icoBox('wallet', 'lime')} Chiffre d’affaires</h2>${pillSel('revSel', 'Période', REV_P, revPeriod)}</header>
    <div class="bd-num"><p class="big flow__value">${fmt(ca)} <small>FCFA</small></p>${chip}</div>
    <p class="muted bd-sub">${delta != null ? `${esc(w.vs.replace(/^par rapport /, 'Par rapport '))} · ` : ''}<b>${fmt(cur.length)}</b> vente${cur.length > 1 ? 's' : ''}${cur.length ? `, panier moyen <b>${fmt(ca / cur.length)} F</b>` : ''}${refunded ? ` · remboursé ${fmt(refunded)} F` : ''}</p>
    <div class="gauge">
      <div class="gauge__bar" role="img" aria-label="Encaissé ${fmt(ca)} FCFA, en attente ${fmt(pend)} FCFA">${seg.filter(x => x.v).map(x => `<i style="width:${pc(x.v)}%;background-color:${x.color}"></i>`).join('')}${pend ? `<i class="is-pend" style="width:${pc(pend)}%"></i>` : ''}</div>
      <div class="gauge__axis" aria-hidden="true">${[0, .25, .5, .75, 1].map(t => `<span>${max ? fmt(max * t) : t ? '' : '0'}</span>`).join('')}</div>
      ${pend ? `<span class="gauge__stem" style="left:${at}%" aria-hidden="true"></span><a class="gauge__call" href="#paiements" style="left:clamp(84px, ${at}%, calc(100% - 84px))">En attente <b>${fmt(pend)} F</b><em>${pendList.length}</em></a>` : ''}
    </div>
    <dl class="figs">${seg.map(x => `<div><dt><i style="background:${x.color}"></i>${AUD[x.k]}</dt><dd>${fmt(x.v)} F</dd></div>`).join('')}</dl>
  </section>`;
}

/* Courbe lissée : ne descend jamais sous zéro et passe par chaque point */
const CURVES = {};
function curve(id, D, { label, unit, count, ticks, W = 420 }) {
  CURVES[id] = { D, unit, count };
  const H = 178, px = 8, pt = 30, pb = 26, n = D.length, bw = (W - 2 * px) / n;
  const max = Math.max(...D.map(d => d.total)), base = H - pb;
  const X = i => px + i * bw + bw / 2, Y = v => (max ? base - (base - pt) * v / max : base);
  const line = D.map((d, i) => { if (!i) return `M${X(0).toFixed(1)},${Y(d.total).toFixed(1)}`; const m = ((X(i - 1) + X(i)) / 2).toFixed(1); return `C${m},${Y(D[i - 1].total).toFixed(1)} ${m},${Y(d.total).toFixed(1)} ${X(i).toFixed(1)},${Y(d.total).toFixed(1)}`; }).join('');
  const top = max ? D.map(d => d.total).lastIndexOf(max) : -1;
  const cols = D.map((d, i) => `<g class="ch-col" data-i="${i}"><rect x="${(px + i * bw).toFixed(1)}" y="0" width="${bw.toFixed(1)}" height="${H}" class="ch-hit"/><line class="ch-cross" x1="${X(i).toFixed(1)}" x2="${X(i).toFixed(1)}" y1="${pt - 12}" y2="${base}"/><circle class="ch-dot" cx="${X(i).toFixed(1)}" cy="${Y(d.total).toFixed(1)}" r="4.5"/></g>`).join('');
  const cx = top >= 0 ? X(top) : 0;
  return `<div class="chart curve" data-chart="${id}"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">
    <defs><pattern id="${id}P" width="7" height="7" patternUnits="userSpaceOnUse"><circle cx="1.5" cy="1.5" r="1" fill="#1F3D2B" opacity=".3"/></pattern>
      <radialGradient id="${id}R" gradientUnits="userSpaceOnUse" cx="${cx}" cy="${base - 55}" r="95"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#000"/></radialGradient><mask id="${id}M"><rect width="${W}" height="${H}" fill="url(#${id}R)"/></mask>
      <linearGradient id="${id}A" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#C9E07A" stop-opacity=".5"/><stop offset="1" stop-color="#C9E07A" stop-opacity="0"/></linearGradient></defs>
    ${top >= 0 ? `<rect width="${W}" height="${base}" fill="url(#${id}P)" mask="url(#${id}M)"/>` : ''}
    <line class="ch-grid" x1="${px}" x2="${W - px}" y1="${base}" y2="${base}"/>
    <path class="ch-area" d="${line}L${X(n - 1).toFixed(1)},${base}L${X(0).toFixed(1)},${base}Z" fill="url(#${id}A)"/><path class="ch-line" pathLength="1" d="${line}"/>
    ${top >= 0 ? `<circle class="ch-peak" cx="${cx}" cy="${Y(max)}" r="4"/><text class="ch-top" x="${Math.min(W - 40, Math.max(40, cx))}" y="${pt - 14}" text-anchor="middle">${fmt(max)}${unit === 'FCFA' ? ' F' : ''}</text>` : ''}
    ${ticks.map(i => `<text x="${Math.min(W - 16, Math.max(18, X(i)))}" y="${H - 6}" class="ch-tick" text-anchor="middle">${esc(D[i].short)}</text>`).join('')}${cols}</svg><div class="ch-tip" hidden></div></div>`;
}
const last30 = pick => Array.from({ length: 30 }, (_, i) => {
  const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (29 - i));
  const from = d.getTime(), e = new Date(d); e.setDate(e.getDate() + 1);
  return { from, label: dFr(from, { weekday: 'long', day: 'numeric', month: 'long' }), short: i === 29 ? 'Auj.' : dFr(from), ...pick(from, e.getTime()) };
});
const T30 = [0, 7, 14, 21, 29];

// Évolution des ventes : total cumulé de la période, comparé à la période d'avant
let chartMode = 'd30';
function flowCard() {
  const paid = DB.payments.filter(p => p.status === 'paid'), now = new Date(), m12 = chartMode === 'm12', N = m12 ? 12 : 30;
  const sumOf = (from, to) => { const ps = paid.filter(p => p.at >= from && p.at < to); return { v: ps.reduce((a, p) => a + p.amount, 0), n: ps.length }; };
  const start = i => (m12 ? new Date(now.getFullYear(), now.getMonth() - 11 + i, 1) : new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29 + i));
  let cum = 0, pcum = 0;
  const D = Array.from({ length: N }, (_, i) => {
    const d = start(i), c = sumOf(d.getTime(), start(i + 1).getTime()), p = sumOf(start(i - N).getTime(), start(i - N + 1).getTime());
    cum += c.v; pcum += p.v;
    return { label: m12 ? d.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }) : dFr(d, { weekday: 'long', day: 'numeric', month: 'long' }), day: c.v, n: c.n, total: cum, prev: pcum };
  });
  const span = m12 ? '12 derniers mois' : '30 derniers jours', delta = pcum ? Math.round((cum - pcum) / pcum * 100) : null;
  D.forEach(d => { d.note = `${m12 ? 'Ce mois' : 'Ce jour'} : ${fmt(d.day)} F${pcum ? ` · période d’avant : ${fmt(d.prev)} F` : ''}`; });
  CURVES.cvCa = { D, unit: 'F cumulés' };
  const W = 400, H = 190, pt = 48, base = H - 10, px = 6, max = Math.max(cum, pcum), X = i => px + i * (W - 2 * px) / (N - 1), Y = v => (max ? base - (base - pt) * v / max : base);
  const path = k => D.map((d, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(d[k]).toFixed(1)}`).join('');
  const last = D[N - 1], bw = (W - 2 * px) / (N - 1);
  return `<section class="card bd-top" aria-labelledby="flowTitle">
    <header class="bd-head"><h2 id="flowTitle">${icoBox('trending-up', 'brume')} Évolution des ventes</h2>${pillSel('flowSel', 'Échelle du graphique', [['d30', '30 jours'], ['m12', '12 mois']], chartMode)}</header>
    <div class="bd-num"><p class="big flow__value">${fmt(cum)} <small>FCFA</small></p>${delta != null ? `<span class="fin-chip ${delta >= 0 ? 'is-up' : 'is-down'}">${delta >= 0 ? '+' : ''}${fmt(delta)} %</span>` : ''}</div>
    <p class="muted bd-sub">Total cumulé, ${span}</p>
    <div class="chart race" data-chart="cvCa"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Ventes cumulées, ${span} : ${fmt(cum)} FCFA${pcum ? `, contre ${fmt(pcum)} FCFA sur la période précédente` : ''}">
      <defs><linearGradient id="raceA" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#BFE3DF" stop-opacity=".75"/><stop offset="1" stop-color="#BFE3DF" stop-opacity="0"/></linearGradient></defs>
      <line class="ch-grid" x1="0" x2="${W}" y1="${base}" y2="${base}"/>
      ${max ? `<path class="ch-area" d="${path('total')}L${X(N - 1)},${base}L${X(0)},${base}Z" fill="url(#raceA)"/>` : ''}${pcum ? `<path class="ch-prev" d="${path('prev')}"/>` : ''}<path class="ch-line" pathLength="1" d="${path('total')}"/>
      <circle class="ch-peak" cx="${X(N - 1)}" cy="${Y(last.total)}" r="4.5"/>
      ${D.map((d, i) => `<g class="ch-col" data-i="${i}"><rect class="ch-hit" x="${(X(i) - bw / 2).toFixed(1)}" y="0" width="${bw.toFixed(1)}" height="${H}"/><line class="ch-cross" x1="${X(i).toFixed(1)}" x2="${X(i).toFixed(1)}" y1="${pt - 12}" y2="${base}"/><circle class="ch-dot" cx="${X(i).toFixed(1)}" cy="${Y(d.total).toFixed(1)}" r="4.5"/></g>`).join('')}</svg>
      ${last.day ? `<span class="race__call" style="bottom:${((H - Y(last.total)) / H * 100 + 5).toFixed(1)}%">${m12 ? 'Ce mois-ci' : 'Aujourd’hui'} <b>+${fmt(last.day)} F</b></span>` : ''}<div class="ch-tip" hidden></div></div>
    <div class="race__foot"><span>${m12 ? D[0].label : dFr(start(0))}</span><ul><li><i></i>Cette période</li>${pcum ? '<li><i class="is-prev"></i>Celle d’avant</li>' : ''}</ul><span>${m12 ? 'ce mois-ci' : 'aujourd’hui'}</span></div>
    <details class="rev__data"><summary>Voir en tableau</summary>
      <table class="tbl tbl--compact"><thead><tr><th>${m12 ? 'Mois' : 'Jour'}</th><th class="num">Paiements</th><th class="num">Montant (FCFA)</th></tr></thead>
      <tbody>${D.slice().reverse().map(d => `<tr><td>${esc(d.label)}</td><td class="num">${d.n}</td><td class="num">${fmt(d.day)}</td></tr>`).join('')}</tbody></table>
    </details>
  </section>`;
}
function signupCard() {
  const D = last30((a, b) => ({ total: DB.users.filter(u => u.since >= a && u.since < b).length }));
  const sum = D.reduce((a, d) => a + d.total, 0), wk = D.slice(-7).reduce((a, d) => a + d.total, 0), since = NOW - 30 * DAY;
  const unlocks = DB.unlocks.filter(u => u.at >= since).length, rented = DB.resa.filter(r => r.state === 'rented' && r.closedAt >= since).length;
  CURVES.cvSg = { D, unit: 'inscription(s)' };
  const W = 300, H = 96, bw = W / 30, max = Math.max(1, ...D.map(d => d.total));
  return `<section class="card bd-top" aria-labelledby="sgTitle">
    <header class="bd-head"><h2 id="sgTitle">${icoBox('users', 'peche')} Inscriptions</h2><a class="round-link" href="#utilisateurs" aria-label="Voir les utilisateurs"><i data-lucide="arrow-right"></i></a></header>
    <div class="bd-num"><p class="big flow__value">${fmt(sum)} </p>${wk ? `<span class="fin-chip is-up">+${fmt(wk)} en 7 jours</span>` : ''}</div>
    <p class="muted bd-sub">Nouveaux comptes, 30 derniers jours</p>
    <div class="chart ubars" data-chart="cvSg"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Inscriptions par jour, 30 derniers jours : ${sum}, dont ${wk} ces 7 derniers jours">
      <defs><linearGradient id="ubG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#C9E07A"/><stop offset="1" stop-color="#7F9A3A"/></linearGradient></defs>
      ${D.map((d, i) => { const h = d.total ? 14 + (H - 14) * d.total / max : 7; return `<g class="ch-col" data-i="${i}"><rect class="ch-hit" x="${i * bw}" y="0" width="${bw}" height="${H}"/><rect class="ch-bar${i > 22 ? ' is-new' : ''}" x="${(i * bw + 1.5).toFixed(1)}" y="${(H - h).toFixed(1)}" width="${bw - 3}" height="${h.toFixed(1)}" rx="3.5"/></g>`; }).join('')}</svg><div class="ch-tip" hidden></div></div>
    <div class="people"><dl class="figs"><div><dt>Visiteurs</dt><dd>${DB.visits ? fmt(DB.visits.d30.visitors) : '–'}</dd></div><div><dt>Contacts débloqués</dt><dd>${fmt(unlocks)}</dd></div><div><dt>Logements loués</dt><dd>${fmt(rented)}</dd></div></dl>
      <a href="#visiteurs">Voir les visiteurs du site <i data-lucide="arrow-right"></i></a></div>
  </section>`;
}
const onlineListings = () => DB.listings.filter(l => l.status === 'published' && !isExpired(l));
const openResas = () => onlineListings().filter(l => avail(l).s === 'reserve').sort((a, b) => avail(a).until - avail(b).until);
// Tout ce qui attend une décision de l'équipe
function todoList() {
  return [
    ...DB.verifs.filter(v => v.status === 'pending').map(v => ({ at: v.at, ico: 'id-card', tone: 'wait', text: `${VKIND[v.kind]} à vérifier`, sub: `${v.prenom}${v.listingTitle ? ` · ${v.listingTitle}` : ''}`, go: '#verifications' })),
    ...DB.listings.filter(l => l.status === 'published' && expiresSoon(l) && l.until - NOW < 3 * DAY).map(l => ({ at: l.until, ico: 'clock-3', tone: 'wait', text: `Annonce qui expire dans ${leftTxt(l.until)}`, sub: l.title, go: `#annonces/${l.id}` })),
    ...openResas().filter(l => avail(l).until - NOW < 12 * 36e5).map(l => ({ at: NOW, ico: 'hourglass', tone: 'wait', text: `Réservation qui expire dans ${leftTxt(avail(l).until)}`, sub: l.title, go: `#annonces/${l.id}` })),
    ...DB.reports.filter(r => r.status === 'open').map(r => ({ at: r.at, ico: 'flag', tone: 'bad', text: `Signalement « ${r.reason} »`, sub: listing(r.listing)?.title, go: '#signalements' })),
    ...DB.users.filter(u => u.id_status === 'pending').map(u => ({ at: u.since, ico: 'id-card', tone: 'wait', text: 'Pièce d’identité à valider', sub: u.name, go: `#utilisateurs/${u.id}` })),
    ...DB.payments.filter(p => p.status === 'pending').map(p => ({ at: p.at, ico: 'wallet', tone: 'wait', text: 'Paiement en attente de confirmation', sub: `${fmt(p.amount)} FCFA · ${p.label || ''}`, go: '#paiements' })),
  ].sort((a, b) => (b.tone === 'bad') - (a.tone === 'bad') || b.at - a.at);
}
// Pastilles du bandeau et bouton « À traiter », visibles sur toutes les sections
function bandStats() {
  const wk = NOW - 7 * DAY, on = onlineListings(), nl = on.filter(l => l.created >= wk).length, nu = DB.users.filter(u => u.since >= wk).length;
  const st = (n, one, many, chip, ico) => `<li><i data-lucide="${ico}"></i>${loaded ? `<b>${fmt(n)}</b>` : '–'} ${n > 1 ? many : one}${loaded && chip ? `<em title="7 derniers jours">+${chip}</em>` : ''}</li>`;
  $('#bandStats').innerHTML = st(on.length, 'annonce en ligne', 'annonces en ligne', nl, 'home') + st(DB.users.length, 'utilisateur', 'utilisateurs', nu, 'users')
    + (DB.visits ? st(DB.visits.d1.visitors, 'visiteur aujourd’hui', 'visiteurs aujourd’hui', 0, 'eye') : '');
  const todo = loaded ? todoList() : [], b = $('#ccTodo');
  b.hidden = !loaded; b.href = todo.length ? todo[0].go : '#annonces'; b.classList.toggle('is-calm', !todo.length);
  b.innerHTML = todo.length ? `À traiter <em>${todo.length}</em><i data-lucide="arrow-right"></i>` : '<i data-lucide="circle-check"></i> Tout est à jour';
}
VIEWS.vue = () => {
  const paid30 = DB.payments.filter(p => p.status === 'paid' && p.at >= NOW - 30 * DAY), rev30 = paid30.reduce((a, p) => a + p.amount, 0);
  const active = onlineListings().filter(l => avail(l).s !== 'loue').length, resas = openResas(), todo = todoList();
  const byProd = PRODUCTS.map(([k, , name, aud]) => { const ps = paid30.filter(p => p.product === k); return { label: `${AUD[aud]} · ${name}`, n: ps.length, total: ps.reduce((a, p) => a + p.amount, 0) }; });
  const recent = DB.listings.slice().sort((a, b) => b.created - a.created).slice(0, 6);
  const KICO = { recherche: 'users', location: 'home', coloc: 'bed-double' };

  // Priorité du jour : la carte mise en avant en haut de page
  const feeOpen = DB.reports.filter(r => r.status === 'open' && r.reason === 'Demande d’argent avant la visite');
  const verifPending = DB.verifs.filter(v => v.status === 'pending');
  const repOpen = DB.reports.filter(r => r.status === 'open');
  const oldest = list => list.length ? Math.min(...list.map(x => x.at)) : 0;
  const nbw = (n, one, many) => `${n} ${n > 1 ? many : one}`;
  const focus = feeOpen.length ? { kicker: 'Priorité absolue', n: feeOpen.length, title: `Signalement${feeOpen.length > 1 ? 's' : ''} de frais de visite`, meta: `Le plus ancien date de ${ago(oldest(feeOpen)).replace('il y a ', '')} · règle : masquer, rembourser, suspendre`, go: '#signalements', cta: 'Traiter les signalements', icon: 'flag' }
    : verifPending.length ? { kicker: 'Priorité du jour', n: verifPending.length, title: `Vérification${verifPending.length > 1 ? 's' : ''} en attente de votre décision`, meta: `La plus ancienne date de ${ago(oldest(verifPending)).replace('il y a ', '')} · objectif : sous 24 h`, go: '#verifications', cta: 'Ouvrir les vérifications', icon: 'shield-check' }
    : repOpen.length ? { kicker: 'Priorité du jour', n: repOpen.length, title: `Signalement${repOpen.length > 1 ? 's' : ''} ouvert${repOpen.length > 1 ? 's' : ''}`, meta: `Le plus ancien date de ${ago(oldest(repOpen)).replace('il y a ', '')}`, go: '#signalements', cta: 'Voir les signalements', icon: 'flag' }
    : { kicker: 'Tout est à jour', n: 0, title: 'Rien ne vous attend', meta: `${nbw(active, 'annonce en ligne', 'annonces en ligne')} · ${nbw(resas.length, 'réservation en cours', 'réservations en cours')}`, go: '#annonces', cta: 'Voir les annonces', icon: 'circle-check' };
  const secondary = [verifPending.length && focus.go !== '#verifications' ? ['#verifications', `Vérifications · ${verifPending.length}`] : null,
    repOpen.length && focus.go !== '#signalements' ? ['#signalements', `Signalements · ${repOpen.length}`] : null].filter(Boolean);

  return `
  <div class="bd">
    ${finCard()}
    ${flowCard()}
    ${signupCard()}

    <section class="card bd-ann" aria-labelledby="raTitle">
      <header class="bd-head bd-head--lg"><h2 id="raTitle">Dernières annonces</h2><div class="bd-acts"><a class="btn btn--ghost btn--sm" href="#annonces">Toutes les annonces</a><button class="btn btn--dark btn--sm" type="button" id="csvLast"><i data-lucide="download"></i> Exporter (CSV)</button></div></header>
      ${recent.length ? `<table class="tbl tbl--rows"><thead><tr><th>Annonce</th><th>Annonceur</th><th>Loyer</th><th>Publiée</th><th class="num">Vues</th><th>Statut</th></tr></thead><tbody>${recent.map(l => `<tr>
        <td><a class="cell-row" href="#annonces/${l.id}"><span class="cell-row__ico cell-row__ico--${l.kind}"><i data-lucide="${KICO[l.kind] || 'home'}"></i></span><span><strong>${esc(l.title)}</strong><small>${esc(l.lieu)}</small></span></a></td>
        <td>${esc(user(l.owner).name)}</td><td>${fmt(l.kind === 'recherche' ? l.per : l.total)} F</td><td>${dFr(l.created)}</td><td class="num">${fmt(l.views)}</td><td>${l.status === 'published' ? (isExpired(l) ? badge('expired') : availBadge(l, false)) : badge(l.status)}</td></tr>`).join('')}</tbody></table>` : '<p class="empty-line muted">Les nouvelles annonces s’afficheront ici.</p>'}
    </section>

    <section class="prio prio--${!focus.n ? 'brume' : focus.go === '#signalements' ? 'corail' : 'soleil'}" aria-labelledby="heroTitle">
      <h2 class="prio__title" id="heroTitle">${focus.kicker}</h2>
      <p class="prio__num">${focus.n}</p>
      <p class="prio__what">${focus.title}</p>
      <p class="prio__meta">${esc(focus.meta)}</p>
      <div class="prio__acts"><a class="btn btn--dark" href="${focus.go}">${focus.cta} <i data-lucide="arrow-right"></i></a>${secondary.map(([h, t]) => `<a class="prio__more" href="${h}">${t}</a>`).join('')}</div>
    </section>

    <section class="card bd-q" aria-labelledby="tdTitle">
      <header class="bd-head"><h2 id="tdTitle">${icoBox('inbox', 'soleil')} À traiter</h2>${todo.length ? `<span class="chip2 chip2--soleil">${todo.length}</span>` : ''}</header>
      ${todo.length ? `<ul class="todo2">${todo.slice(0, 5).map(t => `<li><a href="${t.go}"><span class="todo2__ico todo2__ico--${t.tone}"><i data-lucide="${t.ico}"></i></span><span class="todo2__main"><strong>${esc(t.text)}</strong><small>${esc(t.sub || '')}</small></span><span class="todo2__at">${t.at > NOW + 36e5 ? `dans ${leftTxt(t.at)}` : ago(t.at).replace('il y a ', '')}</span></a></li>`).join('')}</ul>${todo.length > 5 ? `<p class="card__more muted">+ ${todo.length - 5} autre${todo.length - 5 > 1 ? 's' : ''}</p>` : ''}` : '<p class="empty-line muted"><i data-lucide="circle-check"></i> Tout est à jour.</p>'}
    </section>
    ${channelCard()}
    <section class="card bd-q" aria-labelledby="svTitle">
      <header class="bd-head"><h2 id="svTitle">${icoBox('tags', 'lime')} Revenus par service</h2><p class="muted">30 jours</p></header>
      <ul class="svc">${byProd.filter(p => p.n).sort((a, b) => b.total - a.total).map(p => `<li><span><strong>${esc(p.label)}</strong><small>${p.n} vente${p.n > 1 ? 's' : ''}</small></span><span class="svc__val">${fmt(p.total)} F<span class="svc__bar"><i style="width:${rev30 ? Math.max(4, Math.round(p.total / rev30 * 100)) : 0}%"></i></span></span></li>`).join('') || '<li class="muted">Aucune vente sur la période.</li>'}</ul>
    </section>
    <section class="card bd-h" aria-labelledby="rsTitle">
      <header class="bd-head"><h2 id="rsTitle">${icoBox('calendar-clock', 'peche')} Réservations en cours</h2>${resas.length ? `<span class="chip2 chip2--peche">${resas.length}</span>` : ''}</header>
      ${resas.length ? `<ul class="resas">${resas.map(l => { const a = avail(l); return `<li><a href="#annonces/${l.id}"><span class="resas__main"><strong>${esc(l.title)}</strong><small>${esc(l.lieu)} · ${(a.final && (a.final.tenant ? 1 : 0) + (a.final.owner ? 1 : 0)) || 0}/2 confirmations</small>${resaMeter(a)}</span><span class="resas__left">${leftTxt(a.until)}</span></a></li>`; }).join('')}</ul>` : `<p class="empty-line muted">Aucune réservation en cours. Elles expirent après ${RESA_H} h sans confirmation.</p>`}
    </section>
    <section class="card bd-h" aria-labelledby="acTitle">
      <header class="bd-head"><h2 id="acTitle">${icoBox('history', 'brume')} Activité récente</h2></header>
      ${DB.log.length ? `<ul class="log">${DB.log.slice(0, 6).map(l => `<li><span>${esc(l.text)}${l.email ? `<small class="block muted">${esc(l.email)}</small>` : ''}</span><time>${ago(l.at).replace('il y a ', '')}</time></li>`).join('')}</ul>` : '<p class="empty-line muted">Vos actions (masquages, remboursements…) s’afficheront ici.</p>'}
    </section>
  </div>`;
};
VIEWS.vue.after = () => {
  $('#revSel').addEventListener('change', e => { revPeriod = e.target.value; render(); $('#revSel').focus({ preventScroll: true }); });
  $('#flowSel').addEventListener('change', e => { chartMode = e.target.value; render(); $('#flowSel').focus({ preventScroll: true }); });
  $('#chSend')?.addEventListener('click', e => channelSend(e.currentTarget));
  $('#csvLast').addEventListener('click', () => csv('dernieres-annonces', ['Annonce', 'Lieu', 'Annonceur', 'Loyer (FCFA)', 'Publiée le', 'Vues', 'Statut'],
    DB.listings.slice().sort((a, b) => b.created - a.created).slice(0, 6).map(l => [l.title, l.lieu, user(l.owner).name, l.kind === 'recherche' ? l.per : l.total, dIso(l.created), l.views, l.status === 'published' ? (isExpired(l) ? 'Expirée' : 'En ligne') : (STATUS[l.status] || [l.status])[0]])));
  chartHover();
};
function chartHover() {
  $$('[data-chart]').forEach(box => {
    const { D, unit, count } = CURVES[box.dataset.chart], tip = $('.ch-tip', box), cols = $$('.ch-col', box);
    cols.forEach((g, i) => {
      const show = () => {
        const d = D[i];
        tip.innerHTML = `<strong>${esc(d.label)}</strong><span>${fmt(d.total)} ${unit}</span>${count ? `<small>${d.n} paiement${d.n > 1 ? 's' : ''}</small>` : ''}${d.note ? `<small>${d.note}</small>` : ''}`;
        tip.hidden = false;
        const r = g.getBoundingClientRect(), c = box.getBoundingClientRect();
        tip.style.left = `${Math.min(c.width - tip.offsetWidth, Math.max(0, r.left - c.left + r.width / 2 - tip.offsetWidth / 2))}px`;
        cols.forEach(x => x.classList.toggle('is-hover', x === g));
      };
      g.addEventListener('mouseenter', show); g.addEventListener('click', show);
    });
    box.addEventListener('mouseleave', () => { tip.hidden = true; cols.forEach(x => x.classList.remove('is-hover')); });
  });
}

// Chiffres clés en tête de section : une carte teintée, les autres blanches
const kpiCard = (label, value, note = '', { id = '', tone = '' } = {}) => `<div class="kpi${tone ? ` kpi--${tone}` : ''}"><span class="kpi__label">${label}</span><span class="kpi__value"${id && ` id="${id}"`}>${value}</span><span class="kpi__delta">${note}</span></div>`;
const plur = (n, one, many = `${one}s`) => `${fmt(n)} ${n > 1 ? many : one}`;

/* ---- Annonces ---- */
let annFilter = 'dispo', annQuery = '';
VIEWS.annonces = () => {
  const F = [['dispo', 'En ligne'], ['expire', 'À échéance'], ['reserve', 'En réservation'], ['loue', 'Louées'], ['hidden', 'Masquées'], ['refused', 'Retirées']];
  const inTab = (l, k) => k === 'expire' ? l.status === 'published' && (isExpired(l) || expiresSoon(l))
    : ['dispo', 'reserve', 'loue'].includes(k) ? l.status === 'published' && !isExpired(l) && avail(l).s === k : l.status === k;
  const q = annQuery.toLowerCase();
  const rows = DB.listings.filter(l => inTab(l, annFilter) && (!q || (l.title + l.lieu + user(l.owner).name).toLowerCase().includes(q)))
    .sort((a, b) => annFilter === 'reserve' ? avail(a).until - avail(b).until : b.created - a.created);
  const on = onlineListings(), rents = on.filter(l => l.kind !== 'recherche' && l.total), soon = on.filter(expiresSoon).length;
  return `
  <div class="kpis">
    ${kpiCard('Vues des annonces', fmt(DB.listings.reduce((a, l) => a + l.views, 0)), '90 derniers jours', { tone: 'brume' })}
    ${kpiCard('Contacts débloqués', fmt(DB.listings.reduce((a, l) => a + l.unlocks, 0)), 'depuis le lancement')}
    ${kpiCard('Loyer moyen', `${fmt(rents.length ? rents.reduce((a, l) => a + l.total, 0) / rents.length : 0)} <small>F</small>`, plur(rents.length, 'logement en ligne', 'logements en ligne'))}
    ${kpiCard('Bientôt à échéance', fmt(soon), soon ? 'à renouveler par l’annonceur' : 'aucune pour l’instant', { tone: soon ? 'soleil' : '' })}
  </div>
  <div class="toolbar">
    <div class="seg-tabs" role="tablist" aria-label="Statut">${F.map(([k, t]) => `<button role="tab" type="button" data-f="${k}" aria-selected="${k === annFilter}">${t}<em>${DB.listings.filter(l => inTab(l, k)).length}</em></button>`).join('')}</div>
    <label class="search"><i data-lucide="search"></i><span class="sr-only">Rechercher</span><input type="search" id="annQ" placeholder="Titre, lieu, annonceur…" value="${esc(annQuery)}"></label>
    <button class="btn btn--dark btn--sm" type="button" id="csvAnn"><i data-lucide="download"></i> Exporter (CSV)</button>
  </div>
  <section class="card card--flush">
    ${rows.length ? `<table class="tbl tbl--rows"><thead><tr><th>Annonce</th><th>Annonceur</th><th class="num">Prix / mois</th><th>${annFilter === 'reserve' ? 'Fin de la réservation' : 'Publiée'}</th><th>Statut</th><th><span class="sr-only">Actions</span></th></tr></thead><tbody>
      ${rows.map(l => `<tr data-open="${l.id}" tabindex="0">
        <td><span class="cell-ann">${l.photos ? `<img src="${photo(l.photo)}" alt="" loading="lazy">` : `<span class="cell-ann__av cell-ann__av--${l.kind}"><i data-lucide="${{ recherche: 'users', coloc: 'bed-double' }[l.kind] || 'home'}"></i></span>`}<span><strong>${esc(l.title)}</strong><small>${KIND[l.kind] || ''} · ${esc(l.lieu)}${l.photos ? ` · ${l.photos} photos` : ''}</small></span></span></td>
        <td>${esc(user(l.owner).name)}<small class="block muted">${user(l.owner).role}</small></td>
        <td class="num">${fmt(l.kind === 'location' ? l.total : l.per)}<small class="block muted">${l.kind === 'location' ? 'loyer' : l.kind === 'recherche' ? 'budget / pers.' : `par pers. · total ${fmt(l.total)}`}</small></td>
        <td>${annFilter === 'reserve' ? `${dFr(avail(l).until, { weekday: 'short', day: 'numeric', month: 'short' })} · ${hFr(avail(l).until)}${resaMeter(avail(l))}` : annFilter === 'expire' ? `${isExpired(l) ? 'Expirée le' : 'Expire le'} ${dFr(l.until, { day: 'numeric', month: 'short' })}<small class="block muted">${l.unlocks} contact${l.unlocks > 1 ? 's' : ''} débloqué${l.unlocks > 1 ? 's' : ''}</small>` : `${dFr(l.created)}<small class="block muted">${l.unlocks} contact${l.unlocks > 1 ? 's' : ''} débloqué${l.unlocks > 1 ? 's' : ''}</small>`}</td>
        <td>${l.status === 'published' ? availBadge(l) : badge(l.status)}</td>
        <td class="act"><button class="btn btn--ghost btn--xs" type="button" data-open="${l.id}">Ouvrir</button></td>
      </tr>`).join('')}</tbody></table>` : `<p class="empty-line"><i data-lucide="inbox"></i> Aucune annonce dans « ${F.find(f => f[0] === annFilter)[1]} ».</p>`}
  </section>`;
};
VIEWS.annonces.after = () => {
  $('#csvAnn').addEventListener('click', () => csv('annonces',
    ['Identifiant', 'Titre', 'Type', 'Lieu', 'Ville', 'Loyer total (FCFA)', 'Par personne (FCFA)', 'Statut', 'Disponibilité', 'Annonceur', 'Téléphone', 'Publiée le', 'En ligne jusqu’au', 'Contacts débloqués', 'Exemple'],
    DB.listings.map(l => [l.id, l.title, KIND[l.kind] || l.kind, l.lieu, l.ville, l.total, Math.round(l.per), STATUS[l.status]?.[0] || l.status, { dispo: 'Disponible', reserve: 'En réservation', loue: 'Loué' }[avail(l).s],
      user(l.owner).name, user(l.owner).tel, dIso(l.created), dIso(l.until), l.unlocks, l.demo ? 'oui' : 'non'])));
  $$('[data-f]').forEach(b => b.addEventListener('click', () => { annFilter = b.dataset.f; render(); }));
  const q = $('#annQ');
  q.addEventListener('input', () => { annQuery = q.value; const pos = q.selectionStart; render(); const n = $('#annQ'); n.focus(); n.setSelectionRange(pos, pos); });
  $$('tr[data-open]').forEach(tr => {
    tr.addEventListener('click', e => { if (!e.target.closest('button')) openListing(tr.dataset.open); });
    tr.addEventListener('keydown', e => { if (e.key === 'Enter') openListing(tr.dataset.open); });
  });
  $$('button[data-open]').forEach(b => b.addEventListener('click', () => openListing(b.dataset.open)));
};
function openListing(id) {
  const l = listing(id); if (!l) return;
  const o = user(l.owner);
  const body = `
    ${l.photos ? `<img class="pn-photo" src="${photo(l.photo, 800, 480)}" alt="">` : ''}
    <div class="pn-row"><span class="pn-badges">${badge(l.status)}${l.status === 'published' ? availBadge(l) : ''}</span><span class="muted">Créée ${ago(l.created)}</span></div>
    <h3 class="pn-title">${esc(l.title)}</h3>
    <p class="muted">${KIND[l.kind] || ''} · ${esc(l.lieu)}</p>
    <dl class="pn-dl">
      ${l.kind === 'recherche' ? `<dt>Budget par personne</dt><dd>${fmt(l.per)} FCFA · ${l.colocs - 1} colocataire${l.colocs > 2 ? 's' : ''} recherché${l.colocs > 2 ? 's' : ''}</dd>`
        : `<dt>${l.kind === 'location' ? 'Loyer mensuel' : 'Loyer total'}</dt><dd>${fmt(l.total)} FCFA</dd>${l.colocs > 1 ? `<dt>Par personne</dt><dd>${fmt(l.per)} FCFA · ${l.colocs} colocataires</dd>` : ''}`}
      <dt>Annonceur</dt><dd>${esc(o.name)} · ${o.role}<small class="block muted">${tel(o.tel)} · identité ${STATUS[o.id_status][0].toLowerCase()}</small></dd>
      <dt>Publication</dt><dd>${l.paidWith === 'Cadeau de Noël' ? 'Annonce offerte' : 'Automatique après paiement'} · ${esc(l.paidWith || 'Une annonce')}<small class="block muted">${dFr(l.created, { day: 'numeric', month: 'long' })} à ${hFr(l.created)}</small></dd>
      ${l.status === 'published' ? `<dt>Audience</dt><dd>${l.views} vue${l.views > 1 ? 's' : ''} (90 jours) · ${l.unlocks} contacts débloqués</dd>` : ''}
      ${l.reason ? `<dt>Motif</dt><dd>${esc(l.reason)}</dd>` : ''}
      ${!l.demo && (DB.scores || {})[l.id] ? (() => { const sc = DB.scores[l.id]; return `<dt>Score de confiance</dt><dd>${sc.score} / 100<small class="block muted">${sc.declared === 'mandataire' ? 'Agence / mandataire · ' : sc.declared === 'proprietaire' ? 'Propriétaire · ' : ''}${sc.published} annonce${sc.published > 1 ? 's' : ''} publiée${sc.published > 1 ? 's' : ''} · ${sc.rented} location${sc.rented > 1 ? 's' : ''} conclue${sc.rented > 1 ? 's' : ''}${sc.cancel_rate != null ? ` · ${sc.cancel_rate} % d’annulation` : ''}${sc.reviews ? ` · ${String(sc.rating).replace('.', ',')}/5 (${sc.reviews} avis)` : ''}${sc.reply_hours != null ? ` · répond en ${Math.round(sc.reply_hours)} h` : ''}${sc.removed ? ` · ${sc.removed} annonce${sc.removed > 1 ? 's' : ''} retirée${sc.removed > 1 ? 's' : ''}` : ''}</small></dd>`; })() : ''}
      ${!l.demo ? `<dt>Niveau de confiance</dt><dd>${l.trust.level || 0} / 3<small class="block muted">Identité ${l.trust.identity ? 'vérifiée' : 'non vérifiée'} · ${l.kind === 'coloc' ? 'droit d’accueillir' : 'titre ou mandat'} ${l.trust.right === 'verified' ? 'vérifié' : l.trust.right === 'pending' ? 'en cours' : 'non fourni'} · logement ${l.housing ? 'vérifié' : 'non vérifié'}</small></dd>` : ''}
      ${!l.demo && l.until ? `<dt>En ligne jusqu’au</dt><dd>${dFr(l.until, { day: 'numeric', month: 'long' })}${isExpired(l) ? ' · <strong>expirée</strong> (plus visible sur le site)' : ''}</dd>` : ''}
    </dl>
    ${l.status === 'published' ? (() => { const a = avail(l); return `
    <section class="pn-avail">
      <h4 class="pn-h">Disponibilité</h4>
      ${a.s === 'reserve' ? `<p>Réservée${a.who ? ` par <strong>${esc(a.who)}</strong>` : ''} jusqu’au <strong>${dFr(a.until, { weekday: 'long', day: 'numeric', month: 'long' })} à ${hFr(a.until)}</strong>, soit encore ${leftTxt(a.until)}.</p>${resaMeter(a)}${steps(a)}<p class="muted small">Sans les deux confirmations de location avant cette heure, l’annonce redevient « Disponible » automatiquement.</p>`
        : a.s === 'loue' ? `<p>Location confirmée par les deux parties${a.at ? ` le ${dFr(a.at, { day: 'numeric', month: 'long' })}` : ''}. L’annonce est retirée du site.</p>`
        : `<p>Visible sur le site.${a.requests ? ` ${a.requests} demande${a.requests > 1 ? 's' : ''} de réservation en attente de l’annonceur.` : ''}${a.expired ? ` La dernière réservation a expiré le ${dFr(a.expired, { day: 'numeric', month: 'long' })} sans confirmation.` : ''}</p>`}
      <p class="muted small"><i data-lucide="refresh-cw"></i> Confirmations faites sur le site par les deux parties.</p>
    </section>`; })() : ''}
`;
  const foot = {
    published: `${!l.demo ? `<button class="btn btn--ghost" type="button" data-act="housing"><i data-lucide="shield-check"></i> ${l.housing ? 'Retirer « logement vérifié »' : 'Logement vérifié'}</button>` : ''}${!l.demo ? `<button class="btn btn--ghost" type="button" data-act="extend"><i data-lucide="calendar-check"></i> Prolonger de 30 jours</button>` : ''}${avail(l).s !== 'dispo' ? '<button class="btn btn--ghost" type="button" data-act="free"><i data-lucide="rotate-ccw"></i> Remettre disponible</button>' : ''}<button class="btn btn--ghost" type="button" data-act="hide"><i data-lucide="eye-off"></i> Masquer</button><button class="btn btn--ghost" type="button" data-act="refuse"><i data-lucide="ban"></i> Retirer</button><a class="btn btn--ghost" href="index.html" target="_blank"><i data-lucide="external-link"></i> Voir sur le site</a>`,
    refused: `<button class="btn btn--dark" type="button" data-act="republish">Remettre en ligne</button>`,
    hidden: `<button class="btn btn--dark" type="button" data-act="republish">Republier</button>`,
  }[l.status];
  openPanel('Annonce', body, foot);
  $$('[data-act]', panel).forEach(b => b.addEventListener('click', () => listingAction(l, b.dataset.act)));
  if (!l.demo) loadPhotoProofs(l);
}
// Preuves des photos : date, source, position GPS exacte (visible ici seulement), doublons
async function loadPhotoProofs(l) {
  let pr; try { pr = await adminRpc('admin_photo_proofs', { p_listing: l.id }); } catch { return; }
  const dl = $('#panelBody .pn-dl'); if (!dl || !panel.open) return;
  const SRC = { camera: 'appareil photo Cohabitt', exif: 'données d’origine (EXIF)' };
  const html = !pr || !pr.length
    ? '<p class="muted">Aucune preuve envoyée (annonce publiée avant les photos vérifiées, ou photos sans empreinte).</p>'
    : `<ul class="mini proofs">${pr.map(x => `<li><span><strong>Photo ${x.idx + 1}</strong> ${x.ok ? badge('paid', 'Vérifiée') : x.dup_of ? badge('failed', 'Doublon') : badge('pending', 'Non vérifiée')}
        <small class="block muted">${x.source ? SRC[x.source] : 'aucune date'}${x.taken_at ? ` · prise le ${dFr(ms(x.taken_at), { day: 'numeric', month: 'long', year: 'numeric' })} à ${hFr(ms(x.taken_at))}` : ''}${x.km != null ? ` · à ${String(x.km).replace('.', ',')} km du quartier` : ''}${x.accuracy ? ` · précision ${Math.round(x.accuracy)} m` : ''}</small>
        ${x.dup_of ? `<small class="block is-error">Même photo que l’annonce ${esc(listing(x.dup_of)?.title || x.dup_of)}</small>` : ''}</span>
        ${x.lat != null ? `<a class="btn btn--ghost btn--xs" href="https://www.google.com/maps?q=${x.lat},${x.lng}" target="_blank" rel="noopener"><i data-lucide="map-pin"></i> Carte</a>` : ''}</li>`).join('')}</ul>`;
  dl.insertAdjacentHTML('afterend', `<section class="pn-proofs"><h4 class="pn-sub">Photos vérifiées</h4>${html}</section>`);
  icons();
}
window.act = act;
function listingAction(l, act) {
  const done = (msg, log) => { logAction(log); save(); panel.close(); render(); toast(msg); };
  if (act === 'refuse' || act === 'hide') {
    const refuse = act === 'refuse';
    return confirmBox({
      title: refuse ? 'Retirer l’annonce' : 'Masquer l’annonce',
      body: `<p>${refuse ? 'Les annonces sont publiées sans validation : le retrait sert en cas de fraude ou de règles non respectées. L’annonceur est prévenu par WhatsApp avec le motif.' : 'L’annonce ne sera plus visible sur le site.'}</p>
        <label class="field"><span>Motif</span><select name="reason">${(refuse ? ['Logement non conforme à l’annonce', 'Contenu interdit', 'Doublon', 'Demande d’argent avant la visite', 'Fausse annonce ou photos trompeuses'] : ['Signalée comme déjà louée', 'Signalements répétés', 'Demande de l’annonceur']).map(r => `<option>${r}</option>`).join('')}</select></label>
        ${refuse ? '<label class="check"><input type="checkbox" name="refund" checked><span>Restituer le crédit de publication à l’annonceur <small class="block muted">Règle : une annonce refusée rend son crédit. À décocher en cas de fraude.</small></span></label>' : ''}`,
      ok: refuse ? 'Retirer' : 'Masquer', danger: true,
      onOk: fd => { const reason = fd.get('reason'); const back = !!(refuse && fd.get('refund') && !l.demo); window.act('admin_set_listing', { p_id: l.id, p_status: refuse ? 'refused' : 'hidden', p_reason: reason, p_restore: back }, refuse ? (back ? 'Annonce retirée, crédit restitué' : 'Annonce retirée') : 'Annonce masquée', `${refuse ? 'Annonce retirée' : 'Annonce masquée'} : ${l.title} (${reason})${back ? ' · crédit restitué' : ''}`); },
    });
  }
  if (act === 'free') {
    return confirmBox({ title: 'Remettre l’annonce disponible', ok: 'Remettre disponible',
      body: '<p>À utiliser seulement en cas d’erreur ou de litige : la réservation ou la location en cours sera annulée et l’annonce réapparaîtra sur le site.</p>',
      onOk: () => window.act('admin_free_listing', { p_id: l.id }, 'Annonce remise disponible') });
  }
  if (act === 'housing') return confirmBox({ title: l.housing ? 'Retirer la vérification du logement' : 'Marquer le logement comme vérifié', ok: 'Confirmer',
    body: l.housing ? '<p>Le niveau de confiance de l’annonce baissera.</p>' : '<p>À cocher après une visite ou un appel vidéo confirmant que le logement existe et correspond à l’annonce (photos, adresse, équipements).</p>',
    onOk: () => window.act('admin_set_housing', { p_id: l.id, p_verified: !l.housing }, l.housing ? 'Vérification du logement retirée' : 'Logement marqué vérifié') });
  if (act === 'extend') return window.act('admin_extend_listing', { p_id: l.id, p_days: 30 }, 'Annonce prolongée de 30 jours');
  if (act === 'republish') return window.act('admin_set_listing', { p_id: l.id, p_status: 'published' }, 'Annonce remise en ligne', `Annonce remise en ligne : ${l.title}`);
}

/* ---- Utilisateurs ---- */
let usrFilter = 'all', usrQuery = '';
VIEWS.utilisateurs = () => {
  const F = [['all', 'Tous'], ['pending', 'Identité à valider'], ['suspended', 'Suspendus']];
  const q = usrQuery.toLowerCase();
  const rows = DB.users.filter(u => (usrFilter === 'all' || (usrFilter === 'pending' ? u.id_status === 'pending' : u.suspended)) && (!q || (u.name + u.tel).toLowerCase().includes(q))).sort((a, b) => b.since - a.since);
  const spent = id => DB.payments.filter(p => p.user === id && p.status === 'paid').reduce((a, p) => a + p.amount, 0);
  const nw = DB.users.filter(u => u.since >= NOW - 7 * DAY).length, idOk = DB.users.filter(u => u.id_status === 'verified').length;
  const owners = new Set(DB.listings.map(l => l.owner)), withAd = DB.users.filter(u => owners.has(u.id)).length, buyers = new Set(DB.payments.filter(p => p.status === 'paid').map(p => p.user)).size;
  const part = n => `${DB.users.length ? Math.round(n / DB.users.length * 100) : 0} % des comptes`;
  const tone = u => ({ 'Propriétaire': 'lime', 'Cherche des colocataires': 'peche' }[u.role] || 'brume');
  return `
  <div class="kpis">
    ${kpiCard('Nouveaux comptes', fmt(nw), '7 derniers jours', { tone: 'peche' })}
    ${kpiCard('Ont publié une annonce', fmt(withAd), part(withAd))}
    ${kpiCard('Ont déjà payé', fmt(buyers), part(buyers))}
    ${kpiCard('Identité vérifiée', fmt(idOk), part(idOk))}
  </div>
  <div class="toolbar">
    <div class="seg-tabs" role="tablist" aria-label="Filtre">${F.map(([k, t]) => `<button role="tab" type="button" data-uf="${k}" aria-selected="${k === usrFilter}">${t}<em>${k === 'all' ? DB.users.length : k === 'pending' ? DB.users.filter(u => u.id_status === 'pending').length : DB.users.filter(u => u.suspended).length}</em></button>`).join('')}</div>
    <label class="search"><i data-lucide="search"></i><span class="sr-only">Rechercher</span><input type="search" id="usrQ" placeholder="Nom ou numéro…" value="${esc(usrQuery)}"></label>
    <button class="btn btn--dark btn--sm" type="button" id="csvUsr"><i data-lucide="download"></i> Exporter (CSV)</button>
  </div>
  <section class="card card--flush">
    ${rows.length ? `<table class="tbl tbl--rows"><thead><tr><th>Utilisateur</th><th>Rôle</th><th>Inscrit</th><th class="num">Annonces</th><th class="num">Dépensé (FCFA)</th><th>Identité</th><th><span class="sr-only">Actions</span></th></tr></thead><tbody>
    ${rows.map(u => `<tr data-user="${u.id}" tabindex="0" class="${u.suspended ? 'is-off' : ''}">
      <td><span class="cell-user"><span class="av av--${tone(u)}">${u.name.split(' ').map(x => x[0]).slice(0, 2).join('')}</span><span><strong>${esc(u.name)}</strong><small>${tel(u.tel)}</small></span></span></td>
      <td>${u.role}</td><td>${dFr(u.since)}</td>
      <td class="num">${DB.listings.filter(l => l.owner === u.id).length}</td>
      <td class="num">${fmt(spent(u.id))}</td>
      <td>${u.suspended ? badge('failed', 'Suspendu') : badge(u.id_status === 'pending' ? 'pending' : u.id_status, u.id_status === 'pending' ? 'À valider' : null)}</td>
      <td class="act"><button class="btn btn--ghost btn--xs" type="button" data-user="${u.id}">Ouvrir</button> <button class="btn btn--ghost btn--xs btn--danger-text" type="button" data-del-user="${u.id}" aria-label="Supprimer ${esc(u.name)}" title="Supprimer"><i data-lucide="trash-2"></i></button></td></tr>`).join('')}</tbody></table>` : '<p class="empty-line muted">Aucun utilisateur.</p>'}
  </section>`;
};
VIEWS.utilisateurs.after = () => {
  $('#csvUsr').addEventListener('click', () => csv('utilisateurs',
    ['Prénom', 'Téléphone', 'Rôle', 'Inscrit le', 'Identité', 'Suspendu', 'Annonces', 'Dépensé (FCFA)', 'Crédits annonces', 'Crédits colocation', 'Crédits contacts'],
    DB.users.map(u => { const w = DB.wallets[u.tel] || {}; return [u.name, u.tel, u.role, dIso(u.since), STATUS[u.id_status]?.[0] || u.id_status, u.suspended ? 'oui' : 'non',
      DB.listings.filter(l => l.owner === u.id).length, DB.payments.filter(p => p.user === u.id && p.status === 'paid').reduce((a, p) => a + p.amount, 0), w.own || 0, w.sk || 0, w.contacts || 0]; })));
  $$('[data-uf]').forEach(b => b.addEventListener('click', () => { usrFilter = b.dataset.uf; render(); }));
  const q = $('#usrQ');
  q.addEventListener('input', () => { usrQuery = q.value; const pos = q.selectionStart; render(); const n = $('#usrQ'); n.focus(); n.setSelectionRange(pos, pos); });
  $$('[data-del-user]').forEach(b => b.addEventListener('click', () => deleteUser(b.dataset.delUser)));
  $$('[data-user]').forEach(el => {
    el.addEventListener('click', e => { if (el.tagName === 'TR' && e.target.closest('button')) return; openUser(el.dataset.user); });
    if (el.tagName === 'TR') el.addEventListener('keydown', e => { if (e.key === 'Enter') openUser(el.dataset.user); });
  });
};
/* Suppression définitive : fonction Edge « user-delete » (compte, annonces, photos et pièces d'identité) */
const DEL_ERR = { forbidden: 'Compte non administrateur', not_found: 'Ce compte n’existe plus', payment_pending: 'Un paiement est en cours sur ce compte : réessayez dans une heure', network: 'Connexion impossible, réessayez' };
let deleting = false;
function deleteUser(id) {
  const u = user(id);
  const ls = DB.listings.filter(l => l.owner === id);
  const nR = DB.resa.filter(r => ['reserved', 'rented'].includes(r.state) && ls.some(l => l.id === r.listing)).length;
  const paid = DB.payments.filter(p => p.user === id && p.status === 'paid').length;
  confirmBox({ title: `Supprimer ${u.name} ?`, danger: true, ok: 'Supprimer',
    body: `<p><strong>Cette action est définitive.</strong> Le compte ${tel(u.tel)} sera effacé avec ${ls.length ? `${ls.length > 1 ? `ses ${ls.length} annonces` : 'son annonce'}, ` : ''}ses photos, ses pièces d’identité, ses crédits et ses réservations.</p>
      ${nR ? `<p><strong>Attention :</strong> ${nR > 1 ? `${nR} réservations ou locations sont liées` : 'une réservation ou location est liée'} à ses annonces.</p>` : ''}
      ${paid ? `<p class="muted">${paid > 1 ? `Ses ${paid} paiements restent` : 'Son paiement reste'} dans la comptabilité, sans nom ni numéro. Pour rembourser, faites-le avant.</p>` : ''}
      <p class="muted">La personne pourra se réinscrire avec le même numéro. Pour l’en empêcher, choisissez plutôt « Suspendre ».</p>
      <label class="field"><span>Motif (facultatif)</span><input name="reason" maxlength="150" placeholder="Ex. demande de l’utilisateur"></label>
      <label class="field"><span>Tapez SUPPRIMER pour confirmer</span><input name="word" required pattern="\\s*[Ss][Uu][Pp][Pp][Rr][Ii][Mm][Ee][Rr]\\s*" title="Tapez le mot SUPPRIMER" autocomplete="off" autocapitalize="characters"></label>`,
    onOk: async fd => {
      if (deleting) return;
      deleting = true; toast('Suppression en cours…');
      const r = await teamCall({ tel: u.tel, reason: String(fd.get('reason') || '') }, 'user-delete');
      deleting = false;
      if (!r.ok) return toast(DEL_ERR[r.error] || 'Suppression impossible, réessayez', 'circle-alert');
      await load(); if (panel.open) panel.close(); render();
      if (r.filesLeft) toast(`Compte supprimé, mais ${r.filesLeft} fichier(s) n’ont pas pu être effacés`, 'circle-alert');
      else toast(`Compte supprimé : ${u.name}`);
    } });
}
function openUser(id) {
  const u = user(id);
  const ls = DB.listings.filter(l => l.owner === id);
  const ps = DB.payments.filter(p => p.user === id).slice(0, 6);
  const body = `
    <div class="pn-user"><span class="av av--lg">${u.name.split(' ').map(x => x[0]).slice(0, 2).join('')}</span><div><h3 class="pn-title">${esc(u.name)}</h3><p class="muted">${u.role} · inscrit le ${dFr(u.since, { day: 'numeric', month: 'long' })}</p></div></div>
    <dl class="pn-dl">
      <dt>WhatsApp</dt><dd>${tel(u.tel)}</dd>
      <dt>Identité</dt><dd>${badge(u.id_status === 'pending' ? 'pending' : u.id_status, u.id_status === 'pending' ? 'À valider' : null)}</dd>
      <dt>Statut du compte</dt><dd>${u.suspended ? badge('failed', 'Suspendu') : badge('paid', 'Actif')}</dd>
      <dt>Crédits</dt><dd>${(() => { const w = DB.wallets[u.tel] || {}; const now = Date.now();
        return `Annonces propriétaire : ${w.ownUntil > now ? `illimitées jusqu’au ${dFr(w.ownUntil)}` : w.own || 0}<br>Annonces colocation : ${w.sk || 0}<br>Contacts : ${w.weekUntil > now ? `illimités jusqu’au ${dFr(w.weekUntil)}` : w.contacts || 0}`; })()}
        <button class="btn btn--ghost btn--xs" type="button" data-u="credits" style="margin-top:.5rem"><i data-lucide="wallet"></i> Ajuster les crédits</button></dd>
    </dl>
    ${DB.verifs.some(v => v.tel === u.tel && v.status === 'pending') ? `<p><a class="btn btn--ghost btn--sm" href="#verifications"><i data-lucide="id-card"></i> Voir les documents à vérifier</a></p>` : ''}
    <h4 class="pn-h">Annonces (${ls.length})</h4>
    ${ls.length ? `<ul class="mini">${ls.map(l => `<li><span>${esc(l.title)}</span>${badge(l.status)}</li>`).join('')}</ul>` : '<p class="muted">Aucune annonce.</p>'}
    <h4 class="pn-h">Derniers paiements</h4>
    ${ps.length ? `<ul class="mini">${ps.map(p => `<li><span>${p.label}<small class="block muted">${dFr(p.at)}</small></span><span class="num">${fmt(p.amount)} F</span></li>`).join('')}</ul>` : '<p class="muted">Aucun paiement.</p>'}`;
  const foot = `<button class="btn btn--ghost btn--danger-text" type="button" data-u="delete"><i data-lucide="trash-2"></i> Supprimer</button>
    ${u.suspended ? '<button class="btn btn--ghost" type="button" data-u="unsuspend">Réactiver</button>' : '<button class="btn btn--ghost btn--danger-text" type="button" data-u="suspend"><i data-lucide="ban"></i> Suspendre</button>'}
    ${u.id_status === 'pending' ? '<button class="btn btn--ghost" type="button" data-u="reject">Refuser la pièce</button><button class="btn btn--dark" type="button" data-u="verify"><i data-lucide="badge-check"></i> Valider l’identité</button>' : ''}`;
  openPanel('Utilisateur', body, foot);
  $$('[data-u]', panel).forEach(b => b.addEventListener('click', () => {
    const a = b.dataset.u;
    const upd = (args, msg, log) => act('admin_update_account', { p_tel: u.tel, ...args }, msg, log).then(ok => ok && openUser(id));
    if (a === 'credits') return confirmBox({ title: `Ajuster les crédits de ${u.name}`, ok: 'Appliquer',
      body: `<p class="muted">Ajoutez (nombre positif) ou retirez (nombre négatif). L’action est inscrite au journal.</p>
        <div class="form-grid"><label class="field"><span>Annonces propriétaire</span><input name="own" type="number" value="0" min="-100" max="100"></label>
        <label class="field"><span>Annonces colocation</span><input name="sk" type="number" value="0" min="-100" max="100"></label>
        <label class="field"><span>Contacts</span><input name="contacts" type="number" value="0" min="-100" max="100"></label></div>
        <label class="field"><span>Motif</span><input name="reason" required minlength="3" placeholder="Ex. geste commercial après litige"></label>`,
      onOk: async fd => {
        try { await adminRpc('admin_adjust_wallet', { p_tel: u.tel, p_own: +fd.get('own') || 0, p_sk: +fd.get('sk') || 0, p_contacts: +fd.get('contacts') || 0, p_reason: String(fd.get('reason') || '') }); }
        catch (e) { return toast({ reason_required: 'Indiquez le motif', too_big: '100 crédits maximum par ajustement', forbidden: 'Compte non administrateur' }[e.message] || 'Ajustement impossible', 'circle-alert'); }
        await load(); render(); openUser(id); toast('Crédits ajustés');
      } });
    if (a === 'verify') upd({ p_id_status: 'verified' }, 'Identité validée : badge « Profil vérifié » ajouté', `Identité validée : ${u.name}`);
    if (a === 'reject') upd({ p_id_status: 'none' }, 'Pièce refusée, l’utilisateur sera invité à la renvoyer', `Pièce refusée : ${u.name}`);
    if (a === 'delete') return deleteUser(id);
    if (a === 'unsuspend') upd({ p_suspended: false }, 'Compte réactivé', `Compte réactivé : ${u.name}`);
    if (a === 'suspend') confirmBox({ title: 'Suspendre le compte', danger: true, ok: 'Suspendre',
      body: `<p>${esc(u.name)} ne pourra plus publier ni débloquer de contact. Ses annonces seront masquées.</p>`,
      onOk: () => upd({ p_suspended: true }, 'Compte suspendu', `Compte suspendu : ${u.name}`) });
  }));
}

/* ---- Paiements ---- */
let payFilter = 'all';
VIEWS.paiements = () => {
  const F = [['all', 'Tous'], ['own', 'Propriétaires'], ['sk', 'Colocataires'], ['contact', 'Contacts'], ['refunded', 'Remboursés']];
  const audOf = k => (PRODUCTS.find(x => x[0] === k) || [])[3];
  const rows = DB.payments.filter(p => payFilter === 'all' || (payFilter === 'refunded' ? p.status === 'refunded' : audOf(p.product) === payFilter));
  const paid = rows.filter(p => p.status === 'paid'), sum = paid.reduce((a, p) => a + p.amount, 0);
  const wait = rows.filter(p => p.status === 'pending'), back = rows.filter(p => p.status === 'refunded');
  const tot = l => fmt(l.reduce((a, p) => a + p.amount, 0));
  return `
  <div class="toolbar">
    <div class="seg-tabs" role="tablist" aria-label="Type">${F.map(([k, t]) => `<button role="tab" type="button" data-pf="${k}" aria-selected="${k === payFilter}">${t}</button>`).join('')}</div>
    <button class="btn btn--dark btn--sm" type="button" id="csvPay"><i data-lucide="download"></i> Exporter (CSV)</button>
  </div>
  <div class="kpis">
    ${kpiCard('Encaissé', `${fmt(sum)} <small>F</small>`, plur(paid.length, 'paiement'), { tone: 'lime' })}
    ${kpiCard('Panier moyen', `${fmt(paid.length ? sum / paid.length : 0)} <small>F</small>`, 'par paiement')}
    ${kpiCard('En attente', `${tot(wait)} <small>F</small>`, wait.length ? `${plur(wait.length, 'paiement')} à confirmer` : 'rien à confirmer', { tone: wait.length ? 'soleil' : '' })}
    ${kpiCard('Remboursé', `${tot(back)} <small>F</small>`, plur(back.length, 'remboursement'))}
  </div>
  <section class="card card--flush">
    ${rows.length ? '' : '<p class="empty-line"><i data-lucide="wallet"></i> Aucun paiement ici pour l’instant.</p>'}
    <table class="tbl tbl--rows"${rows.length ? '' : ' hidden'}><thead><tr><th>Date</th><th>Référence</th><th>Client</th><th>Service</th><th class="num">Montant (FCFA)</th><th>Statut</th><th><span class="sr-only">Actions</span></th></tr></thead><tbody>
    ${rows.slice(0, 80).map(p => `<tr>
      <td>${dFr(p.at)}<small class="block muted">${hFr(p.at)}</small></td>
      <td class="mono">${p.id}</td>
      <td>${esc(user(p.user).name)}<small class="block muted">${tel(user(p.user).tel)}</small></td>
      <td>${p.label}${p.listing ? `<small class="block muted">${esc(listing(p.listing)?.title || '')}</small>` : ''}</td>
      <td class="num">${fmt(p.amount)}</td>
      <td>${badge(p.status, p.status === 'pending' ? 'En attente' : null)}</td>
      <td class="act">${p.status === 'paid' ? `<button class="btn btn--ghost btn--xs" type="button" data-refund="${p.id}">Rembourser</button>` : ''}</td></tr>`).join('')}
    </tbody></table>
    ${rows.length > 80 ? `<p class="tbl-more muted">80 opérations affichées sur ${rows.length}.</p>` : ''}
  </section>`;
};
VIEWS.paiements.after = () => {
  $('#csvPay').addEventListener('click', () => csv('paiements',
    ['Référence', 'Date', 'Client', 'Téléphone', 'Service', 'Montant (FCFA)', 'Statut', 'Annonce', 'Simulé'],
    DB.payments.map(p => [p.id, dIso(p.at), user(p.user).name, p.user, p.label, p.amount, STATUS[p.status]?.[0] || p.status, listing(p.listing)?.title || '', p.demo ? 'oui' : 'non'])));
  $$('[data-pf]').forEach(b => b.addEventListener('click', () => { payFilter = b.dataset.pf; render(); }));
  $$('[data-refund]').forEach(b => b.addEventListener('click', () => refund(b.dataset.refund)));
};
function refund(pid, then) {
  const p = DB.payments.find(x => x.id === pid); if (!p) return;
  confirmBox({
    title: 'Rembourser le paiement', ok: `Rembourser ${fmt(p.amount)} FCFA`, danger: true,
    body: `<p><strong>${fmt(p.amount)} FCFA</strong> seront renvoyés au client ${esc(user(p.user).name)} (${tel(user(p.user).tel)}).</p><p class="muted">Référence ${p.id} · ${p.label} du ${dFr(p.at, { day: 'numeric', month: 'long' })}.</p>`,
    onOk: async () => {
      // Remboursement réel par Wave (fonction serveur wave-checkout, réservée aux admins)
      const s = await COLOC_AUTH.refresh(false);
      if (!s) return location.replace('connexion-admin.html?expired=1');
      const call = async (fn, extra = {}) => {
        try {
          const res = await fetch(`${SB_URL}/functions/v1/${fn}`, { method: 'POST', headers: { apikey: SB_KEY, Authorization: `Bearer ${s.access_token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'refund', payment: p.id, ...extra }) });
          return [res, await res.json().catch(() => ({}))];
        } catch { return [null, { error: 'network' }]; }
      };
      // Paiement SasPay : pas de remboursement par API, il se fait dans le tableau de bord SasPay puis se confirme ici
      let [r, d] = await call('saspay');
      if (d.error === 'manual_refund') {
        return confirmBox({ title: 'Remboursement SasPay', ok: 'C’est remboursé', danger: true,
          body: `<p>Remboursez <strong>${fmt(p.amount)} FCFA</strong> à ${esc(user(p.user).name)} (${tel(user(p.user).tel)}) depuis le tableau de bord SasPay (app.saspay.me).</p><p class="muted">Transaction SasPay : ${esc(d.transaction || 'voir le tableau de bord')}. Confirmez seulement une fois le remboursement effectué : le paiement sera marqué remboursé.</p>`,
          onOk: async () => {
            const [r2, d2] = await call('saspay', { manual_done: true });
            if (!r2 || !r2.ok) return toast('Remboursement non enregistré : réessayez', 'circle-alert');
            logAction(`Remboursement SasPay ${fmt(p.amount)} FCFA : ${user(p.user).name} (${p.id})`);
            await load(); render(); toast(`${fmt(p.amount)} FCFA marqués remboursés`); then && then();
          } });
      }
      if (d.error === 'other_provider' || d.error === 'not_found' || (r && r.status === 404)) [r, d] = await call('wave-checkout');
      if (!r || !r.ok) return toast({ forbidden: 'Remboursement refusé : compte non administrateur', wave_refund_failed: 'Wave a refusé le remboursement : réessayez ou passez par Wave Business', not_configured: 'Clé Wave non configurée', not_refundable: 'Ce paiement n’est plus remboursable' }[d.error] || 'Remboursement impossible pour le moment', 'circle-alert');
      logAction(`Remboursement ${fmt(p.amount)} FCFA : ${user(p.user).name} (${p.id})${d.real ? '' : ' · simulé'}`);
      await load(); render(); toast(d.real ? `${fmt(p.amount)} FCFA remboursés au client` : `${fmt(p.amount)} FCFA marqués remboursés (paiement simulé)`);
      then && then();
    },
  });
}

/* ---- Signalements ---- */
let repFilter = 'open';
// Frais de visite / argent demandé avant la visite : traité en priorité, sanction = retrait + suspension
const FEE_REASON = 'Demande d’argent avant la visite';
const isFee = r => r.reason === FEE_REASON;
VIEWS.signalements = () => {
  const rows = DB.reports.filter(r => r.status === repFilter).sort((a, b) => (isFee(b) - isFee(a)) || b.at - a.at);
  return `
  <div class="toolbar">
    <div class="seg-tabs" role="tablist" aria-label="Statut">${[['open', 'À traiter'], ['closed', 'Classés']].map(([k, t]) => `<button role="tab" type="button" data-rf="${k}" aria-selected="${k === repFilter}">${t}<em>${DB.reports.filter(r => r.status === k).length}</em></button>`).join('')}</div>
  </div>
  ${rows.length ? `<div class="reports">${rows.map(r => { const l = listing(r.listing); const by = user(r.by); const pay = DB.payments.find(p => p.user === r.by && p.listing === r.listing && p.status === 'paid') || DB.payments.find(p => p.listing === r.listing && p.status === 'paid'); return `
    <article class="card report">
      <header class="report__head">${icoBox('flag', r.status === 'open' ? 'corail' : '')}${badge(r.status, isFee(r) ? 'Frais de visite demandés' : r.reason)}<span class="muted">${isFee(r) && r.status === 'open' ? '<strong class="report__prio">Prioritaire</strong> · ' : ''}${ago(r.at)}</span></header>
      ${isFee(r) && r.status === 'open' ? '<p class="report__rule"><i data-lucide="gavel"></i> Règle : si les frais de visite sont confirmés (message, capture, témoignage), masquez l’annonce, remboursez le contact et suspendez l’annonceur. Un intermédiaire sans mandat écrit est suspendu dans tous les cas.</p>' : ''}
      ${r.text ? `<blockquote>« ${esc(r.text)} »</blockquote>` : '<p class="muted">Aucune précision donnée.</p>'}
      <dl class="pn-dl pn-dl--tight">
        <dt>Annonce</dt><dd>${esc(l?.title)} ${l ? badge(l.status) : ''}</dd>
        <dt>Annonceur</dt><dd>${esc(user(l?.owner).name)}</dd>
        <dt>Signalé par</dt><dd>${esc(by.name)} · ${tel(by.tel)}</dd>
        ${r.status === 'closed' && r.closedBy ? `<dt>Classé par</dt><dd>${esc(r.closedBy)} · ${dFr(r.closedAt, { day: 'numeric', month: 'long' })}</dd>` : ''}
      </dl>
      ${r.status === 'open' ? `<footer class="report__foot">
        <a class="btn btn--ghost btn--xs" href="https://wa.me/225${by.tel}" target="_blank" rel="noopener"><i data-lucide="message-circle"></i> Contacter</a>
        ${l && l.status === 'published' ? `<button class="btn btn--ghost btn--xs" type="button" data-r="hide" data-id="${r.id}"><i data-lucide="eye-off"></i> Masquer l’annonce</button>` : ''}
        ${pay ? `<button class="btn btn--ghost btn--xs" type="button" data-r="refund" data-id="${r.id}" data-pay="${pay.id}"><i data-lucide="undo-2"></i> Rembourser</button>` : ''}
        ${l?.owner ? `<button class="btn btn--ghost btn--xs" type="button" data-r="suspend" data-id="${r.id}"><i data-lucide="ban"></i> Suspendre l’annonceur</button>` : ''}
        <button class="btn btn--dark btn--xs" type="button" data-r="close" data-id="${r.id}"><i data-lucide="check"></i> Classer</button>
      </footer>` : ''}
    </article>`; }).join('')}</div>` : `<section class="card"><p class="empty-line"><i data-lucide="shield-check"></i> Aucun signalement ${repFilter === 'open' ? 'à traiter' : 'classé'}.</p></section>`}`;
};
VIEWS.signalements.after = () => {
  $$('[data-rf]').forEach(b => b.addEventListener('click', () => { repFilter = b.dataset.rf; render(); }));
  $$('[data-r]').forEach(b => b.addEventListener('click', () => {
    const r = DB.reports.find(x => x.id === b.dataset.id); const l = listing(r.listing);
    if (b.dataset.r === 'close') act('admin_close_report', { p_id: r.id }, 'Signalement classé', `Signalement classé : ${l?.title || 'annonce supprimée'}`);
    if (b.dataset.r === 'hide') act('admin_set_listing', { p_id: l.id, p_status: 'hidden', p_reason: r.reason }, 'Annonce masquée', `Annonce masquée suite à signalement : ${l.title}`);
    if (b.dataset.r === 'refund') refund(b.dataset.pay);
    if (b.dataset.r === 'suspend') openUser(l.owner);
  }));
};

/* ---- Avis des locataires : publiés automatiquement, l'équipe peut masquer un avis abusif ---- */
let avFilter = 'published';
const starTxt = n => '★'.repeat(n) + '☆'.repeat(5 - n);
VIEWS.avis = () => {
  const all = DB.reviews || [];
  const rows = all.filter(r => avFilter === 'low' ? r.status === 'published' && r.rating <= 2 : r.status === avFilter);
  return `
  <div class="toolbar">
    <div class="seg-tabs" role="tablist" aria-label="Filtre">${[['published', 'Publiés'], ['low', 'Notes basses'], ['hidden', 'Masqués']].map(([k, t]) => `<button role="tab" type="button" data-af="${k}" aria-selected="${k === avFilter}">${t}<em>${k === 'low' ? all.filter(r => r.status === 'published' && r.rating <= 2).length : all.filter(r => r.status === k).length}</em></button>`).join('')}</div>
  </div>
  <p class="rule rule--brume"><i data-lucide="info"></i><span>Seul le locataire d’une location conclue sur Cohabitt peut laisser un avis, une fois par location. Masquez un avis seulement s’il est injurieux, hors sujet ou s’il contient des données personnelles : une note basse mais argumentée doit rester visible.</span></p>
  ${rows.length ? `<div class="reports">${rows.map(r => `
    <article class="card report">
      <header class="report__head">${icoBox('star', r.rating <= 2 ? 'corail' : 'soleil')}<span class="av-stars av-stars--${r.rating}" aria-label="${r.rating} sur 5">${starTxt(r.rating)}</span><span class="muted">${ago(r.at)}</span></header>
      ${r.text ? `<blockquote>« ${esc(r.text)} »</blockquote>` : '<p class="muted">Sans commentaire.</p>'}
      <dl class="pn-dl pn-dl--tight">
        <dt>Annonceur</dt><dd>${esc(r.owner_name || 'Inconnu')} · ${tel(r.owner)}</dd>
        <dt>Annonce</dt><dd>${esc(r.title || 'annonce supprimée')}</dd>
        <dt>Auteur</dt><dd>${esc(r.author_name || 'Inconnu')} · ${tel(r.author)}</dd>
        ${r.status === 'hidden' && r.hidden_by ? `<dt>Masqué par</dt><dd>${esc(r.hidden_by)}</dd>` : ''}
      </dl>
      <footer class="report__foot">
        <a class="btn btn--ghost btn--xs" href="https://wa.me/225${r.author}" target="_blank" rel="noopener"><i data-lucide="message-circle"></i> Contacter l’auteur</a>
        ${r.status === 'published' ? `<button class="btn btn--ghost btn--xs" type="button" data-av="hide" data-id="${r.id}"><i data-lucide="eye-off"></i> Masquer</button>` : `<button class="btn btn--ghost btn--xs" type="button" data-av="show" data-id="${r.id}"><i data-lucide="eye"></i> Republier</button>`}
      </footer>
    </article>`).join('')}</div>` : `<section class="card"><p class="empty-line"><i data-lucide="star"></i> Aucun avis ${avFilter === 'hidden' ? 'masqué' : avFilter === 'low' ? 'avec une note basse' : 'pour l’instant'}.</p></section>`}`;
};
VIEWS.avis.after = () => {
  $$('[data-af]').forEach(b => b.addEventListener('click', () => { avFilter = b.dataset.af; render(); }));
  $$('[data-av]').forEach(b => b.addEventListener('click', () => {
    const r = DB.reviews.find(x => x.id === b.dataset.id); const hide = b.dataset.av === 'hide';
    act('admin_set_review', { p_id: r.id, p_hidden: hide }, hide ? 'Avis masqué' : 'Avis republié', `Avis ${hide ? 'masqué' : 'republié'} (${r.rating}/5) sur ${r.owner_name || 'un annonceur'}`);
  }));
};

/* ---- Vérifications : identité, droit d'occuper, titre ou mandat ---- */
const VKIND = { identity: 'Identité', occupancy: 'Droit d’accueillir un colocataire', ownership: 'Titre de propriété ou mandat' };
const VDECL = { proprietaire_occupant: 'Propriétaire occupant', locataire_accord: 'Locataire avec accord du bailleur', sous_location: 'Sous-location autorisée', proprietaire: 'Propriétaire', mandataire: 'Mandataire' };
let verFilter = 'pending';
VIEWS.verifications = () => {
  const rows = DB.verifs.filter(v => verFilter === 'pending' ? v.status === 'pending' : v.status !== 'pending');
  return `
  <div class="toolbar">
    <div class="seg-tabs" role="tablist" aria-label="Statut">${[['pending', 'À vérifier'], ['done', 'Traitées (30 j)']].map(([k, t]) => `<button role="tab" type="button" data-vf="${k}" aria-selected="${k === verFilter}">${t}<em>${DB.verifs.filter(v => k === 'pending' ? v.status === 'pending' : v.status !== 'pending').length}</em></button>`).join('')}</div>
  </div>
  <p class="rule rule--brume"><i data-lucide="info"></i><span>L’identité est exigée avant toute réservation ; le droit d’accueillir (parcours A) ou le titre / mandat et le logement (parcours B) avant toute location conclue. Comparez la pièce et le selfie ; vérifiez que le nom du justificatif correspond.</span></p>
  <section class="card card--flush">
    ${rows.length ? `<table class="tbl tbl--rows tbl--stack"><thead><tr><th>Vérification</th><th>Personne</th><th>Annonce</th><th>Envoyée</th><th>Statut</th><th><span class="sr-only">Actions</span></th></tr></thead><tbody>
    ${rows.map(v => `<tr>
      <td><strong>${VKIND[v.kind]}</strong>${v.declared.status ? `<small class="block muted">Déclare : ${esc(VDECL[v.declared.status] || v.declared.status)}</small>` : ''}<small class="block muted">${v.docs.length} document${v.docs.length > 1 ? 's' : ''}</small></td>
      <td>${esc(v.prenom)}<small class="block muted">${tel(v.tel)}</small></td>
      <td>${v.listingTitle ? `<a href="#annonces/${v.listing}">${esc(v.listingTitle)}</a>` : '—'}</td>
      <td>${dFr(v.at)}<small class="block muted">${hFr(v.at)}</small></td>
      <td>${v.status === 'pending' ? badge('pending', 'À vérifier') : v.status === 'approved' ? badge('verified', 'Validée') : badge('failed', 'Refusée')}${v.note ? `<small class="block muted">${esc(v.note)}</small>` : ''}${v.reviewedBy ? `<small class="block muted">par ${esc(v.reviewedBy)}</small>` : ''}</td>
      <td class="act"><button class="btn btn--ghost btn--xs" type="button" data-vdocs="${v.id}">Documents</button>${v.status === 'pending' ? `<button class="btn btn--dark btn--xs" type="button" data-vok="${v.id}">Valider</button><button class="btn btn--ghost btn--xs" type="button" data-vko="${v.id}">Refuser</button>` : ''}</td>
    </tr>`).join('')}</tbody></table>` : `<p class="empty-line"><i data-lucide="shield-check"></i> ${verFilter === 'pending' ? 'Aucune vérification en attente.' : 'Aucune vérification traitée ces 30 derniers jours.'}</p>`}
  </section>`;
};
async function showDocs(id) {
  const v = DB.verifs.find(x => x.id === id);
  const s = await COLOC_AUTH.refresh(false);
  let d = {};
  try { const r = await fetch(`${SB_URL}/functions/v1/verif-docs`, { method: 'POST', headers: { apikey: SB_KEY, Authorization: `Bearer ${s.access_token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'view', id }) }); d = await r.json(); } catch {}
  const docs = d.docs || [];
  openPanel(`${VKIND[v.kind]} · ${v.prenom}`, `
    <p class="muted">Liens privés valables 10 minutes. Ne téléchargez pas ces documents sur un appareil partagé. Ils sont supprimés automatiquement 30 jours après votre décision.</p>
    ${docs.length ? `<div class="vdocs">${docs.map((x, i) => x.url ? (/\.pdf$/.test(x.path) ? `<a class="btn btn--ghost btn--sm" href="${x.url}" target="_blank" rel="noopener">Ouvrir le document ${i + 1} (PDF)</a>` : `<a href="${x.url}" target="_blank" rel="noopener"><img src="${x.url}" alt="Document ${i + 1}" loading="lazy"></a>`) : `<p class="muted">Document ${i + 1} non reçu (envoi interrompu).</p>`).join('')}</div>` : `<p class="muted">${v.purgedAt ? `Documents supprimés le ${dFr(v.purgedAt)}, 30 jours après la décision.` : 'Aucun document reçu : demandez un nouvel envoi.'}</p>`}`,
    v.status === 'pending' ? `<button class="btn btn--ghost" type="button" data-vko="${v.id}">Refuser</button><button class="btn btn--dark" type="button" data-vok="${v.id}"><i data-lucide="badge-check"></i> Valider</button>` : '');
  $$('[data-vok]', panel).forEach(b => b.addEventListener('click', () => reviewVerif(b.dataset.vok, true)));
  $$('[data-vko]', panel).forEach(b => b.addEventListener('click', () => reviewVerif(b.dataset.vko, false)));
}
function reviewVerif(id, ok) {
  const v = DB.verifs.find(x => x.id === id);
  if (ok) return window.act('admin_review_verification', { p_id: id, p_approve: true }, `${VKIND[v.kind]} validée : ${v.prenom}`);
  confirmBox({ title: 'Refuser la vérification', ok: 'Refuser', danger: true,
    body: `<label class="field"><span>Motif communiqué à la personne</span><select name="note">${['Document illisible ou incomplet', 'Selfie absent ou ne correspondant pas', 'Nom différent de celui du compte', 'Document expiré', 'Justificatif insuffisant pour ce logement'].map(r => `<option>${r}</option>`).join('')}</select></label>`,
    onOk: fd => window.act('admin_review_verification', { p_id: id, p_approve: false, p_note: fd.get('note') }, `${VKIND[v.kind]} refusée : ${v.prenom}`) });
}
VIEWS.verifications.after = () => {
  $$('[data-vf]').forEach(b => b.addEventListener('click', () => { verFilter = b.dataset.vf; render(); }));
  $$('[data-vdocs]').forEach(b => b.addEventListener('click', () => showDocs(b.dataset.vdocs)));
  $$('#view [data-vok]').forEach(b => b.addEventListener('click', () => reviewVerif(b.dataset.vok, true)));
  $$('#view [data-vko]').forEach(b => b.addEventListener('click', () => reviewVerif(b.dataset.vko, false)));
};

/* ---- Statistiques : le marché par commune ---- */
VIEWS.stats = () => {
  const zone = l => (l.lieu.split(', ').pop() || l.ville);
  const zones = {};
  DB.listings.filter(l => l.status === 'published' && !isExpired(l)).forEach(l => {
    const z = zones[zone(l)] ||= { name: zone(l), offer: 0, seek: 0, per: [], unlocks: 0, resa: 0, rented: 0 };
    if (l.kind === 'recherche') z.seek++; else { z.offer++; z.per.push(l.per); }
    z.unlocks += l.unlocks;
    const a = avail(l).s; if (a === 'reserve') z.resa++; if (a === 'loue') z.rented++;
  });
  const rows = Object.values(zones).sort((a, b) => (b.offer + b.seek) - (a.offer + a.seek));
  const avg = a => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : 0);
  const top = DB.listings.filter(l => l.status === 'published').sort((a, b) => b.unlocks - a.unlocks).slice(0, 5);
  const maxU = Math.max(1, ...rows.map(r => r.unlocks)), total = k => rows.reduce((a, r) => a + r[k], 0), maxT = Math.max(1, ...top.map(l => l.unlocks));
  const sales = PRODUCTS.map(([k, , name, aud]) => { const ps = DB.payments.filter(p => p.product === k && p.status === 'paid' && p.at >= NOW - 30 * DAY); return { aud, name, n: ps.length, v: ps.reduce((a, p) => a + p.amount, 0) }; }).sort((a, b) => b.v - a.v);
  const maxS = Math.max(1, ...sales.map(x => x.v)), per = rows.flatMap(r => r.per);
  return `
  <div class="kpis">
    ${kpiCard('Logements en ligne', fmt(total('offer')), `dans ${plur(rows.filter(r => r.offer).length, 'commune')}`, { tone: 'lime' })}
    ${kpiCard('Cherchent des colocataires', fmt(total('seek')), 'annonces en ligne')}
    ${kpiCard('Loyer moyen par personne', `${fmt(avg(per))} <small>F</small>`, 'toutes communes')}
    ${kpiCard('Contacts débloqués', fmt(total('unlocks')), rows.length && total('unlocks') ? `surtout à ${esc(rows.slice().sort((a, b) => b.unlocks - a.unlocks)[0].name)}` : 'aucun pour l’instant')}
  </div>
  <div class="cc-grid">
    <section class="card card--wide">
      <header class="card__head"><h2>${icoBox('map-pin', 'lime')} Marché par commune</h2><p class="muted">Annonces en ligne · demande mesurée par les contacts débloqués</p></header>
      ${rows.length ? `<table class="tbl"><thead><tr><th>Commune / ville</th><th class="num">Logements</th><th class="num">Cherchent des colocataires</th><th class="num">Loyer moyen / pers.</th><th>Contacts débloqués</th><th class="num">Réservées</th><th class="num">Louées</th></tr></thead><tbody>
        ${rows.map(r => `<tr><td><strong>${esc(r.name)}</strong></td><td class="num">${r.offer}</td><td class="num">${r.seek}</td><td class="num">${r.per.length ? `${fmt(avg(r.per))} F` : '–'}</td>
          <td><span class="stat-bar"><span style="width:${Math.round(r.unlocks / maxU * 100)}%"></span></span> ${r.unlocks}</td><td class="num">${r.resa}</td><td class="num">${r.rented}</td></tr>`).join('')}
      </tbody></table>` : '<p class="empty-line muted">Pas encore d’annonce en ligne.</p>'}
    </section>
    <section class="card">
      <header class="card__head"><h2>${icoBox('users', 'peche')} Annonces les plus demandées</h2><p class="muted">Par contacts débloqués</p></header>
      ${top.some(l => l.unlocks) ? `<ul class="mini vbars">${top.filter(l => l.unlocks).map(l => `<li><span class="vbars__name"><a href="#annonces/${l.id}">${esc(l.title)}</a></span><span class="stat-bar stat-bar--peche" aria-hidden="true"><span style="width:${Math.round(l.unlocks / maxT * 100)}%"></span></span><span class="num">${l.unlocks}</span></li>`).join('')}</ul>` : '<p class="empty-line muted">Aucun contact débloqué pour l’instant.</p>'}
    </section>
    <section class="card">
      <header class="card__head"><h2>${icoBox('tags', 'lime')} Ventes par offre</h2><p class="muted">30 derniers jours</p></header>
      <ul class="mini vbars vbars--f">${sales.map(x => `<li><span class="vbars__name">${x.name}<small class="block muted">${AUD[x.aud]} · ${plur(x.n, 'vente')}</small></span><span class="stat-bar" aria-hidden="true"><span style="width:${Math.round(x.v / maxS * 100)}%"></span></span><span class="num">${fmt(x.v)} F</span></li>`).join('')}</ul>
    </section>
  </div>`;
};

/* ---- Visiteurs : fréquentation anonyme (assets/visites.js → visit_hit, lecture admin_visits) ---- */
const V_SRC = { direct: 'Accès direct', google: 'Google', bing: 'Bing', facebook: 'Facebook', instagram: 'Instagram', tiktok: 'TikTok', whatsapp: 'WhatsApp', ia: 'Assistants IA (ChatGPT…)', application: 'Application installée' };
const V_DEV = { telephone: 'Téléphone', tablette: 'Tablette', ordinateur: 'Ordinateur' };
const V_PAGE = { '/': 'Accueil', '/guide': 'Comment ça marche', '/a-propos': 'À propos', '/contact': 'Contact', '/conditions': 'Conditions', '/confidentialite': 'Confidentialité', '/mentions-legales': 'Mentions légales', '/conseils': 'Conseils', '/colocation': 'Colocation par ville' };
const slugFr = s => { const t = s.replace(/-/g, ' '); return t.charAt(0).toUpperCase() + t.slice(1); };
function pageName(p, l) {
  if (l) { const x = listing(l); return x ? x.title : 'Annonce retirée ou d’exemple'; }
  if (V_PAGE[p]) return V_PAGE[p];
  const [, a, b, c, d] = p.split('/');
  if (a === 'conseils') return `Conseil : ${slugFr(b)}`;
  if (a === 'colocation') return `Colocation à ${slugFr(c || b)}`;
  if (a === 'location') return `Location ${b}${c ? ` à ${slugFr(d || c)}` : ''}`;
  return p;
}
const secTxt = s => (s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}` : `${Math.floor(s / 3600)} h ${Math.round(s % 3600 / 60)} min`);
const V_P = [['d1', 'Aujourd’hui', 'Hier'], ['d7', '7 jours', '7 jours précédents'], ['d30', '30 jours', '30 jours précédents']];
let visPeriod = 'd7';
VIEWS.visiteurs = () => {
  const V = DB.visits;
  if (!V) return '<section class="card"><p class="empty-line"><i data-lucide="circle-alert"></i> Les visites n’ont pas pu être chargées. Appuyez sur « Actualiser ».</p></section>';
  const x = V[visPeriod], pl = V_P.find(p => p[0] === visPeriod);
  const bars = (rows, name, empty) => { const m = Math.max(1, ...rows.map(r => r.n)); return rows.length ? `<ul class="mini vbars">${rows.map(r => `<li><span class="vbars__name">${name(r)}</span><span class="stat-bar" aria-hidden="true"><span style="width:${Math.round(r.n / m * 100)}%"></span></span><span class="num">${fmt(r.n)}</span></li>`).join('')}</ul>` : `<p class="empty-line muted">${empty}</p>`; };
  const byDay = Object.fromEntries(V.days.map(d => [d.d, d.n]));
  const D = last30(a => { const d = new Date(a); return { total: byDay[`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`] || 0 }; });
  const none = 'Aucune visite sur cette période.';
  return `
  <div class="toolbar">
    <div class="seg-tabs" role="tablist" aria-label="Période">${V_P.map(([k, t]) => `<button role="tab" type="button" data-vp="${k}" aria-selected="${k === visPeriod}">${t}</button>`).join('')}</div>
    <button class="btn btn--dark btn--sm" type="button" id="csvVis"><i data-lucide="download"></i> Exporter (CSV)</button>
  </div>
  <div class="kpis">
    ${kpiCard('<i class="live-dot"></i> En ce moment', fmt(V.live), 'sur le site', { id: 'visLive', tone: 'brume' })}
    ${kpiCard('Visiteurs', fmt(x.visitors), x.prev ? `${pl[2]} : ${fmt(x.prev)}` : V.since ? `Mesure depuis le ${dFr(ms(V.since), { day: 'numeric', month: 'long' })}` : 'Mesure tout juste lancée')}
    ${kpiCard('Pages vues', fmt(x.views), `${(x.visits ? x.views / x.visits : 0).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} par visite`)}
    ${kpiCard('Durée moyenne', secTxt(x.secs), `${fmt(x.visits)} visite${x.visits > 1 ? 's' : ''}`)}
  </div>
  <div class="cc-grid">
    <section class="card">
      <header class="card__head"><h2>${icoBox('trending-up', 'lime')} Visiteurs par jour</h2><p class="muted">30 derniers jours</p></header>
      ${curve('cvVis', D, { label: 'Visiteurs par jour, 30 derniers jours', unit: 'visiteur(s)', ticks: T30, W: innerWidth < 600 ? 320 : 560 })}
      <details class="rev__data"><summary>Voir en tableau</summary><table class="tbl tbl--compact"><thead><tr><th>Jour</th><th class="num">Visiteurs</th></tr></thead><tbody>${D.slice().reverse().map(d => `<tr><td>${esc(d.label)}</td><td class="num">${d.total}</td></tr>`).join('')}</tbody></table></details>
    </section>
    <section class="card">
      <header class="card__head"><h2>${icoBox('external-link', 'brume')} D’où ils viennent</h2><p class="muted">Nombre de visites</p></header>
      ${bars(x.sources, r => esc(V_SRC[r.k] || r.k), none)}
      <p class="muted vnote">« Accès direct » : adresse tapée, favori, ou lien ouvert depuis une application comme WhatsApp, qui n’indique pas toujours la provenance.</p>
    </section>
    <section class="card">
      <header class="card__head"><h2>${icoBox('home', 'peche')} Annonces les plus vues</h2><p class="muted">Nombre de visites</p></header>
      ${bars(x.listings, r => (listing(r.k) ? `<a href="#annonces/${esc(r.k)}">${esc(pageName('', r.k))}</a>` : esc(pageName('', r.k))), 'Aucune annonce ouverte sur cette période.')}
    </section>
    <section class="card">
      <header class="card__head"><h2>${icoBox('smartphone', 'soleil')} Appareils</h2><p class="muted">Nombre de visites</p></header>
      ${bars(x.devices, r => V_DEV[r.k] || esc(r.k), none)}
    </section>
    <section class="card card--wide">
      <header class="card__head"><h2>${icoBox('file', 'brume')} Pages les plus vues</h2><p class="muted">Hors annonces</p></header>
      ${bars(x.pages, r => esc(pageName(r.k)), none)}
    </section>
  </div>
  <section class="card card--flush vlist">
    <header class="card__head"><h2>Dernières visites</h2><p class="muted">Les 100 plus récentes · visiteurs anonymes, sans nom ni numéro</p></header>
    ${V.recent.length ? `<table class="tbl tbl--rows"><thead><tr><th>Arrivée</th><th>Pages vues</th><th>Provenance</th><th>Appareil</th><th class="num">Durée</th></tr></thead><tbody>
      ${V.recent.map(r => { const ps = r.path || []; return `<tr><td>${dFr(ms(r.at))}<small class="block muted">${hFr(ms(r.at))}</small></td>
        <td>${ps.slice(0, 4).map(s => esc(pageName(s.p, s.l))).join(' <span class="muted">›</span> ')}${r.pages > 4 ? ` <span class="muted">+ ${r.pages - 4}</span>` : ''}</td>
        <td>${esc(V_SRC[r.source] || r.source)}</td><td>${V_DEV[r.device] || ''}</td><td class="num">${secTxt(Math.round((ms(r.seen) - ms(r.at)) / 1000))}</td></tr>`; }).join('')}
    </tbody></table>` : '<p class="empty-line muted">Les visites s’afficheront ici dès la première.</p>'}
  </section>`;
};
VIEWS.visiteurs.after = () => {
  $$('[data-vp]').forEach(b => b.addEventListener('click', () => { visPeriod = b.dataset.vp; render(); }));
  chartHover();
  const c = $('#csvVis');
  c && c.addEventListener('click', () => csv('visites', ['Arrivée', 'Pages', 'Provenance', 'Appareil', 'Durée (s)'],
    DB.visits.recent.map(r => [new Date(ms(r.at)).toLocaleString('fr-FR'), (r.path || []).map(s => pageName(s.p, s.l)).join(' > '), V_SRC[r.source] || r.source, V_DEV[r.device] || r.device, Math.round((ms(r.seen) - ms(r.at)) / 1000)])));
};
// Le nombre de personnes en ligne se met à jour seul, chaque minute, quand l'onglet est affiché
setInterval(async () => {
  if (document.hidden || !DB.visits || !$('#visLive')) return;
  const r = await adminRpc('admin_visits', { p_live: true }).catch(() => null), el = $('#visLive');
  if (r) { DB.visits.live = r.live; if (el) el.textContent = fmt(r.live); }
}, 60000);

/* ---- Réglages ---- */
VIEWS.reglages = () => {
  const s = DB.settings;
  const money = (k, label, note) => `<label class="field"><span>${label}</span><div class="suffix"><input type="text" inputmode="numeric" name="${k}" value="${fmt(s[k])}"><em>FCFA</em></div><small class="muted">${note}</small></label>`;
  return `
  <form class="cc-grid cc-grid--settings" id="settings">
    <section class="card">
      <header class="card__head"><h2>${icoBox('wallet', 'lime')} Tarifs</h2><p class="muted">Appliqués par le serveur aux nouveaux paiements${s.updatedBy ? ` · modifiés par ${esc(s.updatedBy)} le ${dFr(s.updatedAt, { day: 'numeric', month: 'long' })}` : ''}</p></header>
      <div class="form-grid">
        ${PRODUCTS.map(([k, , name, aud]) => money(k, name, AUD[aud])).join('')}
      </div>
    </section>
    <section class="card">
      <header class="card__head"><h2>${icoBox('message-circle', 'peche')} Service client</h2><p class="muted">Affiché sur le site</p></header>
      <div class="form-grid form-grid--1">
        <label class="field"><span>Numéro WhatsApp officiel</span><div class="phone"><span class="phone__prefix">+225</span><input name="whatsapp" type="tel" inputmode="numeric" placeholder="07 00 00 00 00" value="${esc(s.whatsapp)}"></div></label>
        <label class="field"><span>E-mail du support</span><input name="email" type="email" value="${esc(s.email)}"></label>
        <label class="field"><span>Horaires</span><input name="hours" value="${esc(s.hours)}"></label>
      </div>
    </section>
    <section class="card">
      <header class="card__head"><h2>${icoBox('users', 'peche')} Équipe</h2><p class="muted">${DB.admins.length} administrateur${DB.admins.length > 1 ? 's' : ''}</p></header>
      <p class="muted">Ajoutez ou retirez des administrateurs dans la section Équipe.</p>
      <a class="btn btn--ghost btn--sm" href="#equipe"><i data-lucide="users"></i> Gérer l’équipe</a>
    </section>
    <section class="card">
      <header class="card__head"><h2>${icoBox('shield-check', 'brume')} État des services</h2><p class="muted">Ce qui est branché en production</p></header>
      <ul class="mini services" id="services"><li><span>Vérification…</span></li></ul>
    </section>
    <section class="card">
      <header class="card__head"><h2>${icoBox('history', 'soleil')} Base de données</h2><p class="muted">Supabase · projet cohabitt</p></header>
      <p class="muted">Annonces, utilisateurs, paiements, signalements, réglages et journal viennent de la base. Les paiements sont encaissés par SasPay et crédités après vérification.</p>
      <button class="btn btn--ghost btn--sm" type="button" id="resetDemo"><i data-lucide="rotate-ccw"></i> Recharger les données</button>
    </section>
    <div class="save-bar"><button class="btn btn--dark" type="submit"><i data-lucide="save"></i> Enregistrer les réglages</button></div>
  </form>`;
};
VIEWS.reglages.after = () => {
  const f = $('#settings');
  $$('.suffix input', f).forEach(i => i.addEventListener('input', () => { const d = i.value.replace(/\D/g, '').slice(0, 6); i.value = d ? fmt(+d) : ''; }));
  f.addEventListener('submit', async e => {
    e.preventDefault();
    const prices = Object.fromEntries(PRODUCTS.map(x => [x[0], +f[x[0]].value.replace(/\D/g, '')]));
    const payload = { prices, whatsapp: f.whatsapp.value.replace(/\D/g, '').slice(0, 10), email: f.email.value.trim(), hours: f.hours.value.trim() };
    const btn = $('button[type=submit]', f); btn.disabled = true;
    try { await adminRpc('admin_save_settings', { p: payload }); }
    catch (err) {
      btn.disabled = false;
      return toast({ bad_price: 'Chaque tarif doit être entre 100 et 1 000 000 FCFA', bad_whatsapp: 'Numéro WhatsApp : 10 chiffres, commençant par 0', bad_email: 'Adresse e-mail invalide', bad_hours: 'Horaires : entre 3 et 80 caractères', forbidden: 'Compte non administrateur' }[err.message] || 'Enregistrement impossible, réessayez', 'circle-alert');
    }
    await load(); render(); toast('Réglages enregistrés : appliqués sur le site et aux nouveaux paiements');
  });
  $('#resetDemo').addEventListener('click', async () => { await load(); render(); toast('Données rechargées'); });
  // État des services (les fonctions serveur indiquent seulement si elles sont configurées, jamais les clés)
  const fn = n => fetch(`${SB_URL}/functions/v1/${n}`, { headers: { apikey: SB_KEY } }).then(r => r.json()).catch(() => null);
  Promise.all([fn('send-otp'), fn('wave-checkout'), fn('saspay')]).then(([otp, wave, sp]) => {
    const row = (ok, label, detail, warn) => `<li><span>${label}<small class="block muted">${detail}</small></span>${badge(ok ? 'paid' : warn ? 'pending' : 'failed', ok ? 'Actif' : warn ? 'Démo' : 'Non branché')}</li>`;
    const mode = otp && otp.mode;
    $('#services').innerHTML = [
      row(['email', 'meta', 'bridge', 'screen', 'demo'].includes(mode), 'Code de confirmation (6 caractères)', mode === 'email' ? 'Envoyé par e-mail depuis cohabitt.com' : mode === 'meta' ? 'Envoyé par WhatsApp (API officielle Meta)' : mode === 'bridge' ? 'Envoyé par WhatsApp (pont auto-hébergé)' : mode === 'screen' || mode === 'demo' ? 'Généré par Supabase, affiché à l’écran' : 'Désactivé'),
      row(sp && sp.live, 'Paiement Wave via SasPay', sp && sp.live ? (sp.test ? 'Clé de test : paiements fictifs SasPay' : 'Vrais paiements') : 'Clé SASPAY_API_KEY absente : voir PAIEMENT-SASPAY.md', sp && sp.test),
      row(sp && sp.webhook, 'Confirmations SasPay (webhook)', sp && sp.webhook ? 'Secret configuré' : 'Secret SASPAY_WEBHOOK_SECRET absent', false),
      row(!(wave && wave.demo), 'Protection contre les paiements simulés', wave && wave.demo ? 'Paiements simulés ACTIVÉS (PAYMENT_DEMO=on) : à retirer' : 'Seuls les vrais paiements créditent les comptes'),
      row(true, 'Base de données et connexion', 'Supabase · Paris'),
    ].join('');
    icons();
  });
};

/* ---- Photos des administrateurs ---- */
const initialsOf = n => String(n || '').trim().split(/\s+/).map(x => x.charAt(0)).join('').slice(0, 2).toUpperCase() || 'A';
const avatar = (a, cls = '') => a && a.photo
  ? `<img class="av ${cls}" src="${a.photo}" alt="" width="40" height="40">`
  : `<span class="av av--txt ${cls}" aria-hidden="true">${esc(initialsOf(a ? a.name || a.email : ''))}</span>`;
const meAdmin = () => DB.admins.find(a => a.email === DB.me) || { name: (window.COLOC_SESSION || {}).name, email: DB.me };
function paintMe() {
  const me = meAdmin();
  $$('[data-me-av]').forEach(el => { el.outerHTML = avatar(me, el.dataset.meAv === 'lg' ? 'av--lg' : '').replace('class="av', 'data-me-av="' + (el.dataset.meAv || '') + '" class="av'); });
  $$('[data-me-name]').forEach(el => { el.textContent = me.name || 'Administrateur'; });
}
// Image choisie → carré de 256 px en JPEG (≈ 15 à 40 Ko), enregistré dans la base
function photoToDataUrl(file) {
  return new Promise((ok, ko) => {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return ko(new Error('type'));
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
      const side = Math.min(img.naturalWidth, img.naturalHeight);
      c.getContext('2d').drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, S, S);
      URL.revokeObjectURL(url); ok(c.toDataURL('image/jpeg', .85));
    };
    img.onerror = () => { URL.revokeObjectURL(url); ko(new Error('read')); };
    img.src = url;
  });
}

/* ---- Équipe : administrateurs du centre de contrôle ---- */
async function teamCall(body, fn = 'admin-team') {
  const s = await COLOC_AUTH.refresh(false);
  if (!s) { location.replace('connexion-admin.html?expired=1'); return { error: 'session' }; }
  try {
    const r = await fetch(`${SB_URL}/functions/v1/${fn}`, { method: 'POST', headers: { apikey: SB_KEY, Authorization: `Bearer ${s.access_token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return await r.json().catch(() => ({ error: 'server' }));
  } catch { return { error: 'network' }; }
}
const TEAM_ERR = { bad_email: 'Adresse e-mail invalide.', bad_name: 'Indiquez le nom affiché (2 caractères au moins).', weak_password: 'Mot de passe temporaire : 10 caractères au moins, avec chiffres et lettres.',
  create_failed: 'Création de l’accès impossible. Réessayez.', self: 'Vous ne pouvez pas vous retirer vous-même.', last: 'Impossible de retirer le dernier administrateur.', forbidden: 'Compte non administrateur.', not_found: 'Administrateur introuvable.' };
VIEWS.equipe = () => `
  <div class="cc-grid cc-grid--team">
    <section class="card">
      <header class="card__head"><h2>${icoBox('users', 'peche')} Administrateurs</h2><p class="muted">${DB.admins.length} personne${DB.admins.length > 1 ? 's' : ''} avec accès au centre de contrôle</p></header>
      <ul class="team">${DB.admins.map(a => `<li>${avatar(a, 'team__av')}
        <span class="team__main"><strong>${esc(a.name)}${a.email === DB.me ? ' <em class="chip2 chip2--mute">vous</em>' : ''}</strong><small>${esc(a.email)} · depuis le ${dFr(a.since, { day: 'numeric', month: 'long', year: 'numeric' })}</small></span>
        ${a.email === DB.me ? `<span class="team__acts"><label class="btn btn--ghost btn--xs"><i data-lucide="camera"></i> ${a.photo ? 'Changer la photo' : 'Ajouter une photo'}<input type="file" accept="image/jpeg,image/png,image/webp" data-photo hidden></label>${a.photo ? '<button class="btn btn--ghost btn--xs" type="button" data-photo-rm>Retirer</button>' : ''}</span>`
          : DB.admins.length < 2 ? '' : `<button class="btn btn--ghost btn--xs" type="button" data-rm-admin="${esc(a.email)}"><i data-lucide="user-round-minus"></i> Retirer</button>`}</li>`).join('')}</ul>
    </section>
    <section class="card">
      <header class="card__head"><h2>${icoBox('user-round-plus', 'lime')} Ajouter un administrateur</h2><p class="muted">Crée son accès de connexion en une fois</p></header>
      <form class="form-grid form-grid--1" id="teamForm" novalidate>
        <label class="field"><span>Nom affiché</span><input name="name" maxlength="40" placeholder="Prénom Nom" autocomplete="off"></label>
        <label class="field"><span>Adresse e-mail</span><input name="email" type="email" placeholder="prenom@cohabitt.com" autocomplete="off"></label>
        <label class="field"><span>Mot de passe temporaire</span><input name="password" type="text" minlength="10" placeholder="10 caractères au moins" autocomplete="new-password"><small class="muted">Transmettez-le en main propre. La personne le change avec « Mot de passe oublié » sur la page de connexion.</small></label>
        <p class="form-msg is-error" id="teamErr" role="alert"></p>
        <button class="btn btn--dark" type="submit"><i data-lucide="user-round-plus"></i> Ajouter à l’équipe</button>
      </form>
    </section>
  </div>`;
VIEWS.equipe.after = () => {
  const savePhoto = async (photo, ok) => {
    try { await adminRpc('admin_set_photo', { p_photo: photo }); }
    catch (e) { return toast(e.message === 'bad_photo' ? 'Image trop lourde ou format non pris en charge' : 'Enregistrement impossible, réessayez', 'circle-alert'); }
    await load(); render(); toast(ok);
  };
  $$('[data-photo]').forEach(inp => inp.addEventListener('change', async () => {
    const f = inp.files && inp.files[0]; if (!f) return;
    let url; try { url = await photoToDataUrl(f); } catch { return toast('Choisissez une image JPEG, PNG ou WebP', 'circle-alert'); }
    savePhoto(url, 'Photo mise à jour');
  }));
  $$('[data-photo-rm]').forEach(b => b.addEventListener('click', () => savePhoto(null, 'Photo retirée')));
  $('#teamForm').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.currentTarget, btn = $('button[type=submit]', f);
    btn.disabled = true; $('#teamErr').textContent = '';
    const r = await teamCall({ action: 'add', name: f.name.value, email: f.email.value, password: f.password.value });
    btn.disabled = false;
    if (!r.ok) { $('#teamErr').textContent = TEAM_ERR[r.error] || 'Ajout impossible. Réessayez.'; return; }
    await load(); render(); toast(r.created ? 'Administrateur ajouté : il peut se connecter avec son mot de passe temporaire' : 'Accès existant : rôle d’administrateur ajouté');
  });
  $$('[data-rm-admin]').forEach(b => b.addEventListener('click', () => confirmBox({ title: 'Retirer de l’équipe', danger: true, ok: 'Retirer',
    body: `<p><strong>${esc(b.dataset.rmAdmin)}</strong> n’aura plus accès au centre de contrôle et son accès de connexion sera supprimé.</p>`,
    onOk: async () => { const r = await teamCall({ action: 'remove', email: b.dataset.rmAdmin }); if (!r.ok) return toast(TEAM_ERR[r.error] || 'Retrait impossible', 'circle-alert'); await load(); render(); toast('Administrateur retiré'); } })));
};

/* ---- Journal d'activité : toutes les actions de l'équipe ---- */
VIEWS.journal = () => `
  <div class="toolbar"><p class="toolbar__sum"><strong>${DB.log.length}</strong> action${DB.log.length > 1 ? 's' : ''} récente${DB.log.length > 1 ? 's' : ''} de l’équipe</p>
    <button class="btn btn--dark btn--sm" type="button" id="csvLog"><i data-lucide="download"></i> Exporter (CSV)</button></div>
  <section class="card card--flush">
    ${DB.log.length ? `<table class="tbl tbl--rows"><thead><tr><th>Date</th><th>Action</th><th>Administrateur</th></tr></thead><tbody>
      ${DB.log.map(l => `<tr><td>${dFr(l.at)}<small class="block muted">${hFr(l.at)}</small></td><td>${esc(l.text)}</td><td class="muted">${esc(l.email || '')}</td></tr>`).join('')}
    </tbody></table>` : '<p class="empty-line muted">Les actions de l’équipe (masquages, remboursements, réglages, ajouts d’administrateurs…) s’afficheront ici.</p>'}
  </section>`;
VIEWS.journal.after = () => {
  $('#csvLog').addEventListener('click', () => csv('journal', ['Date', 'Action', 'Administrateur'], DB.log.map(l => [dIso(l.at), l.text, l.email || ''])));
};

/* ---------- Router ---------- */
function render() {
  const [view, id] = (location.hash.slice(1) || 'vue').split('/');
  const v = VIEWS[view] ? view : 'vue';
  $$('#nav a').forEach(a => a.setAttribute('aria-current', a.dataset.view === v ? 'page' : 'false'));
  const c0 = counts();
  const first = ((window.COLOC_SESSION && COLOC_SESSION.name) || '').split(' ')[0];
  if (v === 'vue') {
    const h = new Date().getHours();
    $('#crumb').textContent = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
    $('#title').innerHTML = `${h < 18 ? 'Bonjour' : 'Bonsoir'}${first ? `,<strong>${esc(first)}</strong>` : ''}`;
    $('#sub').textContent = 'Chargement des données…'; $('#sub').hidden = loaded || !!loadError;
  } else {
    $('#crumb').textContent = 'Centre de contrôle';
    $('#title').textContent = TITLES[v];
    $('#sub').hidden = true;
  }
  document.title = `${TITLES[v]} — Cohabitt`;
  bandStats();
  if (!loaded) { $('#view').innerHTML = `<section class="card"><p class="empty-line">${loadError ? `<i data-lucide="circle-alert"></i> ${loadError}` : '<i data-lucide="refresh-cw"></i> Chargement des données…'}</p></section>`; icons(); return id; }
  $('#view').innerHTML = VIEWS[v]();
  VIEWS[v].after && VIEWS[v].after();
  // Mobile : chaque cellule reçoit l'intitulé de sa colonne (tableaux affichés en cartes)
  $$('#view table.tbl').forEach(t => { const heads = $$('thead th', t).map(th => th.textContent.trim()); $$('tbody tr', t).forEach(tr => [...tr.children].forEach((td, i) => { if (!heads[i] || td.classList.contains('act')) return; td.dataset.label = heads[i]; const w = document.createElement('span'); w.className = 'td__v'; while (td.firstChild) w.appendChild(td.firstChild); td.appendChild(w); })); });
  // L'onglet actif reste visible quand la rangée d'onglets défile
  const nav = $('#nav'), cur = $(`#nav a[data-view="${v}"]`); if (cur && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = cur.offsetLeft - (nav.clientWidth - cur.offsetWidth) / 2;
  paintMe();
  icons();
  return id;
}
addEventListener('hashchange', () => {
  const id = render();
  if (id) { const [view] = location.hash.slice(1).split('/'); view === 'annonces' ? openListing(id) : view === 'utilisateurs' && openUser(id); }
  $('#view').focus({ preventScroll: true });
  scrollTo(0, 0);
  window.MOTION && MOTION.view($('#view'));
});
/* ---------- Session ---------- */
if (window.COLOC_SESSION) {
  $('#meRole').textContent = COLOC_SESSION.role;
}
$$('[data-logout]').forEach(b => b.addEventListener('click', () => COLOC_AUTH.logout()));
$('#ccRefresh').addEventListener('click', async e => {
  const b = e.currentTarget; b.disabled = true; b.classList.add('is-loading');
  await load(); render(); b.disabled = false; b.classList.remove('is-loading');
  toast(loadError ? 'Connexion impossible, réessayez' : 'Données à jour', loadError ? 'circle-alert' : 'circle-check');
});
// session expirée pendant l'utilisation
setInterval(() => { if (!COLOC_AUTH.session()) location.replace('connexion-admin.html?expired=1'); }, 60000);

// Mise à jour automatique : compte à rebours, expirations, changements faits sur le site
setInterval(() => { if (!panel.open && !cf.open) render(); }, 60000);

render();
load().then(() => {
  const firstId = render();
  window.MOTION && MOTION.view($('#view'));
  if (firstId) { const [view] = location.hash.slice(1).split('/'); view === 'annonces' ? openListing(firstId) : view === 'utilisateurs' && openUser(firstId); }
});
setInterval(() => { if (!panel.open && !cf.open && !document.hidden) load().then(render); }, 120000);   // nouvelles annonces et paiements

/* ---------- Mobile : menu « hamburger » ---------- */
(() => {
  const side = $('.cc-side'), btn = $('#ccBurger'), menu = $('#ccMenu');
  if (!side || !btn || !menu) return;
  const mq = matchMedia('(max-width: 860px)');
  const pending = () => $$('[data-count]').some(e => !e.hidden);
  const paint = open => {
    btn.innerHTML = `<span class="cc-burger__dot" id="ccBurgerDot"${open || !pending() ? ' hidden' : ''}></span><i data-lucide="${open ? 'x' : 'menu'}"></i>`;
    icons();
  };
  const setOpen = open => {
    side.classList.toggle('is-open', open);
    document.body.classList.toggle('cc-menu-open', open);
    btn.setAttribute('aria-expanded', String(open));
    btn.setAttribute('aria-label', open ? 'Fermer le menu' : 'Ouvrir le menu');
    paint(open);
    window.MOTION && MOTION.ccMenu && MOTION.ccMenu(side, open);
    if (open) { const cur = $('a[aria-current="page"]', menu) || $('a', menu); if (cur) cur.focus({ preventScroll: true }); }
  };
  btn.addEventListener('click', () => setOpen(!side.classList.contains('is-open')));
  menu.addEventListener('click', e => { if (e.target.closest('a')) setOpen(false); });
  addEventListener('keydown', e => { if (e.key === 'Escape' && side.classList.contains('is-open')) { setOpen(false); btn.focus(); } });
  mq.addEventListener('change', () => { if (!mq.matches) setOpen(false); });
  // Pastille corail sur le bouton quand quelque chose attend (vérifications, signalements…)
  const syncDot = () => { const d = $('#ccBurgerDot'); if (d && !side.classList.contains('is-open')) d.hidden = !pending(); };
  addEventListener('hashchange', syncDot);
  setInterval(syncDot, 3000);
  setTimeout(syncDot, 1500);
})();
