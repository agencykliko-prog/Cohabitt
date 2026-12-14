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
const channelQueue = () => { try { return JSON.parse(localStorage.getItem('mc_channel_queue')) || []; } catch { return []; } };
const saveChannel = q => localStorage.setItem('mc_channel_queue', JSON.stringify(q));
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
    reason: r.reason, creditBack: r.credit_back, views: 0, unlocks: r.unlocks || 0, siteId: r.id, avail: { s: 'dispo' },
  };
}
try { localStorage.removeItem(KEY); } catch {}   // ancien stockage local (réglages, journal)
let DB = {
  users: [], listings: [], payments: [], reports: [], resa: [],
  settings: { own3: 1000, own10: 2000, ownPro: 5000, sk2: 1000, sk5: 2000, c3: 1000, week: 2500, whatsapp: '', email: 'support@cohabitt.ci', hours: '7j/7, de 8 h à 20 h' },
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
const user = id => DB.users.find(u => u.id === id) || (String(id).startsWith('demo:') ? { name: 'Annonceur d’exemple', tel: '', role: 'Annonce de démonstration', id_status: 'none' } : { name: 'Inconnu', tel: '', role: '', id_status: 'none' });
const listing = id => DB.listings.find(l => l.id === id);
const tel = t => '+225 ' + String(t).replace(/(\d{2})(?=\d)/g, '$1 ');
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
  toastEl.innerHTML = `<i data-lucide="${icon}"></i><span>${msg}</span>`; icons();
  toastEl.classList.add('is-on'); clearTimeout(toastT);
  toastT = setTimeout(() => toastEl.classList.remove('is-on'), 3000);
}
const STATUS = {
  published: ['En ligne', 'ok'], refused: ['Retirée', 'bad'], hidden: ['Masquée', 'mute'], pending: ['À valider', 'wait'],
  verified: ['Vérifiée', 'ok'], none: ['Non fournie', 'mute'],
  paid: ['Payé', 'ok'], refunded: ['Remboursé', 'mute'], failed: ['Échoué', 'bad'], expired: ['Expiré', 'mute'],
  open: ['À traiter', 'bad'], closed: ['Classé', 'mute'],
};
const KIND = { coloc: 'Place en colocation', location: 'Logement à louer', recherche: 'Cherche colocataires' };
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
  };
  $$('[data-count]').forEach(e => { const n = c[e.dataset.count]; e.textContent = n || ''; e.hidden = !n; });
  return c;
}

/* ==========================================================
   VUES
   ========================================================== */
const VIEWS = {};
const TITLES = { vue: 'Vue d’ensemble', annonces: 'Annonces', utilisateurs: 'Utilisateurs', paiements: 'Paiements', signalements: 'Signalements', reglages: 'Réglages' };

/* ---- Vue d’ensemble ---- */
VIEWS.vue = () => {
  const c = counts();
  const paid = DB.payments.filter(p => p.status === 'paid');
  const inRange = (p, from, to) => p.at >= NOW - from * DAY && p.at < NOW - to * DAY;
  const rev30 = paid.filter(p => inRange(p, 30, 0)).reduce((a, p) => a + p.amount, 0);
  const rev7 = paid.filter(p => inRange(p, 7, 0)).reduce((a, p) => a + p.amount, 0);
  const revPrev7 = paid.filter(p => inRange(p, 14, 7)).reduce((a, p) => a + p.amount, 0);
  const delta = revPrev7 ? Math.round((rev7 - revPrev7) / revPrev7 * 100) : 0;
  const pub = DB.listings.filter(l => l.status === 'published');
  const active = pub.filter(l => avail(l).s !== 'loue').length;
  const resas = pub.filter(l => avail(l).s === 'reserve').sort((a, b) => avail(a).until - avail(b).until);
  const rented = pub.filter(l => avail(l).s === 'loue').length;
  const cPays = paid.filter(p => ['c3', 'week'].includes(p.product) && inRange(p, 30, 0));
  const unlocks = cPays.length;

  // daily revenue, last 30 days
  const days = Array.from({ length: 30 }, (_, i) => {
    const start = new Date(NOW - (29 - i) * DAY); start.setHours(0, 0, 0, 0);
    const end = start.getTime() + DAY;
    const ps = paid.filter(p => p.at >= start.getTime() && p.at < end);
    return { date: start.getTime(), total: ps.reduce((a, p) => a + p.amount, 0), n: ps.length };
  });
  const max = Math.max(...days.map(d => d.total), 1);
  const nice = Math.ceil(max / 5000) * 5000;
  const W = 720, H = 220, pl = 52, pb = 26, pt = 10, bw = (W - pl) / days.length;
  const y = v => pt + (H - pt - pb) * (1 - v / nice);
  const grid = [0, .5, 1].map(f => `<g><line x1="${pl}" x2="${W}" y1="${y(nice * f)}" y2="${y(nice * f)}" class="ch-grid"/><text x="${pl - 8}" y="${y(nice * f) + 4}" class="ch-tick" text-anchor="end">${fmt(nice * f / 1000)} k</text></g>`).join('');
  const bars = days.map((d, i) => {
    const x = pl + i * bw + 2, h = Math.max(0, y(0) - y(d.total));
    const r = Math.min(4, (bw - 4) / 2, h);
    const path = h ? `M${x},${y(0)} V${y(0) - h + r} q0,-${r} ${r},-${r} H${x + bw - 4 - r} q${r},0 ${r},${r} V${y(0)} Z` : '';
    return `<g class="ch-col" data-i="${i}"><rect x="${pl + i * bw}" y="${pt}" width="${bw}" height="${H - pt - pb}" class="ch-hit"/>${path ? `<path d="${path}" class="ch-bar${i === 29 ? ' is-today' : ''}"/>` : ''}</g>`;
  }).join('');
  const xt = [0, 7, 14, 21, 29].map(i => `<text x="${pl + i * bw + bw / 2}" y="${H - 6}" class="ch-tick" text-anchor="middle">${i === 29 ? 'Auj.' : dFr(days[i].date)}</text>`).join('');

  // by product
  const byProd = PRODUCTS.map(([k, , name, aud]) => [k, `${AUD[aud]} · ${name}`]).map(([k, label]) => { const ps = paid.filter(p => p.product === k && inRange(p, 30, 0)); return { label, n: ps.length, total: ps.reduce((a, p) => a + p.amount, 0) }; });

  // to-do queue
  const todo = [
    ...resas.filter(l => avail(l).until - NOW < 12 * 36e5).map(l => ({ at: NOW, ico: 'hourglass', tone: 'wait', text: `Réservation qui expire dans ${leftTxt(avail(l).until)}`, sub: l.title, go: `#annonces/${l.id}` })),
    ...DB.reports.filter(r => r.status === 'open').map(r => ({ at: r.at, ico: 'flag', tone: 'bad', text: `Signalement « ${r.reason} »`, sub: listing(r.listing)?.title, go: `#signalements` })),
    ...DB.users.filter(u => u.id_status === 'pending').map(u => ({ at: u.since, ico: 'id-card', tone: 'wait', text: 'Pièce d’identité à valider', sub: u.name, go: `#utilisateurs/${u.id}` })),
  ].sort((a, b) => b.at - a.at);

  return `
  <section class="kpis" aria-label="Indicateurs clés">
    <article class="kpi"><p class="kpi__label">Revenus, 30 derniers jours</p><p class="kpi__value">${fmt(rev30)} <small>FCFA</small></p><p class="kpi__delta ${delta >= 0 ? 'up' : 'down'}"><i data-lucide="${delta >= 0 ? 'trending-up' : 'trending-down'}"></i>${delta >= 0 ? '+' : ''}${delta} % sur 7 jours</p></article>
    <article class="kpi"><p class="kpi__label">Annonces en ligne</p><p class="kpi__value">${active}</p><p class="kpi__delta">${resas.length} en réservation · ${rented} louée${rented > 1 ? 's' : ''}</p></article>
    <article class="kpi"><p class="kpi__label">Accès aux contacts vendus, 30 j</p><p class="kpi__value">${unlocks}</p><p class="kpi__delta">${cPays.filter(p => p.product === 'week').length} pass semaine · ${fmt(cPays.reduce((a, p) => a + p.amount, 0))} FCFA</p></article>
    <article class="kpi kpi--alert"><p class="kpi__label">Signalements ouverts</p><p class="kpi__value">${c.signalements}</p><p class="kpi__delta"><a href="#signalements">Traiter maintenant →</a></p></article>
  </section>

  ${(() => { const q = channelQueue(), todo = q.filter(p => p.status !== 'sent'); return `
  <section class="card channel" aria-labelledby="chTitle">
    <header class="card__head"><h2 id="chTitle">Chaîne WhatsApp</h2><p class="muted">${todo.length ? `${todo.length} annonce${todo.length > 1 ? 's' : ''} à diffuser` : 'Tout est diffusé'}</p>
      <a class="btn btn--ghost btn--sm" href="${CHANNEL_URL}" target="_blank" rel="noopener"><i data-lucide="arrow-up-right"></i> Ouvrir la chaîne</a></header>
    ${q.length ? `<ul class="channel__list">${q.slice(0, 8).map(p => `<li class="${p.status === 'sent' ? 'is-sent' : ''}">
      <pre class="channel__text">${esc(p.text)}</pre>
      <span class="channel__meta">${p.status === 'sent' ? 'Diffusée' : p.status === 'sending' ? 'Envoi en cours…' : 'À diffuser'} · ${ago(p.at)}</span>
      <span class="channel__acts">${p.status !== 'sent' ? `<button class="btn btn--ghost btn--xs" type="button" data-ch-copy="${p.id}"><i data-lucide="file"></i> Copier</button><button class="btn btn--dark btn--xs" type="button" data-ch-done="${p.id}"><i data-lucide="check"></i> Marquer diffusée</button>` : ''}</span>
    </li>`).join('')}</ul>` : '<p class="empty-line muted">Les nouvelles annonces publiées sur le site apparaîtront ici, avec leur message prêt à copier dans la chaîne.</p>'}
  </section>`; })()}
  <div class="cc-grid">
    <section class="card card--chart">
      <header class="card__head"><h2>Revenus par jour</h2><p class="muted">30 derniers jours · FCFA · total ${fmt(rev30)}</p></header>
      <div class="chart" id="chart">
        <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Revenus quotidiens des 30 derniers jours, maximum ${fmt(max)} FCFA">${grid}${bars}${xt}</svg>
        <div class="ch-tip" id="tip" hidden></div>
      </div>
      <details class="card__table"><summary>Voir les données</summary>
        <table class="tbl tbl--compact"><thead><tr><th>Jour</th><th class="num">Paiements</th><th class="num">Revenus (FCFA)</th></tr></thead>
        <tbody>${days.slice().reverse().map(d => `<tr><td>${dFr(d.date, { weekday: 'short', day: 'numeric', month: 'short' })}</td><td class="num">${d.n}</td><td class="num">${fmt(d.total)}</td></tr>`).join('')}</tbody></table>
      </details>
    </section>

    <section class="card">
      <header class="card__head"><h2>À traiter</h2><p class="muted">${todo.length} élément${todo.length > 1 ? 's' : ''}</p></header>
      ${todo.length ? `<ul class="todo">${todo.slice(0, 7).map(t => `<li><a href="${t.go}"><span class="todo__ico todo__ico--${t.tone}"><i data-lucide="${t.ico}"></i></span><span class="todo__main"><strong>${esc(t.text)}</strong><small>${esc(t.sub || '')}</small></span><span class="todo__at">${ago(t.at)}</span></a></li>`).join('')}</ul>` : `<p class="empty-line"><i data-lucide="party-popper"></i> Tout est à jour.</p>`}
    </section>

    <section class="card">
      <header class="card__head"><h2>Réservations en cours</h2><p class="muted">Expirent après ${RESA_H} h sans confirmation</p></header>
      ${resas.length ? `<ul class="resas">${resas.map(l => { const a = avail(l); return `<li><a href="#annonces/${l.id}"><span class="resas__main"><strong>${esc(l.title)}</strong><small>${esc(l.lieu)} · ${(a.final && (a.final.tenant ? 1 : 0) + (a.final.owner ? 1 : 0)) || 0}/2 confirmations de location</small>${resaMeter(a)}</span><span class="resas__left">${leftTxt(a.until)}</span></a></li>`; }).join('')}</ul>` : '<p class="empty-line muted">Aucune réservation en cours.</p>'}
    </section>

    <section class="card">
      <header class="card__head"><h2>Revenus par service</h2><p class="muted">30 derniers jours</p></header>
      <table class="tbl tbl--compact"><thead><tr><th>Service</th><th class="num">Ventes</th><th class="num">FCFA</th><th class="num">Part</th></tr></thead>
      <tbody>${byProd.map(p => `<tr><td>${p.label}</td><td class="num">${p.n}</td><td class="num">${fmt(p.total)}</td><td class="num">${rev30 ? Math.round(p.total / rev30 * 100) : 0} %</td></tr>`).join('')}</tbody>
      <tfoot><tr><td>Total</td><td class="num">${byProd.reduce((a, p) => a + p.n, 0)}</td><td class="num">${fmt(rev30)}</td><td class="num">100 %</td></tr></tfoot></table>
    </section>

    <section class="card">
      <header class="card__head"><h2>Activité récente</h2><p class="muted">Vos dernières actions</p></header>
      ${DB.log.length ? `<ul class="log">${DB.log.slice(0, 8).map(l => `<li><span>${esc(l.text)}${l.email ? `<small class="block muted">${esc(l.email)}</small>` : ''}</span><time>${ago(l.at)}</time></li>`).join('')}</ul>` : '<p class="empty-line muted">Les actions faites ici (masquages, remboursements…) s’afficheront dans cette liste.</p>'}
    </section>
  </div>`;
};
VIEWS.vue.after = () => {
  $$('[data-ch-copy]').forEach(b => b.addEventListener('click', async () => {
    const p = channelQueue().find(x => x.id === b.dataset.chCopy); if (!p) return;
    try { await navigator.clipboard.writeText(p.text); toast('Message copié : collez-le dans la chaîne'); } catch { toast('Copie impossible : sélectionnez le texte', 'circle-alert'); }
  }));
  $$('[data-ch-done]').forEach(b => b.addEventListener('click', () => {
    saveChannel(channelQueue().map(x => x.id === b.dataset.chDone ? { ...x, status: 'sent' } : x));
    logAction('Annonce diffusée sur la chaîne WhatsApp'); render(); toast('Annonce marquée comme diffusée');
  }));
  const svg = $('#chart svg'), tip = $('#tip');
  if (!svg) return;
  const paid = DB.payments.filter(p => p.status === 'paid');
  $$('.ch-col', svg).forEach(g => {
    const i = +g.dataset.i;
    const show = () => {
      const start = new Date(NOW - (29 - i) * DAY); start.setHours(0, 0, 0, 0);
      const ps = paid.filter(p => p.at >= start.getTime() && p.at < start.getTime() + DAY);
      tip.innerHTML = `<strong>${dFr(start, { weekday: 'long', day: 'numeric', month: 'long' })}</strong><span>${fmt(ps.reduce((a, p) => a + p.amount, 0))} FCFA</span><small>${ps.length} paiement${ps.length > 1 ? 's' : ''}</small>`;
      tip.hidden = false;
      const r = g.getBoundingClientRect(), c = $('#chart').getBoundingClientRect();
      tip.style.left = `${Math.min(c.width - 170, Math.max(0, r.left - c.left + r.width / 2 - 80))}px`;
      $$('.ch-col', svg).forEach(x => x.classList.toggle('is-hover', x === g));
    };
    g.addEventListener('mouseenter', show);
    g.addEventListener('click', show);
  });
  svg.addEventListener('mouseleave', () => { tip.hidden = true; $$('.ch-col', svg).forEach(x => x.classList.remove('is-hover')); });
};

/* ---- Annonces ---- */
let annFilter = 'dispo', annQuery = '';
VIEWS.annonces = () => {
  const F = [['dispo', 'En ligne'], ['reserve', 'En réservation'], ['loue', 'Louées'], ['hidden', 'Masquées'], ['refused', 'Retirées']];
  const inTab = (l, k) => ['dispo', 'reserve', 'loue'].includes(k) ? l.status === 'published' && avail(l).s === k : l.status === k;
  const q = annQuery.toLowerCase();
  const rows = DB.listings.filter(l => inTab(l, annFilter) && (!q || (l.title + l.lieu + user(l.owner).name).toLowerCase().includes(q)))
    .sort((a, b) => annFilter === 'reserve' ? avail(a).until - avail(b).until : b.created - a.created);
  return `
  <div class="toolbar">
    <div class="seg-tabs" role="tablist" aria-label="Statut">${F.map(([k, t]) => `<button role="tab" type="button" data-f="${k}" aria-selected="${k === annFilter}">${t}<em>${DB.listings.filter(l => inTab(l, k)).length}</em></button>`).join('')}</div>
    <label class="search"><i data-lucide="search"></i><span class="sr-only">Rechercher</span><input type="search" id="annQ" placeholder="Titre, lieu, annonceur…" value="${esc(annQuery)}"></label>
  </div>
  <section class="card card--flush">
    ${rows.length ? `<table class="tbl tbl--rows"><thead><tr><th>Annonce</th><th>Annonceur</th><th class="num">Prix / mois</th><th>${annFilter === 'reserve' ? 'Fin de la réservation' : 'Publiée'}</th><th>Statut</th><th><span class="sr-only">Actions</span></th></tr></thead><tbody>
      ${rows.map(l => `<tr data-open="${l.id}" tabindex="0">
        <td><span class="cell-ann">${l.photos ? `<img src="${photo(l.photo)}" alt="" loading="lazy">` : '<span class="cell-ann__av"><i data-lucide="users"></i></span>'}<span><strong>${esc(l.title)}</strong><small>${KIND[l.kind] || ''} · ${esc(l.lieu)}${l.photos ? ` · ${l.photos} photos` : ''}</small></span></span></td>
        <td>${esc(user(l.owner).name)}<small class="block muted">${user(l.owner).role}</small></td>
        <td class="num">${fmt(l.kind === 'location' ? l.total : l.per)}<small class="block muted">${l.kind === 'location' ? 'loyer' : l.kind === 'recherche' ? 'budget / pers.' : `par pers. · total ${fmt(l.total)}`}</small></td>
        <td>${annFilter === 'reserve' ? `${dFr(avail(l).until, { weekday: 'short', day: 'numeric', month: 'short' })} · ${hFr(avail(l).until)}${resaMeter(avail(l))}` : `${dFr(l.created)}<small class="block muted">${l.views} vues · ${l.unlocks} contacts</small>`}</td>
        <td>${l.status === 'published' ? availBadge(l) : badge(l.status)}</td>
        <td class="act"><button class="btn btn--ghost btn--xs" type="button" data-open="${l.id}">Ouvrir</button></td>
      </tr>`).join('')}</tbody></table>` : `<p class="empty-line"><i data-lucide="inbox"></i> Aucune annonce dans « ${F.find(f => f[0] === annFilter)[1]} ».</p>`}
  </section>`;
};
VIEWS.annonces.after = () => {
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
      <dt>Publication</dt><dd>Automatique après paiement · ${esc(l.paidWith || 'Une annonce')}<small class="block muted">${dFr(l.created, { day: 'numeric', month: 'long' })} à ${hFr(l.created)}</small></dd>
      ${l.status === 'published' ? `<dt>Audience</dt><dd>${l.views} vues · ${l.unlocks} contacts débloqués</dd>` : ''}
      ${l.reason ? `<dt>Motif</dt><dd>${esc(l.reason)}</dd>` : ''}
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
    published: `${avail(l).s !== 'dispo' ? '<button class="btn btn--ghost" type="button" data-act="free"><i data-lucide="rotate-ccw"></i> Remettre disponible</button>' : ''}<button class="btn btn--ghost" type="button" data-act="hide"><i data-lucide="eye-off"></i> Masquer</button><button class="btn btn--ghost" type="button" data-act="refuse"><i data-lucide="ban"></i> Retirer</button><a class="btn btn--ghost" href="index.html" target="_blank"><i data-lucide="external-link"></i> Voir sur le site</a>`,
    refused: `<button class="btn btn--dark" type="button" data-act="republish">Remettre en ligne</button>`,
    hidden: `<button class="btn btn--dark" type="button" data-act="republish">Republier</button>`,
  }[l.status];
  openPanel('Annonce', body, foot);
  $$('[data-act]', panel).forEach(b => b.addEventListener('click', () => listingAction(l, b.dataset.act)));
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
  if (act === 'republish') return window.act('admin_set_listing', { p_id: l.id, p_status: 'published' }, 'Annonce remise en ligne', `Annonce remise en ligne : ${l.title}`);
}

/* ---- Utilisateurs ---- */
let usrFilter = 'all', usrQuery = '';
VIEWS.utilisateurs = () => {
  const F = [['all', 'Tous'], ['pending', 'Identité à valider'], ['suspended', 'Suspendus']];
  const q = usrQuery.toLowerCase();
  const rows = DB.users.filter(u => (usrFilter === 'all' || (usrFilter === 'pending' ? u.id_status === 'pending' : u.suspended)) && (!q || (u.name + u.tel).toLowerCase().includes(q))).sort((a, b) => b.since - a.since);
  const spent = id => DB.payments.filter(p => p.user === id && p.status === 'paid').reduce((a, p) => a + p.amount, 0);
  return `
  <div class="toolbar">
    <div class="seg-tabs" role="tablist" aria-label="Filtre">${F.map(([k, t]) => `<button role="tab" type="button" data-uf="${k}" aria-selected="${k === usrFilter}">${t}<em>${k === 'all' ? DB.users.length : k === 'pending' ? DB.users.filter(u => u.id_status === 'pending').length : DB.users.filter(u => u.suspended).length}</em></button>`).join('')}</div>
    <label class="search"><i data-lucide="search"></i><span class="sr-only">Rechercher</span><input type="search" id="usrQ" placeholder="Nom ou numéro…" value="${esc(usrQuery)}"></label>
  </div>
  <section class="card card--flush">
    ${rows.length ? `<table class="tbl tbl--rows"><thead><tr><th>Utilisateur</th><th>Rôle</th><th>Inscrit</th><th class="num">Annonces</th><th class="num">Dépensé (FCFA)</th><th>Identité</th><th><span class="sr-only">Actions</span></th></tr></thead><tbody>
    ${rows.map(u => `<tr data-user="${u.id}" tabindex="0" class="${u.suspended ? 'is-off' : ''}">
      <td><span class="cell-user"><span class="av">${u.name.split(' ').map(x => x[0]).slice(0, 2).join('')}</span><span><strong>${esc(u.name)}</strong><small>${tel(u.tel)}</small></span></span></td>
      <td>${u.role}</td><td>${dFr(u.since)}</td>
      <td class="num">${DB.listings.filter(l => l.owner === u.id).length}</td>
      <td class="num">${fmt(spent(u.id))}</td>
      <td>${u.suspended ? badge('failed', 'Suspendu') : badge(u.id_status === 'pending' ? 'pending' : u.id_status, u.id_status === 'pending' ? 'À valider' : null)}</td>
      <td class="act"><button class="btn btn--ghost btn--xs" type="button" data-user="${u.id}">Ouvrir</button></td></tr>`).join('')}</tbody></table>` : '<p class="empty-line muted">Aucun utilisateur.</p>'}
  </section>`;
};
VIEWS.utilisateurs.after = () => {
  $$('[data-uf]').forEach(b => b.addEventListener('click', () => { usrFilter = b.dataset.uf; render(); }));
  const q = $('#usrQ');
  q.addEventListener('input', () => { usrQuery = q.value; const pos = q.selectionStart; render(); const n = $('#usrQ'); n.focus(); n.setSelectionRange(pos, pos); });
  $$('[data-user]').forEach(el => {
    el.addEventListener('click', e => { if (el.tagName === 'TR' && e.target.closest('button')) return; openUser(el.dataset.user); });
    if (el.tagName === 'TR') el.addEventListener('keydown', e => { if (e.key === 'Enter') openUser(el.dataset.user); });
  });
};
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
    </dl>
    ${u.id_status === 'pending' ? `<div class="idcheck"><div class="idcheck__doc"><i data-lucide="id-card"></i><span>CNI · recto / verso</span></div><div class="idcheck__doc"><i data-lucide="scan-face"></i><span>Selfie</span></div><p class="muted">Comparez la photo de la pièce et le selfie avant de valider.</p></div>` : ''}
    <h4 class="pn-h">Annonces (${ls.length})</h4>
    ${ls.length ? `<ul class="mini">${ls.map(l => `<li><span>${esc(l.title)}</span>${badge(l.status)}</li>`).join('')}</ul>` : '<p class="muted">Aucune annonce.</p>'}
    <h4 class="pn-h">Derniers paiements</h4>
    ${ps.length ? `<ul class="mini">${ps.map(p => `<li><span>${p.label}<small class="block muted">${dFr(p.at)}</small></span><span class="num">${fmt(p.amount)} F</span></li>`).join('')}</ul>` : '<p class="muted">Aucun paiement.</p>'}`;
  const foot = `${u.suspended ? '<button class="btn btn--ghost" type="button" data-u="unsuspend">Réactiver</button>' : '<button class="btn btn--ghost btn--danger-text" type="button" data-u="suspend"><i data-lucide="ban"></i> Suspendre</button>'}
    ${u.id_status === 'pending' ? '<button class="btn btn--ghost" type="button" data-u="reject">Refuser la pièce</button><button class="btn btn--dark" type="button" data-u="verify"><i data-lucide="badge-check"></i> Valider l’identité</button>' : ''}`;
  openPanel('Utilisateur', body, foot);
  $$('[data-u]', panel).forEach(b => b.addEventListener('click', () => {
    const a = b.dataset.u;
    const upd = (args, msg, log) => act('admin_update_account', { p_tel: u.tel, ...args }, msg, log).then(ok => ok && openUser(id));
    if (a === 'verify') upd({ p_id_status: 'verified' }, 'Identité validée : badge « Profil vérifié » ajouté', `Identité validée : ${u.name}`);
    if (a === 'reject') upd({ p_id_status: 'none' }, 'Pièce refusée, l’utilisateur sera invité à la renvoyer', `Pièce refusée : ${u.name}`);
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
  const sum = rows.filter(p => p.status === 'paid').reduce((a, p) => a + p.amount, 0);
  return `
  <div class="toolbar">
    <div class="seg-tabs" role="tablist" aria-label="Type">${F.map(([k, t]) => `<button role="tab" type="button" data-pf="${k}" aria-selected="${k === payFilter}">${t}</button>`).join('')}</div>
    <p class="toolbar__sum"><strong>${fmt(sum)} FCFA</strong> encaissés · ${rows.length} opérations</p>
  </div>
  <section class="card card--flush">
    <table class="tbl tbl--rows"><thead><tr><th>Date</th><th>Référence Wave</th><th>Client</th><th>Service</th><th class="num">Montant (FCFA)</th><th>Statut</th><th><span class="sr-only">Actions</span></th></tr></thead><tbody>
    ${rows.slice(0, 80).map(p => `<tr>
      <td>${dFr(p.at)}<small class="block muted">${hFr(p.at)}</small></td>
      <td class="mono">${p.id}${p.demo ? '<small class="block muted">paiement simulé</small>' : ''}</td>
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
  $$('[data-pf]').forEach(b => b.addEventListener('click', () => { payFilter = b.dataset.pf; render(); }));
  $$('[data-refund]').forEach(b => b.addEventListener('click', () => refund(b.dataset.refund)));
};
function refund(pid, then) {
  const p = DB.payments.find(x => x.id === pid); if (!p) return;
  confirmBox({
    title: 'Rembourser le paiement', ok: `Rembourser ${fmt(p.amount)} FCFA`, danger: true,
    body: `<p><strong>${fmt(p.amount)} FCFA</strong> seront renvoyés sur le compte Wave de ${esc(user(p.user).name)} (${tel(user(p.user).tel)}).</p><p class="muted">Référence ${p.id} · ${p.label} du ${dFr(p.at, { day: 'numeric', month: 'long' })}.</p>`,
    onOk: async () => {
      // Remboursement réel par Wave (fonction serveur wave-checkout, réservée aux admins)
      const s = await COLOC_AUTH.refresh(false);
      if (!s) return location.replace('connexion-admin.html?expired=1');
      let r, d;
      try {
        r = await fetch(`${SB_URL}/functions/v1/wave-checkout`, { method: 'POST', headers: { apikey: SB_KEY, Authorization: `Bearer ${s.access_token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'refund', payment: p.id }) });
        d = await r.json().catch(() => ({}));
      } catch { d = { error: 'network' }; }
      if (!r || !r.ok) return toast({ forbidden: 'Remboursement refusé : compte non administrateur', wave_refund_failed: 'Wave a refusé le remboursement : réessayez ou passez par Wave Business', not_configured: 'Clé Wave non configurée', not_refundable: 'Ce paiement n’est plus remboursable' }[d.error] || 'Remboursement impossible pour le moment', 'circle-alert');
      logAction(`Remboursement ${fmt(p.amount)} FCFA : ${user(p.user).name} (${p.id})${d.real ? '' : ' · simulé'}`);
      await load(); render(); toast(d.real ? `${fmt(p.amount)} FCFA remboursés sur le compte Wave du client` : `${fmt(p.amount)} FCFA marqués remboursés (paiement simulé)`);
      then && then();
    },
  });
}

/* ---- Signalements ---- */
let repFilter = 'open';
VIEWS.signalements = () => {
  const rows = DB.reports.filter(r => r.status === repFilter).sort((a, b) => b.at - a.at);
  return `
  <div class="toolbar">
    <div class="seg-tabs" role="tablist" aria-label="Statut">${[['open', 'À traiter'], ['closed', 'Classés']].map(([k, t]) => `<button role="tab" type="button" data-rf="${k}" aria-selected="${k === repFilter}">${t}<em>${DB.reports.filter(r => r.status === k).length}</em></button>`).join('')}</div>
  </div>
  ${rows.length ? `<div class="reports">${rows.map(r => { const l = listing(r.listing); const by = user(r.by); const pay = DB.payments.find(p => p.user === r.by && p.listing === r.listing && p.status === 'paid') || DB.payments.find(p => p.listing === r.listing && p.status === 'paid'); return `
    <article class="card report">
      <header class="report__head">${badge(r.status, r.reason)}<span class="muted">${ago(r.at)}</span></header>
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

/* ---- Réglages ---- */
VIEWS.reglages = () => {
  const s = DB.settings;
  const money = (k, label, note) => `<label class="field"><span>${label}</span><div class="suffix"><input type="text" inputmode="numeric" name="${k}" value="${fmt(s[k])}"><em>FCFA</em></div><small class="muted">${note}</small></label>`;
  return `
  <form class="cc-grid cc-grid--settings" id="settings">
    <section class="card">
      <header class="card__head"><h2>Tarifs</h2><p class="muted">Appliqués par le serveur aux nouveaux paiements${s.updatedBy ? ` · modifiés par ${esc(s.updatedBy)} le ${dFr(s.updatedAt, { day: 'numeric', month: 'long' })}` : ''}</p></header>
      <div class="form-grid">
        ${PRODUCTS.map(([k, , name, aud]) => money(k, name, AUD[aud])).join('')}
      </div>
    </section>
    <section class="card">
      <header class="card__head"><h2>Service client</h2><p class="muted">Affiché sur le site</p></header>
      <div class="form-grid form-grid--1">
        <label class="field"><span>Numéro WhatsApp officiel</span><div class="phone"><span class="phone__prefix">+225</span><input name="whatsapp" type="tel" inputmode="numeric" placeholder="07 00 00 00 00" value="${esc(s.whatsapp)}"></div></label>
        <label class="field"><span>E-mail du support</span><input name="email" type="email" value="${esc(s.email)}"></label>
        <label class="field"><span>Horaires</span><input name="hours" value="${esc(s.hours)}"></label>
      </div>
    </section>
    <section class="card">
      <header class="card__head"><h2>Base de données</h2><p class="muted">Supabase · projet cohabitt</p></header>
      <p class="muted">Annonces, utilisateurs, paiements, signalements, réglages et journal viennent de la base. Les paiements restent simulés tant que la clé Wave n’est pas configurée.</p>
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
};

/* ---------- Router ---------- */
function render() {
  const [view, id] = (location.hash.slice(1) || 'vue').split('/');
  const v = VIEWS[view] ? view : 'vue';
  $$('#nav a').forEach(a => a.setAttribute('aria-current', a.dataset.view === v ? 'page' : 'false'));
  $('#title').textContent = TITLES[v];
  document.title = `${TITLES[v]} — Cohabitt`;
  counts();
  if (!loaded) { $('#view').innerHTML = `<section class="card"><p class="empty-line">${loadError ? `<i data-lucide="circle-alert"></i> ${loadError}` : '<i data-lucide="refresh-cw"></i> Chargement des données…'}</p></section>`; icons(); return id; }
  $('#view').innerHTML = VIEWS[v]();
  VIEWS[v].after && VIEWS[v].after();
  icons();
  return id;
}
addEventListener('hashchange', () => {
  const id = render();
  if (id) { const [view] = location.hash.slice(1).split('/'); view === 'annonces' ? openListing(id) : view === 'utilisateurs' && openUser(id); }
  $('#view').focus({ preventScroll: true });
  scrollTo(0, 0);
});
/* ---------- Session ---------- */
if (window.COLOC_SESSION) {
  $('#meAv').textContent = COLOC_SESSION.initials;
  $('#meName').textContent = COLOC_SESSION.name;
  $('#meRole').textContent = COLOC_SESSION.role;
}
$$('[data-logout]').forEach(b => b.addEventListener('click', () => COLOC_AUTH.logout()));
// session expirée pendant l'utilisation
setInterval(() => { if (!COLOC_AUTH.session()) location.replace('connexion-admin.html?expired=1'); }, 60000);

// Mise à jour automatique : compte à rebours, expirations, changements faits sur le site
setInterval(() => { if (!panel.open && !cf.open) render(); }, 60000);
addEventListener('storage', e => { if (e.key === 'mc_channel_queue' && !panel.open && !cf.open) render(); });

render();
load().then(() => {
  const firstId = render();
  if (firstId) { const [view] = location.hash.slice(1).split('/'); view === 'annonces' ? openListing(firstId) : view === 'utilisateurs' && openUser(firstId); }
});
setInterval(() => { if (!panel.open && !cf.open && !document.hidden) load().then(render); }, 120000);   // nouvelles annonces et paiements
