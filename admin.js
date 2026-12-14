/* ==========================================================
   Cohabitt — Centre de contrôle (prototype)
   Données de démonstration, enregistrées dans ce navigateur.
   À brancher plus tard sur la base de données (Supabase).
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
const photo = (id, w = 160, h = 120) => `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=${w}&h=${h}&q=60`;
const KEY = 'coloc_admin_v5';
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

/* ---------- Demo data (seeded, reproducible) ---------- */
function seed() {
  let s = 7;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const pick = a => a[Math.floor(rnd() * a.length)];
  const NAMES = ['Aïcha Traoré', 'Kouamé N’Guessan', 'Fatou Diabaté', 'Serge Kouassi', 'Mariam Coulibaly', 'Ange Yao', 'Inès Konan', 'Moussa Ouattara', 'Grâce Bamba', 'Didier Koffi', 'Awa Sanogo', 'Jean-Marc Aka', 'Salimata Touré', 'Hervé Gnagne', 'Nadège Kra', 'Ibrahim Cissé', 'Prisca Ahoua', 'Yannick Zadi'];
  const users = NAMES.map((n, i) => ({
    id: 'u' + (i + 1), name: n,
    tel: '07' + String(10000000 + Math.floor(rnd() * 89999999)).slice(0, 8),
    role: i % 3 === 0 ? 'Propriétaire' : i % 3 === 1 ? 'Cherche un logement' : 'Cherche des colocataires',
    since: NOW - Math.floor(rnd() * 60 + 1) * DAY,
    id_status: i < 11 ? 'verified' : i < 15 ? 'pending' : 'none',
    suspended: false,
  }));
  const P = ['1613575831056-0acd5da8f085', '1665249934445-1de680641f50', '1650137938625-11576502aecd', '1629042306558-7d1e15cc02fa', '1630699144867-37acec97df5a', '1638454795595-0a0abf68614d', '1616486029423-aaa4789e8c9a', '1600210491305-7396500b5b31', '1631048501786-4e97f20eac71', '1560448205-4d9b3e6bb6db', '1640109478916-f445f8f19b11', '1560184897-502a475f7a0d'];
  // kind : coloc = place dans une colocation, location = logement mis en location par un propriétaire,
  //        recherche = personne qui cherche des colocataires pour louer ensemble
  const L = [
    ['Appartement 3 pièces lumineux', 'Riviera, Cocody', 'Abidjan', 300000, 3, 'published', 'coloc', 'riviera-3p'],
    ['Villa 5 pièces avec cour', 'Deux-Plateaux, Cocody', 'Abidjan', 480000, 4, 'published', 'coloc', 'cocody-villa'],
    ['Appartement 3 pièces proche du centre', 'Zone 4, Marcory', 'Abidjan', 240000, 3, 'published', 'coloc', 'marcory-3p'],
    ['Duplex 5 pièces avec terrasse', 'Angré, Cocody', 'Abidjan', 520000, 4, 'published', 'coloc', 'angre-duplex'],
    ['Appartement 2 pièces calme', 'Niangon, Yopougon', 'Abidjan', 140000, 2, 'published', 'coloc', 'yop-2p'],
    ['Appartement 4 pièces vue lagune', 'Plateau', 'Abidjan', 450000, 3, 'published', 'coloc', 'plateau-4p'],
    ['Maison 4 pièces près de l’université', 'Air France, Bouaké', 'Bouaké', 150000, 3, 'published', 'coloc', 'bouake-4p'],
    ['Studio meublé à Riviera 3', 'Riviera 3, Cocody', 'Abidjan', 120000, 1, 'published', 'location', 'riviera-studio'],
    ['Chambre dans une villa familiale', 'Remblais, Koumassi', 'Abidjan', 60000, 1, 'published', 'location', 'koumassi-chambre'],
    ['Appartement 4 pièces, colocation acceptée', 'Angré 7ᵉ tranche, Cocody', 'Abidjan', 360000, 3, 'published', 'location', 'angre-4p-proprio'],
    ['Étudiante cherche 2 colocataires à Cocody', 'Cocody', 'Abidjan', 210000, 3, 'published', 'recherche', 'sk-aicha'],
    ['Jeune salarié cherche 1 colocataire à Marcory', 'Zone 4, Marcory', 'Abidjan', 180000, 2, 'published', 'recherche', 'sk-kevin'],
    ['Villa 6 pièces avec piscine', 'Assinie', 'Assinie', 600000, 1, 'published', 'location', null],
    ['Appartement 3 pièces neuf', 'Habitat, Yamoussoukro', 'Yamoussoukro', 165000, 1, 'published', 'location', null],
    ['Chambre dans une villa', 'Abobo-Baoulé, Abobo', 'Abidjan', 90000, 1, 'refused', 'location', null],
    ['Appartement 3 pièces Treichville', 'Avenue 16, Treichville', 'Abidjan', 210000, 1, 'refused', 'location', null],
    ['Duplex 4 pièces', 'Bingerville', 'Abidjan', 330000, 3, 'hidden', 'coloc', null],
  ];
  const listings = L.map(([title, lieu, ville, total, colocs, status, kind, siteId], i) => {
    const owner = users[(i * 5) % users.length];
    const created = NOW - (i > 6 && i < 12 ? Math.floor(rnd() * 60 + 2) * 36e5 : Math.floor(rnd() * 25 + 3) * DAY);
    return {
      id: 'a' + (i + 1), title, lieu, ville, total, colocs, per: total / colocs, status, kind,
      owner: owner.id, created, photo: P[i % P.length], photos: kind === 'recherche' ? 0 : 3 + Math.floor(rnd() * 4),
      paidWith: kind === 'recherche' ? pick(['Pack découverte · 2 annonces', 'Pack standard · 5 annonces']) : pick(['Pack découverte · 3 annonces', 'Pack standard · 10 annonces', 'Pack professionnel · illimité 14 j']),
      reason: status === 'refused' ? pick(['Demande d’argent avant la visite', 'Fausse annonce signalée par plusieurs utilisateurs']) : status === 'hidden' ? 'Signalée comme déjà louée' : null,
      views: Math.floor(rnd() * 400 + 20), unlocks: status === 'published' ? Math.floor(rnd() * 14 + 1) : 0,
      siteId,
      avail: { s: 'dispo' },
    };
  });
  // disponibilité d'exemple : 2 réservations en cours, 1 location conclue
  listings[1].avail = { s: 'reserve', until: NOW + 52 * 36e5, intent: { tenant: true, owner: true }, final: { owner: true } };
  listings[3].avail = { s: 'reserve', until: NOW + 7 * 36e5, intent: { tenant: true, owner: true }, final: {} };
  listings[5].avail = { s: 'loue', at: NOW - 2 * DAY };
  const payments = [];
  for (let d = 29; d >= 0; d--) {
    const n = Math.floor(rnd() * 6 + (29 - d) / 6 + 1);
    for (let k = 0; k < n; k++) {
      const r = rnd();
      const p = r < .42 ? PRODUCTS[5] : r < .55 ? PRODUCTS[6] : r < .7 ? PRODUCTS[0] : r < .8 ? PRODUCTS[1] : r < .86 ? PRODUCTS[2] : r < .95 ? PRODUCTS[3] : PRODUCTS[4];
      const u = pick(users);
      payments.push({
        id: 'WV' + (Math.floor(rnd() * 9e8) + 1e8), at: NOW - d * DAY - Math.floor(rnd() * 20) * 36e5,
        user: u.id, product: p[0], label: p[2], amount: p[1],
        status: rnd() < .04 ? 'failed' : 'paid',
        listing: p[3] === 'contact' ? pick(listings.filter(l => l.status === 'published')).id : null,
      });
    }
  }
  payments.sort((a, b) => b.at - a.at);
  const reports = [
    { id: 'r1', at: NOW - 3 * 36e5, listing: 'a16', by: 'u4', reason: 'Déjà louée', text: 'J’ai payé le contact, le propriétaire dit que c’est loué depuis 2 semaines.', status: 'open' },
    { id: 'r2', at: NOW - 20 * 36e5, listing: 'a14', by: 'u9', reason: 'Arnaque', text: 'On me demande une avance de 100 000 F avant la visite.', status: 'open' },
    { id: 'r3', at: NOW - 30 * 36e5, listing: 'a5', by: 'u12', reason: 'Prix différent', text: 'Le loyer annoncé est 140 000, sur place on me dit 180 000.', status: 'open' },
    { id: 'r4', at: NOW - 3 * DAY, listing: 'a2', by: 'u6', reason: 'Photos trompeuses', text: 'La cour est beaucoup plus petite que sur les photos.', status: 'closed' },
    { id: 'r5', at: NOW - 5 * DAY, listing: 'a15', by: 'u2', reason: 'Arnaque', text: 'Faux propriétaire, numéro qui ne répond plus.', status: 'closed' },
  ];
  payments.find(p => p.product === 'c3').listing = 'a16';
  return { users, listings, payments, reports,
    settings: { own3: 1000, own10: 2000, ownPro: 5000, sk2: 1000, sk5: 2000, c3: 1000, week: 2500, whatsapp: '', email: 'support@cohabitt.ci', hours: '7j/7, de 8 h à 20 h' },
    log: [] };
}
let DB = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || seed(); } catch { return seed(); } })();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(DB)); } catch {} };
const user = id => DB.users.find(u => u.id === id) || { name: 'Inconnu', tel: '' };
const listing = id => DB.listings.find(l => l.id === id);
const tel = t => '+225 ' + String(t).replace(/(\d{2})(?=\d)/g, '$1 ');
function logAction(text) { DB.log.unshift({ at: Date.now(), text }); DB.log = DB.log.slice(0, 40); save(); }


/* ---------- Disponibilité (Disponible → En cours de réservation 72 h → Loué) ----------
   Les annonces du site enregistrent leur statut dans « mc_status » (même navigateur) :
   le centre de contrôle le lit en priorité, et se met à jour tout seul. */
const RESA_H = 72;
function siteStatus() { try { return JSON.parse(localStorage.getItem('mc_status')) || {}; } catch { return {}; } }
function avail(l) {
  let a = (l.siteId && siteStatus()[l.siteId]) || l.avail || { s: 'dispo' };
  if (a.s === 'reserve' && a.until < Date.now()) a = { s: 'dispo', expired: a.until };   // expiration automatique
  return a;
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
  paid: ['Payé', 'ok'], refunded: ['Remboursé', 'mute'], failed: ['Échoué', 'bad'],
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
      ${DB.log.length ? `<ul class="log">${DB.log.slice(0, 6).map(l => `<li><span>${esc(l.text)}</span><time>${ago(l.at)}</time></li>`).join('')}</ul>` : '<p class="empty-line muted">Les actions faites ici (masquages, remboursements…) s’afficheront dans cette liste.</p>'}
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
      ${a.s === 'reserve' ? `<p>Réservée jusqu’au <strong>${dFr(a.until, { weekday: 'long', day: 'numeric', month: 'long' })} à ${hFr(a.until)}</strong>, soit encore ${leftTxt(a.until)}.</p>${resaMeter(a)}${steps(a)}<p class="muted small">Sans les deux confirmations de location avant cette heure, l’annonce redevient « Disponible » automatiquement.</p>`
        : a.s === 'loue' ? `<p>Location confirmée par les deux parties${a.at ? ` le ${dFr(a.at, { day: 'numeric', month: 'long' })}` : ''}. L’annonce est retirée du site.</p>`
        : `<p>Visible sur le site.${a.expired ? ` La dernière réservation a expiré le ${dFr(a.expired, { day: 'numeric', month: 'long' })} sans confirmation.` : ''}</p>`}
      ${l.siteId ? '<p class="muted small"><i data-lucide="refresh-cw"></i> Synchronisé avec le site.</p>' : ''}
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
      onOk: fd => { l.status = refuse ? 'refused' : 'hidden'; l.reason = fd.get('reason'); const back = refuse && fd.get('refund'); l.creditBack = !!back; done(refuse ? (back ? 'Annonce retirée, crédit restitué' : 'Annonce retirée') : 'Annonce masquée', `${refuse ? 'Annonce retirée' : 'Annonce masquée'} : ${l.title} (${l.reason})${back ? ' · crédit restitué' : ''}`); },
    });
  }
  if (act === 'free') {
    return confirmBox({ title: 'Remettre l’annonce disponible', ok: 'Remettre disponible',
      body: '<p>À utiliser seulement en cas d’erreur ou de litige : la réservation ou la location en cours sera annulée et l’annonce réapparaîtra sur le site.</p>',
      onOk: () => {
        l.avail = { s: 'dispo' };
        if (l.siteId) { const all = siteStatus(); all[l.siteId] = { s: 'dispo', intent: {}, final: {} }; localStorage.setItem('mc_status', JSON.stringify(all)); }
        done('Annonce remise disponible', `Annonce remise disponible : ${l.title}`);
      } });
  }
  if (act === 'republish') { l.status = 'published'; l.reason = null; return done('Annonce remise en ligne', `Annonce remise en ligne : ${l.title}`); }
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
    const done = (msg, log) => { logAction(log); save(); openUser(id); render(); toast(msg); };
    if (a === 'verify') { u.id_status = 'verified'; done('Identité validée : badge « Profil vérifié » ajouté', `Identité validée : ${u.name}`); }
    if (a === 'reject') { u.id_status = 'none'; done('Pièce refusée, l’utilisateur sera invité à la renvoyer', `Pièce refusée : ${u.name}`); }
    if (a === 'unsuspend') { u.suspended = false; done('Compte réactivé', `Compte réactivé : ${u.name}`); }
    if (a === 'suspend') confirmBox({ title: 'Suspendre le compte', danger: true, ok: 'Suspendre',
      body: `<p>${esc(u.name)} ne pourra plus publier ni débloquer de contact. Ses annonces seront masquées.</p>`,
      onOk: () => { u.suspended = true; DB.listings.filter(l => l.owner === id && l.status === 'published').forEach(l => { l.status = 'hidden'; l.reason = 'Compte suspendu'; }); done('Compte suspendu', `Compte suspendu : ${u.name}`); } });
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
      <td class="mono">${p.id}</td>
      <td>${esc(user(p.user).name)}<small class="block muted">${tel(user(p.user).tel)}</small></td>
      <td>${p.label}${p.listing ? `<small class="block muted">${esc(listing(p.listing)?.title || '')}</small>` : ''}</td>
      <td class="num">${fmt(p.amount)}</td>
      <td>${badge(p.status)}</td>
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
    onOk: () => { p.status = 'refunded'; logAction(`Remboursement ${fmt(p.amount)} FCFA : ${user(p.user).name} (${p.id})`); save(); render(); toast(`${fmt(p.amount)} FCFA remboursés`); then && then(); },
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
      <blockquote>« ${esc(r.text)} »</blockquote>
      <dl class="pn-dl pn-dl--tight">
        <dt>Annonce</dt><dd>${esc(l?.title)} ${l ? badge(l.status) : ''}</dd>
        <dt>Annonceur</dt><dd>${esc(user(l?.owner).name)}</dd>
        <dt>Signalé par</dt><dd>${esc(by.name)} · ${tel(by.tel)}</dd>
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
    if (b.dataset.r === 'close') { r.status = 'closed'; logAction(`Signalement classé : ${l?.title}`); save(); render(); toast('Signalement classé'); }
    if (b.dataset.r === 'hide') { l.status = 'hidden'; l.reason = r.reason; logAction(`Annonce masquée suite à signalement : ${l.title}`); save(); render(); toast('Annonce masquée'); }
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
      <header class="card__head"><h2>Tarifs</h2><p class="muted">Appliqués aux nouveaux paiements</p></header>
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
      <header class="card__head"><h2>Démonstration</h2><p class="muted">Données fictives de ce navigateur</p></header>
      <p class="muted">Remet les annonces, utilisateurs, paiements et signalements d’exemple à leur état de départ.</p>
      <button class="btn btn--ghost btn--sm" type="button" id="resetDemo"><i data-lucide="rotate-ccw"></i> Réinitialiser la démo</button>
    </section>
    <div class="save-bar"><button class="btn btn--dark" type="submit"><i data-lucide="save"></i> Enregistrer les réglages</button></div>
  </form>`;
};
VIEWS.reglages.after = () => {
  const f = $('#settings');
  $$('.suffix input', f).forEach(i => i.addEventListener('input', () => { const d = i.value.replace(/\D/g, '').slice(0, 6); i.value = d ? fmt(+d) : ''; }));
  f.addEventListener('submit', e => {
    e.preventDefault();
    PRODUCTS.map(x => x[0]).forEach(k => { const v = +f[k].value.replace(/\D/g, ''); if (v) DB.settings[k] = v; });
    DB.settings.whatsapp = f.whatsapp.value.replace(/\D/g, '').slice(0, 10);
    DB.settings.email = f.email.value.trim(); DB.settings.hours = f.hours.value.trim();
    logAction('Réglages mis à jour'); save(); toast('Réglages enregistrés');
  });
  $('#resetDemo').addEventListener('click', () => confirmBox({ title: 'Réinitialiser la démo', body: '<p>Toutes les actions faites dans le centre de contrôle seront effacées.</p>', ok: 'Réinitialiser', danger: true, onOk: () => { DB = seed(); save(); render(); toast('Démo réinitialisée'); } }));
};

/* ---------- Router ---------- */
function render() {
  const [view, id] = (location.hash.slice(1) || 'vue').split('/');
  const v = VIEWS[view] ? view : 'vue';
  $$('#nav a').forEach(a => a.setAttribute('aria-current', a.dataset.view === v ? 'page' : 'false'));
  $('#title').textContent = TITLES[v];
  document.title = `${TITLES[v]} — Cohabitt`;
  counts();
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

// Démo : les statuts d'exemple du centre sont recopiés côté site s'il n'en a pas encore
(() => {
  const all = siteStatus(); let changed = false;
  DB.listings.forEach(l => { if (l.siteId && l.avail && l.avail.s !== 'dispo' && !all[l.siteId]) { all[l.siteId] = { intent: {}, final: {}, ...l.avail }; changed = true; } });
  if (changed) localStorage.setItem('mc_status', JSON.stringify(all));
})();
// Mise à jour automatique : compte à rebours, expirations, changements faits sur le site
setInterval(() => { if (!panel.open && !cf.open) render(); }, 60000);
addEventListener('storage', e => { if (e.key === 'mc_channel_queue' && !panel.open && !cf.open) render(); if (e.key === 'mc_status' && !panel.open && !cf.open) { render(); toast('Statut d’une annonce mis à jour depuis le site', 'refresh-cw'); } });

save();
const firstId = render();
if (firstId) { const [view] = location.hash.slice(1).split('/'); view === 'annonces' ? openListing(firstId) : view === 'utilisateurs' && openUser(firstId); }
