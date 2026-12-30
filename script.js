document.documentElement.classList.add('js');

/* ==========================================================
   À RENSEIGNER : numéro WhatsApp officiel de Cohabitt
   (format international, sans + ni espaces, ex. "2250700000000").
   Tant qu'il est vide, WhatsApp s'ouvre et laisse choisir le contact.
   ========================================================== */
let COHABITT_WHATSAPP = '2250596095457';   // service client Cohabitt (05 96 09 54 57) ; mis à jour depuis les réglages du centre de contrôle

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const fmt = n => new Intl.NumberFormat('fr-FR').format(Math.round(n)).replace(/ | /g, ' ');
const icons = () => window.lucide && lucide.createIcons();
const wa = text => `https://wa.me/${COHABITT_WHATSAPP}?text=${encodeURIComponent(text)}`;
const photo = (id, w = 900, h = 675) => `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=${w}&h=${h}&q=72`;
const src = (p, w, h) => (w <= 400 && p.thumb) || p.src || photo(p.id, w, h);
const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ==========================================================
   GRILLE TARIFAIRE (FCFA) — création de compte gratuite, paiement à la carte
   ========================================================== */
const OFFERS = {
  own: [   // propriétaires
    { key: 'own3', label: 'Pack découverte', note: '3 annonces', amount: 1000, credits: 3 },
    { key: 'own10', label: 'Pack standard', note: '10 annonces', amount: 2000, credits: 10 },
    { key: 'ownPro', label: 'Pack professionnel', note: 'Annonces illimitées pendant 14 jours', amount: 5000, days: 14, tag: 'Recommandé' },
  ],
  sk: [    // personnes qui cherchent des colocataires
    { key: 'sk2', label: 'Pack découverte', note: '2 annonces', amount: 1000, credits: 2 },
    { key: 'sk5', label: 'Pack standard', note: '5 annonces', amount: 2000, credits: 5 },
  ],
  contact: [ // personnes qui cherchent un logement
    { key: 'c3', label: 'Pack découverte', note: '3 contacts d’annonceurs', amount: 1000, credits: 3 },
    { key: 'week', label: 'Pass semaine', note: 'Contacts illimités pendant 7 jours', amount: 2500, days: 7 },
  ],
};
const LISTING_DAYS = 30;   // durée de vie d'une annonce, renouvelable
/* Règles : un crédit n'est décompté qu'au moment de la publication ; une annonce refusée
   par la modération rend son crédit ; une annonce supprimée par son auteur n'est pas remboursée ;
   un annonceur déjà débloqué ne se paie jamais deux fois ; le pass semaine dure 7 jours calendaires. */
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};

/* ---------- Base de données Supabase ----------
   Les annonces, comptes, crédits, paiements et contacts débloqués sont enregistrés côté serveur.
   Le site ne lit que les annonces en ligne ; toute écriture passe par des fonctions serveur
   qui appliquent les règles (crédit disponible, un annonceur ne se paie qu'une fois…).
   La clé ci-dessous est publique par conception. */
const SB_URL = 'https://nwavbauqfmgliknjowwa.supabase.co';
const SB_KEY = 'sb_publishable_1e2GYZmpcWHUfJ6iBwFpUg_jjosKYhF';
const SB_ERR = {
  no_credit: 'Plus de crédit disponible.', no_account: 'Compte introuvable : reconnectez-vous.', suspended: 'Ce compte est suspendu. Contactez le service client.',
  not_owner: 'Cette annonce n’est pas rattachée à cet appareil.', not_found: 'Cette annonce n’est plus en ligne.', bad_tel: 'Numéro WhatsApp invalide.',
  too_big: 'Annonce trop volumineuse : retirez des photos.', network: 'Connexion impossible. Vérifiez votre réseau et réessayez.',
};
Object.assign(SB_ERR, {
  desc_required: 'Ajoutez une description d’au moins 20 caractères.', photo_label_required: 'Précisez ce que montre chaque photo (salon, chambre, cuisine…).',
  verify_first: 'Le délai de 7 jours est dépassé : envoyez votre pièce d’identité (Mon compte → Vérifications) avant de publier à nouveau.',
});
const sbError = e => SB_ERR[e && e.code] || 'Une erreur est survenue. Réessayez dans un instant.';
Object.assign(SB_ERR, { not_online: 'Cette annonce n’est plus en ligne.', has_photo: 'Cette annonce a déjà une photo.', bad_photo: 'La photo n’a pas pu être envoyée. Réessayez.' });
SB_ERR.no_session = 'Votre session a expiré : confirmez à nouveau votre numéro.';
// Session ouverte après vérification du numéro par code WhatsApp (30 jours)
const session = () => store.get('mc_session', null);
const sid = () => (session() || {}).token || '';
async function sbFetch(path, opt = {}) {
  let r;
  try { r = await fetch(SB_URL + path, { ...opt, headers: { apikey: SB_KEY, ...(opt.headers || {}) } }); }
  catch { throw Object.assign(new Error('network'), { code: 'network' }); }
  const data = await r.json().catch(() => null);
  if (!r.ok) { const m = (data && (data.message || data.error)) || ''; throw Object.assign(new Error(m), { code: (m.match(/^[a-z_]+$/) || [m])[0] }); }
  return data;
}
const rpc = (fn, args = {}) => sbFetch(`/rest/v1/rpc/${fn}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
function uploadPhoto(path, blob) {
  return sbFetch(`/storage/v1/object/listing-photos/${path}`, { method: 'POST', headers: { 'Content-Type': blob.type || 'image/jpeg', 'x-upsert': 'false' }, body: blob })
    .then(() => `${SB_URL}/storage/v1/object/public/listing-photos/${path}`);
}
/* Réglages publics (tarifs, service client) : modifiables dans le centre de contrôle.
   Le serveur applique les mêmes tarifs ; ceux du code ne servent qu'en attendant la réponse. */
const allOffers = () => Object.values(OFFERS).flat();
const minPrice = () => Math.min(...allOffers().map(o => o.amount));
const nb = n => fmt(n).replace(/ /g, '\u00a0');
function applySettings(s) {
  if (!s) return;
  allOffers().forEach(o => { const v = +((s.prices || {})[o.key]); if (v > 0) o.amount = v; });
  if (/^0\d{9}$/.test(s.whatsapp || '')) COHABITT_WHATSAPP = '225' + s.whatsapp;
  $$('[data-price]').forEach(el => { const k = el.dataset.price; const o = allOffers().find(x => x.key === k); el.textContent = nb(k === 'min' ? minPrice() : o ? o.amount : 0); });
  if (s.email) { $$('[data-support="email"]').forEach(el => el.textContent = s.email); $$('[data-support="mailto"]').forEach(a => a.href = 'mailto:' + s.email); }
  if (s.hours) $$('[data-support="hours"]').forEach(el => el.textContent = s.hours);
  GIFT = s.gift || null;
  renderGift();
}
/* Annonces offertes (Cadeau de Noël) : toutes les annonces publiées sont offertes ; le serveur décide de la date de fin.
   Passé cette date, il ne renvoie plus rien et le site reprend ses tarifs habituels. */
let GIFT = null;
const giftOn = () => !!GIFT && Date.now() < GIFT.until;
function giftLeft(tel) {
  if (!giftOn()) return 0;
  return account() ? wallet(tel).gift : GIFT.free;   // sans compte : l'offre entière, vérifiée par le serveur à la publication
}
function renderGift() {
  const n = giftOn() ? giftLeft((account() || {}).tel) : 0;
  $$('[data-gift]').forEach(el => el.hidden = !n);
  $$('[data-nogift]').forEach(el => el.hidden = !!n);
  if (pubDlg.open) syncPubCta();
}
rpc('public_settings').then(applySettings).then(() => setTimeout(noelPop, 1800)).catch(() => {});
const newToken = () => (crypto.randomUUID ? crypto.randomUUID() + crypto.randomUUID() : String(Math.random()).slice(2) + Date.now() + String(Math.random()).slice(2)).replace(/-/g, '');

/* ---------- Toast ---------- */
const toastEl = $('#toast');
let toastT;
function toast(msg, icon = 'circle-check') {
  toastEl.innerHTML = `<i data-lucide="${icon}"></i><span></span>`;
  toastEl.querySelector('span').textContent = msg;   // texte seul : jamais de HTML venant d'un utilisateur
  icons();
  toastEl.classList.add('is-on');
  clearTimeout(toastT);
  toastT = setTimeout(() => toastEl.classList.remove('is-on'), 3200);
}

/* ---------- Data ---------- */
const P = {
  salon: ['1613575831056-0acd5da8f085', '1665249934445-1de680641f50', '1650137938625-11576502aecd', '1629042306558-7d1e15cc02fa', '1630699144867-37acec97df5a', '1638454795595-0a0abf68614d'],
  chambre: ['1616486029423-aaa4789e8c9a', '1600210491305-7396500b5b31', '1612152605347-f93296cb657d', '1631048501786-4e97f20eac71', '1560448205-4d9b3e6bb6db', '1640109478916-f445f8f19b11', '1560184897-502a475f7a0d', '1560448075-57d0285fc59b'],
  cuisine: ['1484154218962-a197022b5858', '1630699144641-72fa7a6b8aa1', '1610527003928-47afd5f470c6', '1560448075-cbc16bb4af8e', '1759691337957-ebc9ed54dc44', '1759691554646-8155da2172ee'],
  sdb: ['1584622650111-993a426fbf0a', '1631889993959-41b4e9c6e3c5', '1620626011761-996317b8d101', '1733426107854-ee00a25d72a7'],
};
const tour = (s, c1, c2, k, b) => [
  { room: 'Salon', id: P.salon[s] },
  { room: 'Votre chambre', id: P.chambre[c1] },
  { room: 'Chambre 2', id: P.chambre[c2] },
  { room: 'Cuisine', id: P.cuisine[k] },
  { room: 'Salle de bain', id: P.sdb[b] },
];

// dispo : 0 = maintenant, 1 = ce mois-ci, 2 = le mois prochain ; age = heures depuis publication
// Annonces : uniquement celles publiées par les utilisateurs (base Supabase). Aucune annonce d'exemple.
const LISTINGS = [];
// Quartier identique à la commune (ou commune à la ville) : écrit une seule fois
const sansDoublon = p => p.map(x => String(x || '').trim()).filter((x, i, a) => x && a.findIndex(y => y.toLowerCase() === x.toLowerCase()) === i).join(', ');
const lieu = l => sansDoublon([l.quartier, l.commune, l.ville !== 'Abidjan' || !l.commune ? l.ville : '']);
const lieuCourt = l => sansDoublon([l.quartier, l.commune || l.ville]);
// Recherche de colocataires : titre automatique (même règle dans annonce.php, lieu.php et sitemap-annonces.php)
const seekTitle = l => `${String(l.prenom || '').trim().split(/\s+/)[0] || 'Quelqu’un'} cherche ${l.besoin || 1} colocataire${l.besoin > 1 ? 's' : ''} à ${l.commune || l.ville}`;
const pieces = n => `${n} pièce${n > 1 ? 's' : ''}`;
const AMEN = [
  ['meuble', 'Meublé', 'sofa'],
  ['clim', 'Climatisation', 'snowflake'],
  ['internet', 'Internet', 'wifi'],
  ['parking', 'Parking', 'car'],
  ['cuisine', 'Cuisine équipée', 'cooking-pot'],
];
const DISPO = ['Dispo maintenant', 'Dispo ce mois-ci', 'Dispo le mois prochain'];
const isSeek = l => l.kind === 'recherche';
const isRent = l => l.kind === 'location';
// Montant de comparaison « par personne et par mois » (recherche, budget, tri)
const per = l => isSeek(l) ? l.budget : isRent(l) ? (l.coloc ? l.loyer / l.occupants : l.loyer) : l.loyer / l.chambres;
const HABITS = { nonfumeur: ['Non-fumeur', 'cigarette-off'], calme: ['Calme', 'moon'], ordonne: ['Ordonné(e)', 'sparkles'], cuisine: ['Aime cuisiner', 'chef-hat'], sport: ['Sportif(ve)', 'dumbbell'] };
const WHEN = ['Dès maintenant', 'Ce mois-ci', 'Le mois prochain'];
const typeTxt = l => ['Studio', 'Chambre'].includes(l.type) ? l.type : `${l.type} ${pieces(l.pieces)}`;
const KIND_LABEL = l => isSeek(l) ? 'Cherche colocataires' : isRent(l) ? (l.coloc ? 'À louer · colocation' : 'À louer') : 'Place en colocation';
const ago = h => h < 1 ? 'à l’instant' : h < 24 ? `il y a ${h} h` : `il y a ${Math.round(h / 24)} j`;

/* ---------- Header + full-screen menu ---------- */
const nav = $('.nav');
const burger = $('.burger');
const menu = $('#menu');
const logo = $('.nav__logo img');
addEventListener('scroll', () => nav.classList.toggle('is-scrolled', scrollY > 8), { passive: true });

function setMenu(open) {
  const r = burger.getBoundingClientRect();
  menu.style.setProperty('--mx', `${r.left + r.width / 2}px`);
  menu.style.setProperty('--my', `${r.top + r.height / 2}px`);
  document.body.classList.toggle('menu-open', open);
  document.body.classList.toggle('is-locked', open);
  burger.setAttribute('aria-expanded', String(open));
  burger.setAttribute('aria-label', open ? 'Fermer le menu' : 'Ouvrir le menu');
  menu.setAttribute('aria-hidden', String(!open));
  menu.inert = !open;
  logo.src = open ? 'assets/cohabitt-logo-light.webp?v=2' : 'assets/cohabitt-logo.webp?v=2';
  if (window.MOTION && MOTION.on) MOTION.menu(menu, open);
  if (open) setTimeout(() => $('.menu__nav a').focus({ preventScroll: true }), 350);
}
menu.inert = true;
burger.addEventListener('click', () => setMenu(!document.body.classList.contains('menu-open')));
$$('.menu a').forEach(a => a.addEventListener('click', () => setMenu(false)));


addEventListener('keydown', e => { if (e.key === 'Escape' && document.body.classList.contains('menu-open')) { setMenu(false); burger.focus(); } });

/* ---------- Search sentence ---------- */
const sQ = $('#sQuartier'), sB = $('#sBudget'), sD = $('#sDispo');
const measurer = document.createElement('span');
measurer.style.cssText = 'position:absolute;top:0;left:0;visibility:hidden;white-space:pre;pointer-events:none';
document.body.appendChild(measurer);
function fitToken(sel) {
  const cs = getComputedStyle(sel);
  measurer.style.font = cs.font;
  measurer.style.letterSpacing = cs.letterSpacing;
  measurer.textContent = sel.options[sel.selectedIndex].text;
  sel.style.width = `calc(${measurer.getBoundingClientRect().width}px + .62em)`;
}
const fitAll = () => [sQ, sB, sD].forEach(fitToken);

let sortBy = 'recent';
/* ---------- Localisation : annonces près de chez toi ----------
   Position approximative de chaque commune / quartier / ville (centre). La position de
   l'utilisateur reste dans son navigateur : elle n'est ni envoyée ni enregistrée ailleurs. */
const GEO = {
  // Abidjan : communes
  'Abobo': [5.4180, -4.0200], 'Adjamé': [5.3600, -4.0260], 'Anyama': [5.4940, -4.0520], 'Attécoubé': [5.3350, -4.0400],
  'Bingerville': [5.3550, -3.8850], 'Cocody': [5.3480, -3.9900], 'Koumassi': [5.2950, -3.9500], 'Marcory': [5.3030, -3.9830],
  'Plateau': [5.3230, -4.0200], 'Port-Bouët': [5.2550, -3.9300], 'Songon': [5.3170, -4.2580], 'Treichville': [5.2940, -4.0030],
  'Yopougon': [5.3360, -4.0890],
  // Abidjan : quartiers fréquents (plus précis que la commune)
  'Riviera': [5.3590, -3.9620], 'Riviera 2': [5.3520, -3.9720], 'Riviera 3': [5.3600, -3.9600], 'Angré': [5.3950, -3.9900],
  'Deux-Plateaux': [5.3680, -4.0000], 'Zone 4': [5.2970, -3.9770], 'Niangon': [5.3300, -4.1000], 'Remblais': [5.2930, -3.9440],
  // Autres villes
  'Abengourou': [6.7300, -3.4960], 'Aboisso': [5.4680, -3.2070], 'Adzopé': [6.1070, -3.8600], 'Agboville': [5.9280, -4.2130],
  'Assinie': [5.1330, -3.2830], 'Bondoukou': [8.0400, -2.8000], 'Bonoua': [5.2720, -3.5960], 'Bouaflé': [6.9900, -5.7440],
  'Bouaké': [7.6900, -5.0300], 'Boundiali': [9.5210, -6.4870], 'Dabou': [5.3250, -4.3770], 'Daloa': [6.8770, -6.4500],
  'Daoukro': [7.0590, -3.9630], 'Dimbokro': [6.6470, -4.7050], 'Divo': [5.8370, -5.3570], 'Duékoué': [6.7420, -7.3490],
  'Ferkessédougou': [9.5930, -5.1970], 'Gagnoa': [6.1310, -5.9510], 'Grand-Bassam': [5.2110, -3.7380], 'Guiglo': [6.5440, -7.4930],
  'Issia': [6.4920, -6.5860], 'Jacqueville': [5.2050, -4.4150], 'Katiola': [8.1370, -5.1010], 'Korhogo': [9.4580, -5.6290],
  'Man': [7.4120, -7.5540], 'Odienné': [9.5100, -7.5690], 'San-Pédro': [4.7480, -6.6360], 'Sassandra': [4.9510, -6.0830],
  'Sinfra': [6.6210, -5.9110], 'Soubré': [5.7850, -6.6080], 'Séguéla': [7.9610, -6.6730], 'Tiassalé': [5.8980, -4.8230],
  'Touba': [8.2830, -7.6830], 'Toumodi': [6.5570, -5.0190], 'Yamoussoukro': [6.8270, -5.2890], 'Abidjan': [5.3450, -4.0240],
};
let userPos = null;
const geoOf = l => {
  const q = (l.quartier || '').replace(/\s*\d+(e|ᵉ).*$/, '').trim();
  return GEO[l.quartier] || GEO[q] || GEO[l.commune] || GEO[l.ville] || null;
};
function distKm(l) {
  const g = geoOf(l);
  if (!userPos || !g) return 1e6;
  const R = 6371, rad = x => x * Math.PI / 180;
  const dLat = rad(g[0] - userPos[0]), dLon = rad(g[1] - userPos[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(userPos[0])) * Math.cos(rad(g[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
const distTxt = l => {
  const d = distKm(l);
  return d >= 1e6 ? '' : d < 1 ? 'à moins d’1 km' : `à ${d < 10 ? d.toFixed(1).replace('.', ',') : Math.round(d)} km`;
};
let kindF = 'all';
function filtered() {
  const q = sQ.value, b = +sB.value, d = +sD.value;
  const [kind, place] = q.split(':');
  const res = LISTINGS.filter(l => getStatus(l.id).s !== 'loue' && !(l.until && l.until < Date.now()) && (kindF === 'all' || (kindF === 'recherche') === isSeek(l)) && (!q || (kind === 'c' ? l.commune === place : l.ville === place)) && (!b || per(l) <= b) && l.dispo <= d);
  return res.sort((a, z) => sortBy === 'prix' ? per(a) - per(z) : sortBy === 'pres' && userPos ? distKm(a) - distKm(z) : a.age - z.age);
}

/* ---------- Count-up ---------- */
function countTo(el, to) {
  const from = +el.textContent || 0;
  if (reduceMotion || !from || from === to) { el.textContent = to; return; }
  const t0 = performance.now();
  const step = now => {
    const p = Math.min(1, (now - t0) / 450);
    el.textContent = Math.round(from + (to - from) * (1 - Math.pow(1 - p, 3)));
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/* ---------- Cards ---------- */
const grid = $('#grid');
// Photos d'exemple : taille adaptée à l'écran (moins de données sur mobile et en connexion lente)
const CAN_HOVER = matchMedia('(hover: hover) and (pointer: fine)').matches;
const CARD_SIZES = '(max-width: 600px) 92vw, (max-width: 1024px) 46vw, 380px';
const imgAttrs = p => !p ? `src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=="` : p.src ? `src="${p.src}"`
  : `src="${photo(p.id, 800, 600)}" srcset="${photo(p.id, 480, 360)} 480w, ${photo(p.id, 800, 600)} 800w" sizes="${CARD_SIZES}"`;
// Colocataire : la carte affiche l'initiale du prénom ; sa photo n'apparaît qu'en miniature dans « Voir le profil »
const seekInitial = (l, cls) => `<span class="${cls}">${esc((l.prenom || '?').charAt(0).toUpperCase())}</span>`;
const seekAvatar = (l, cls, w) => l.photos.length
  ? `<img class="${cls} is-photo" src="${src(l.photos[0], w, w)}" alt="Photo de ${esc(l.prenom || 'l’annonceur')}" loading="lazy" decoding="async" width="${w}" height="${w}">`
  : `<span class="${cls}">${esc((l.prenom || '?').charAt(0))}</span>`;
const job = l => l.activite === 'Autre' ? '' : l.activite;   // « Autre » seul ne dit rien
const cardMedia = l => isSeek(l)
  ? `<span class="card__seek">${seekInitial(l, `card__seek-av${certified(l) ? ' is-certified' : ''}`)}<span class="card__seek-txt">${esc(l.prenom)}, ${l.years} ans</span>${job(l) ? `<span class="card__seek-sub">${esc(job(l))}</span>` : ''}</span>`
  : `<img ${imgAttrs(l.photos[0])} alt="" loading="lazy" decoding="async" width="800" height="600">
      ${l.photos[1] && CAN_HOVER ? `<img ${imgAttrs(l.photos[1])} alt="" loading="lazy" decoding="async" width="800" height="600">` : ''}
      <span class="card__count"><i data-lucide="images"></i>${l.photos.length}</span>`;
const cardMeta = l => isSeek(l)
  ? [l.wantType ? `${l.wantType} ${l.wantPieces ? pieces(l.wantPieces) : ''}`.trim() : 'Tout type de logement', WHEN[l.dispo]]
  : isRent(l)
  ? [typeTxt(l), l.coloc ? `colocation jusqu’à ${l.occupants}` : 'location seule', DISPO[l.dispo]]
  : [pieces(l.pieces), `${l.places} place${l.places > 1 ? 's' : ''} sur ${l.chambres}`, DISPO[l.dispo]];
const cardPrice = l => isSeek(l)
  ? `<strong>${fmt(l.budget)} F</strong><span>/ mois max</span><small>budget par personne</small>`
  : isRent(l)
  ? `<strong>${fmt(l.loyer)} F</strong><span>/ mois</span><small>${l.coloc ? `soit ≈ ${fmt(per(l))} F / pers. à ${l.occupants}` : `caution ${l.caution} mois · avance ${l.avance} mois`}</small>`
  : `<strong>${fmt(per(l))} F</strong><span>/ mois</span><small>par personne · total ${fmt(l.loyer)} F</small>`;
const card = (l, i) => `
  <article class="card card--${isSeek(l) ? 'seek' : isRent(l) ? 'rent' : 'coloc'}" style="--i:${i}">
    <button class="card__media" type="button" data-open="${l.id}" aria-label="${isSeek(l) ? 'Voir l’annonce' : 'Visiter en photos'} : ${esc(l.title)}, ${esc(lieuCourt(l))}">
      ${cardMedia(l)}
      <span class="card__avail">${statusBadge(l, true)}</span>
      <span class="card__flag">${KIND_LABEL(l)}</span>
    </button>
    <div class="card__body">
      <p class="card__place"><span>${certified(l) ? cBadge() : ''}${esc(lieuCourt(l))}${l.user && !isSeek(l) && scoreOf(l) != null ? `<b class="card__trust${vBadge(l) ? ' is-verified' : ''}" title="${vBadge(l) ? `${vBadge(l)} · ` : ''}score de confiance ${scoreOf(l)} / 100"><i data-lucide="${vBadge(l) ? 'badge-check' : 'shield-check'}"></i>${scoreOf(l)}</b>` : ''}</span>${userPos && distTxt(l) ? `<span class="card__dist">${distTxt(l)}</span>` : `<span class="card__ago${l.age < 48 ? ' is-new' : ''}">`}${userPos && distTxt(l) ? '' : `${l.age < 48 ? 'Nouveau · ' : ''}${ago(l.age)}</span>`}</p>
      <h3 class="card__title">${l.user ? `<a href="${listingPath(l)}" data-open="${l.id}">${esc(l.title)}</a>` : esc(l.title)}</h3>
      <p class="card__meta">${cardMeta(l).map(m => `<span>${esc(m)}</span>`).join('')}</p>
      <div class="card__foot">
        <p class="card__price">${cardPrice(l)}</p>
        <button class="card__open" type="button" data-open="${l.id}">${isSeek(l) ? 'Voir le profil' : 'Voir l’annonce'} <i data-lucide="arrow-up-right"></i></button>
      </div>
    </div>
  </article>`;

function renderLive() {
  const free = LISTINGS.reduce((n, l) => n + l.places, 0);
  const fresh = LISTINGS.filter(l => l.age < 24 * 7).length;
  const cities = new Set(LISTINGS.map(l => l.ville)).size;
  if (!$('#liveLine')) return;
  $('#liveLine').innerHTML = `
    <a href="#annonces" class="live__stat"><strong>${free}</strong> place${free > 1 ? 's' : ''} libre${free > 1 ? 's' : ''}</a>
    <a href="#nouveautes" class="live__stat"><strong>${fresh}</strong> nouvelle${fresh > 1 ? 's' : ''} cette semaine</a>
    <span class="live__stat"><strong>${cities}</strong> ville${cities > 1 ? 's' : ''}</span>`;
}
function syncQuick() { $$('.quick__chip').forEach(c => c.setAttribute('aria-pressed', String(c.dataset.q === sQ.value))); }
$$('.quick__chip').forEach(c => c.addEventListener('click', () => {
  sQ.value = sQ.value === c.dataset.q ? '' : c.dataset.q;
  sQ.dispatchEvent(new Event('change'));
}));
let loaded = false, loadFailed = false;   // tant que la base n'a pas répondu : silhouettes, jamais « 0 annonce »
function render(animate) {
  if (typeof syncTokens === 'function') syncTokens();
  if (!loaded) return;
  renderLive(); syncQuick();
  const res = filtered();
  const paint = () => {
    grid.innerHTML = res.map(card).join('');
    grid.removeAttribute('aria-busy');
    $('#empty').hidden = res.length > 0;
    icons();
    // Animation seulement si la liste affichée change (évite de rejouer l'entrée à chaque mise à jour)
    const key = res.map(l => l.id).join(',');
    if (window.MOTION && (animate || key !== render.key)) MOTION.cardsIn(res.length ? grid : $('#empty'));
    render.key = key;
  };
  if (animate && window.MOTION) MOTION.swap(grid, paint); else paint();
  if (window.MOTION) { MOTION.pill($('.kinds')); MOTION.pill($('.sort')); }
  $('#emptyText').innerHTML = loadFailed ? '<strong>Les annonces ne se chargent pas.</strong> Vérifiez votre connexion, puis rechargez la page.' : LISTINGS.length ? '<strong>Rien ici pour l’instant.</strong> Suivez la chaîne WhatsApp Cohabitt : chaque nouvelle annonce y arrive dès sa sortie.' : '<strong>Cohabitt vient d’ouvrir.</strong> Publiez la première annonce, ou suivez la chaîne WhatsApp Cohabitt pour recevoir les nouvelles dès leur sortie.';
  $('#clear').hidden = !LISTINGS.length;
  $('#emptyPublish').hidden = loadFailed || !!LISTINGS.length;
  countTo($('#count'), res.length);
  countTo($('#resCount'), res.length);
  $('#countWord').textContent = res.length === 1 ? 'annonce' : 'annonces';
  $('#count').hidden = res.length === 0;   // « Voir les annonces » plutôt que « Voir les 0 annonce »
  $('#resCount').hidden = res.length === 0;
  $('#resWord').textContent = res.length > 1 ? 'annonces' : res.length ? 'annonce' : 'Aucune annonce';
  icons();
}

[sQ, sB, sD].forEach(sel => sel.addEventListener('change', () => {
  fitToken(sel);
  const t = sel.closest('.token');
  t.classList.remove('is-pulse'); void t.offsetWidth; t.classList.add('is-pulse');
  render(true);
}));
$('#search').addEventListener('submit', e => e.preventDefault());
// Tous les filtres à zéro : lieu, budget, date et type d'annonce
function resetFilters() {
  sQ.value = ''; sB.value = '0'; sD.value = '9'; fitAll();
  kindF = 'all';
  $$('.kinds button').forEach(x => x.setAttribute('aria-checked', String(x.dataset.kind === 'all')));
}
$('#clear').addEventListener('click', () => { resetFilters(); render(true); $('.kinds button').focus({ preventScroll: true }); });
$$('.kinds button').forEach(b => b.addEventListener('click', () => {
  kindF = b.dataset.kind;
  $$('.kinds button').forEach(x => x.setAttribute('aria-checked', String(x === b)));
  window.MOTION && MOTION.pill($('.kinds'));
  render(true);
}));
$$('.sort button').forEach(b => b.addEventListener('click', () => { setSort(b.dataset.sort); render(true); }));
if (window.MOTION) { MOTION.pill($('.kinds'), true); MOTION.pill($('.sort'), true); }
$('#menuNew').textContent = LISTINGS.filter(l => l.age < 48).length;

const sortNear = $('#sortNear');
function setSort(key) {
  sortBy = key;
  $$('.sort button').forEach(x => x.setAttribute('aria-checked', String(x.dataset.sort === key)));
  window.MOTION && MOTION.pill($('.sort'));
}
// Proposée uniquement dans le choix du lieu (« Près de moi »), jamais d'elle-même
const LOC_OFF = 'Classer les annonces par distance';
let loc = { state: 'off', msg: LOC_OFF };
const nearHTML = () => `<button type="button" class="pk-all pk-near${loc.state === 'on' ? ' is-on' : ''}" id="pkNear" aria-pressed="${loc.state === 'on'}"${loc.state === 'busy' ? ' disabled' : ''}><i data-lucide="map-pin"></i><span><strong>Près de moi</strong><small role="status">${loc.msg}</small></span></button>`;
function locState(state, msg) {
  loc = { state, msg };
  const b = $('#pkNear');
  if (!b) return;
  b.outerHTML = nearHTML(); icons();
  if (state !== 'busy') $('#pkNear').focus({ preventScroll: true });
}
function locOn(pos, quiet) {
  userPos = [pos.coords.latitude, pos.coords.longitude];
  sortNear.hidden = false;
  setSort('pres');
  locState('on', 'Activé. Touchez pour désactiver.');
  render();
  if (!quiet) { if ($('#pkNear')) closePicker(true); toast('Annonces classées de la plus proche à la plus éloignée', 'map-pin'); }
  try { sessionStorage.setItem('mc_geo', '1'); } catch {}
}
function locOff() {
  userPos = null;
  sortNear.hidden = true;
  if (sortBy === 'pres') setSort('recent');
  locState('off', LOC_OFF);
  render();
  try { sessionStorage.removeItem('mc_geo'); } catch {}
}
function locAsk(quiet) {
  if (!('geolocation' in navigator) || !window.isSecureContext) { locState('denied', 'Localisation indisponible sur ce navigateur. Choisissez votre commune dans la recherche.'); return; }
  locState('busy', 'Autorisez la localisation dans la fenêtre du navigateur…');
  navigator.geolocation.getCurrentPosition(p => locOn(p, quiet), err => {
    locState('denied', err.code === 1
      ? 'Localisation refusée. Autorisez-la dans les réglages du navigateur, ou choisissez votre commune.'
      : 'Position introuvable pour l’instant. Réessayez dans un endroit dégagé.');
  }, { enableHighAccuracy: false, timeout: 12000, maximumAge: 10 * 60 * 1000 });
}
// Après l'inscription : petit rappel pour envoyer ses documents et certifier son compte
const vpBox = $('#verifPop');
function verifPop(show) {
  if (show) {
    vpBox.hidden = false; void vpBox.offsetWidth; vpBox.classList.add('is-in');
  } else {
    vpBox.classList.remove('is-in');
    setTimeout(() => { if (!vpBox.classList.contains('is-in')) vpBox.hidden = true; }, 450);
  }
}
$('#vpClose').addEventListener('click', () => verifPop(false));
$('#vpGo').addEventListener('click', () => { verifPop(false); openAccountTab('tVerif'); });
// Pop-up du Cadeau de Noël : une fois par jour au plus, jamais par-dessus une autre fenêtre ni pendant une saisie
const noelDlg = $('#noelDlg');
const NOEL_EVERY = 24 * 60 * 60 * 1000;
function noelPop() {
  if (!giftOn() || document.querySelector('dialog[open]') || document.body.classList.contains('menu-open')) return;
  if (/^#(u-|publier)/.test(location.hash) || /^(INPUT|SELECT|TEXTAREA)$/.test((document.activeElement || {}).tagName)) return;
  let last = 0; try { last = +localStorage.getItem('mc_noel_at') || 0; } catch {}
  if (Date.now() - last < NOEL_EVERY) return;
  try { localStorage.setItem('mc_noel_at', String(Date.now())); } catch {}
  noelDlg.showModal();
}
$('#noelGo').addEventListener('click', () => { noelDlg.close(); openPublish(); });
noelDlg.addEventListener('click', e => { if (e.target === noelDlg) noelDlg.close(); });
// Déjà autorisée pendant cette visite : on réactive sans redemander
try { if (sessionStorage.getItem('mc_geo') && navigator.permissions) navigator.permissions.query({ name: 'geolocation' }).then(p => { if (p.state === 'granted') locAsk(true); }).catch(() => {}); } catch {}

/* ---------- Apartment sheet + photo tour ---------- */
const sheet = $('#sheet');
const track = $('#track');
const thumbs = $('#thumbs');
let cur = null, idx = 0;

function go(i) {
  if (!cur || !cur.photos.length) return;
  idx = Math.max(0, Math.min(cur.photos.length - 1, i));
  track.style.transform = `translateX(${-idx * 100}%)`;
  $('#room').innerHTML = esc(cur.photos[idx].room) + photoMeta(cur, idx); icons();
  $('#index').textContent = `${idx + 1} / ${cur.photos.length}`;
  $('#prev').disabled = idx === 0;
  $('#next').disabled = idx === cur.photos.length - 1;
  $$('.thumb', thumbs).forEach((t, k) => {
    t.setAttribute('aria-selected', String(k === idx));
    if (k === idx) thumbs.scrollTo({ left: t.offsetLeft - (thumbs.clientWidth - t.offsetWidth) / 2, behavior: reduceMotion ? 'auto' : 'smooth' });
  });
}

function openSheet(id) {
  cur = LISTINGS.find(l => l.id === id);
  if (!cur) return;
  const l = cur;
  const seek = isSeek(l), noPh = seek || !l.photos.length;
  $('#tour').hidden = noPh;
  $('#seeker').hidden = !noPh;
  sheet.classList.toggle('sheet--seek', noPh);
  if (noPh) {
    $('#skAvatar').outerHTML = seekAvatar(l, 'seeker__avatar', 256).replace('class="seeker__avatar', 'id="skAvatar" class="seeker__avatar');
    $('#skName').innerHTML = `${seek ? `${esc(l.prenom)}, ${l.years} ans` : esc(typeTxt(l))}${certified(l) ? ` ${cBadge()}` : ''}`;
    // Le reste (budget, lieu, nombre de colocataires) est dit une seule fois, à côté
    $('#skChips').innerHTML = (seek ? [['briefcase', job(l)], ['calendar-days', WHEN[l.dispo]]] : [['calendar-days', DISPO[l.dispo]]])
      .filter(([, t]) => t).map(([ic, t]) => `<li><i data-lucide="${ic}"></i>${esc(t)}</li>`).join('');
  } else {
    track.innerHTML = l.photos.map((p, k) => `<img src="${src(p, 1400, 1050)}" alt="${esc(p.room)}, ${esc(l.title)}, ${esc(lieuCourt(l))}" ${k ? 'loading="lazy"' : ''} draggable="false">`).join('');
    thumbs.innerHTML = l.photos.map((p, k) => `<button class="thumb" role="tab" type="button" data-i="${k}" title="${esc(p.room)}"><img src="${src(p, 200, 134)}" alt=""><span class="sr-only">${esc(p.room)}</span></button>`).join('');
  }
  $('#sPlace').textContent = seek ? lieu(l) : `${lieu(l)} · ${DISPO[l.dispo]}`;
  $('#sStatus').innerHTML = statusBadge(l);
  $('#sheetTitle').textContent = l.title;
  const who = seek ? 'Cherche des colocataires' : isRent(l) || l.role === 'proprietaire' ? 'Propriétaire' : 'Colocation';
  const vb = !seek && vBadge(l);
  $('#sVerified').innerHTML = (certified(l) ? `${cBadge('Compte certifié')} ` : '') + (seek ? `Publiée ${ago(l.age)}` : vb ? `<b class="vbadge"><i data-lucide="badge-check"></i>${vb}</b> · publiée ${ago(l.age)}` : `${who} · publiée ${ago(l.age)}`);
  $('#sPer').textContent = fmt(seek ? l.budget : isRent(l) ? l.loyer : per(l));
  $('#sUnit').textContent = seek ? 'FCFA / pers. / mois max' : isRent(l) ? 'FCFA / mois' : 'FCFA / pers. / mois';
  $('#sSplit').innerHTML = seek
    ? ''
    : isRent(l)
    ? (l.coloc ? Array.from({ length: l.occupants }, () => '<i></i>').join('') + `<span>≈ ${fmt(per(l))} F / pers. à ${l.occupants}</span>` : '')
    : Array.from({ length: l.chambres }, (_, k) => `<i class="${k < l.chambres - l.places ? 'is-taken' : k === l.chambres - l.places ? 'is-you' : ''}"></i>`).join('') + `<span>${l.places} place${l.places > 1 ? 's' : ''} sur ${l.chambres}</span>`;
  const entree = n => `${fmt(l.loyer * n)} FCFA`;
  $('#sRows').innerHTML = seek
    ? `<dt>Logement recherché</dt><dd>${esc(l.wantType || 'Peu importe')}${l.wantPieces ? ` · ${pieces(l.wantPieces)}` : ''}</dd>
       <dt>Loyer total visé</dt><dd>≈ ${fmt(l.budget * (l.besoin + 1))} FCFA</dd>
       ${l.genre && l.genre !== 'Peu importe' ? `<dt>Recherche plutôt</dt><dd>${esc(l.genre)}</dd>` : ''}`
    : isRent(l)
    ? `<dt>Loyer mensuel</dt><dd>${fmt(l.loyer)} FCFA</dd>
       <dt>Logement</dt><dd>${esc(typeTxt(l))}</dd>
       <dt>À l’entrée <small>${l.caution} mois caution + ${l.avance} mois avance</small></dt><dd>${entree(l.caution + l.avance)}</dd>
       <dt>Colocation</dt><dd>${l.coloc ? `Acceptée, jusqu’à ${l.occupants}` : 'Non'}</dd>
       <dt>Publiée par</dt><dd>Le propriétaire</dd>`
    : l.caution
    ? `<dt>Loyer total du logement</dt><dd>${fmt(l.loyer)} FCFA</dd>
       <dt>Logement</dt><dd>${esc(l.type)} · ${pieces(l.pieces)}</dd>
       <dt>Partagé entre</dt><dd>${l.chambres} colocataires</dd>
       <dt>Charges par personne</dt><dd>${fmt(l.charges)} FCFA</dd>
       <dt>Votre entrée <small>${l.caution} mois caution + ${l.avance} mois avance</small></dt><dd>${fmt(per(l) * (l.caution + l.avance))} FCFA</dd>`
    : `<dt>Loyer total du logement</dt><dd>${fmt(l.loyer)} FCFA</dd>
       <dt>Logement</dt><dd>${esc(l.type)} · ${pieces(l.pieces)}</dd>
       <dt>Partagé entre</dt><dd>${l.chambres} colocataires</dd>
       <dt>Publiée par</dt><dd>${l.role === 'proprietaire' ? 'Le propriétaire' : 'Un locataire'}</dd>`;
  $('#sDesc').textContent = l.desc;
  $('#sAmenH').textContent = seek ? 'Ses habitudes' : 'Dans le logement';
  $('#sAmen').innerHTML = seek
    ? (l.habits || []).map(k => `<li><i data-lucide="${HABITS[k][1]}"></i>${HABITS[k][0]}</li>`).join('') || '<li class="is-off">Non précisées</li>'
    : (() => {
      const on = AMEN.filter(([k]) => l.tags.includes(k)), off = AMEN.filter(([k]) => !l.tags.includes(k));
      return on.map(([, label, ic]) => `<li><i data-lucide="${ic}"></i>${label}</li>`).join('')
        + (off.length ? `<li class="amen__off">Non inclus : ${off.map(([, label]) => label.toLowerCase()).join(', ')}</li>` : '');
    })();
  $('#sNear').innerHTML = l.near.map(([ic, t]) => `<li><i data-lucide="${ic}"></i>${t}</li>`).join('');
  $('#sNear').previousElementSibling.hidden = $('#sNear').hidden = !l.near.length;
  renderTrust(l);
  renderContact();
  icons();
  if (!noPh) go(0);
  if (!sheet.open) sheetReturn = { url: location.pathname + location.search, title: document.title };
  history.replaceState(null, '', l.user ? listingPath(l) : `#${l.id}`);
  if (window.VISITE) VISITE(l.id);   // mesure anonyme : annonce ouverte
  document.title = `${seek ? l.title : `${l.title} · ${lieuCourt(l)}`} — Cohabitt`;
  sheet.showModal();
  document.body.classList.add('is-locked');
  $('.info', sheet).scrollTop = 0;
  const inner = $('.sheet__inner', sheet); inner.scrollTop = 0; inner.scrollLeft = 0;
}
let sheetReturn = null;   // adresse et titre de la page avant l'ouverture d'une annonce
function closeSheet() { sheet.close(); }
sheet.addEventListener('close', () => {
  document.body.classList.remove('is-locked');
  const back = sheetReturn || { url: '/' + location.search, title: document.title };
  history.replaceState(null, '', back.url.startsWith('/annonce/') ? '/' : back.url);
  document.title = back.title; sheetReturn = null;
});
$('#close').addEventListener('click', closeSheet);
sheet.addEventListener('click', e => { if (e.target === sheet) closeSheet(); });
$('#prev').addEventListener('click', () => go(idx - 1));
$('#next').addEventListener('click', () => go(idx + 1));
thumbs.addEventListener('click', e => { const t = e.target.closest('.thumb'); if (t) go(+t.dataset.i); });
sheet.addEventListener('keydown', e => {
  if (e.key === 'ArrowRight') { go(idx + 1); e.preventDefault(); }
  if (e.key === 'ArrowLeft') { go(idx - 1); e.preventDefault(); }
});
// Glisser : la photo suit le doigt ; on change de photo au-delà d'1/5 de largeur ou sur un geste rapide
const stage = $('#stage');
let drag = null;
stage.addEventListener('pointerdown', e => {
  if (e.button > 0 || e.target.closest('button') || !cur || cur.photos.length < 2) return;
  drag = { x: e.clientX, y: e.clientY, t: performance.now(), dx: 0, axis: null, id: e.pointerId };
});
stage.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (!drag.axis) {
    if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
    drag.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
    if (drag.axis === 'y') { drag = null; return; }      // défilement vertical : on laisse faire la page
    stage.setPointerCapture(e.pointerId);
    track.style.transition = 'none';
  }
  const atEdge = (idx === 0 && dx > 0) || (idx === cur.photos.length - 1 && dx < 0);
  drag.dx = atEdge ? dx / 3 : dx;                         // résistance aux extrémités
  track.style.transform = `translateX(calc(${-idx * 100}% + ${drag.dx}px))`;
});
const endDrag = e => {
  if (!drag || e.pointerId !== drag.id) return;
  const d = drag; drag = null;
  if (d.axis !== 'x') return;
  track.style.transition = '';
  const w = stage.clientWidth, v = Math.abs(d.dx) / Math.max(1, performance.now() - d.t);
  const move = Math.abs(d.dx) > w / 5 || v > 0.45 ? (d.dx < 0 ? 1 : -1) : 0;
  go(idx + move);
};
stage.addEventListener('pointerup', endDrag);
stage.addEventListener('pointercancel', endDrag);
// Message de partage : tout ce qu'il faut savoir sur l'annonce + son lien (jamais le numéro de l'annonceur)
// Adresse publique d'une annonce (page servie toute prête : Google et aperçus WhatsApp avec photo et prix)
const slugify = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/œ/g, 'oe').replace(/æ/g, 'ae')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 70).replace(/-+$/, '') || 'annonce';
const listingPath = l => `/annonce/${encodeURIComponent(l.id)}/${slugify(l.title)}`;
const listingUrl = l => l.user ? `https://cohabitt.com${listingPath(l)}` : `${location.origin}/#${l.id}`;
function shareText(l) {
  const url = listingUrl(l);
  const F = n => `${fmt(n)} FCFA`;
  const lines = [];
  if (isSeek(l)) {
    lines.push(`🤝 ${l.prenom ? `${l.prenom}, ${l.years} ans, cherche` : 'Cherche'} ${l.besoin} colocataire${l.besoin > 1 ? 's' : ''} pour louer ensemble`, '',
      `📍 Secteur : ${lieu(l)}`,
      `💰 Budget : ${F(l.budget)} / pers. / mois max (≈ ${F(l.budget * (l.besoin + 1))} de loyer total)`,
      `🏠 Recherche : ${l.wantType || 'peu importe le logement'}${l.wantPieces ? `, ${pieces(l.wantPieces)}` : ''}`,
      `📅 Emménagement : ${(WHEN[l.dispo] || '').toLowerCase() || 'à convenir'}`);
    if (l.activite) lines.push(`👤 Profil : ${l.activite}${l.genre && l.genre !== 'Peu importe' ? ` · recherche plutôt ${l.genre.toLowerCase()}` : ''}`);
    const hab = (l.habits || []).map(k => HABITS[k] && HABITS[k][0]).filter(Boolean);
    if (hab.length) lines.push(`✨ Habitudes : ${hab.join(', ')}`);
  } else {
    lines.push(`${isRent(l) ? `🏠 ${typeTxt(l)} à louer${l.coloc ? ', colocation acceptée' : ''}` : '🏠 Place en colocation'}`, `*${l.title}*`, '',
      `📍 ${lieu(l)}`);
    if (isRent(l)) {
      lines.push(`💰 Loyer : ${F(l.loyer)} / mois${l.coloc ? ` (≈ ${F(per(l))} / pers. à ${l.occupants})` : ''}`,
        `🔑 À l’entrée : ${l.caution} mois de caution + ${l.avance} mois d’avance, soit ${F(l.loyer * (l.caution + l.avance))}`);
    } else {
      lines.push(`💰 ${F(l.part || per(l))} / pers. / mois${l.charges ? ` + ${F(l.charges)} de charges` : ''}`,
        `🏠 ${l.type ? `${l.type}${l.pieces > 1 ? ` ${pieces(l.pieces)}` : ''} · ` : ''}${l.places} place${l.places > 1 ? 's' : ''} libre${l.places > 1 ? 's' : ''} sur ${l.chambres}`);
      if (l.caution) lines.push(`🔑 Caution : ${l.caution} mois de part de loyer`);
    }
    lines.push(`📅 ${DISPO[l.dispo] || 'Disponibilité à confirmer'}`);
    const am = AMEN.filter(([k]) => (l.tags || []).includes(k)).map(([, label]) => label);
    if (am.length) lines.push(`✅ ${am.join(' · ')}`);
    const near = (l.near || []).map(n => n[1]).filter(Boolean).slice(0, 3);
    if (near.length) lines.push(`🚌 À proximité : ${near.join(', ')}`);
  }
  // Confiance : uniquement ce qui est réellement vérifié
  const trust = [];
  const vb = !isSeek(l) && vBadge(l); if (vb) trust.push(vb);
  const sc = scoreOf(l); if (l.user && !isSeek(l) && sc != null && sc >= 60) trust.push(`confiance ${sc}/100`);
  const pc = l.photo_check; if (pc && pc.total && pc.verified >= pc.total) trust.push('photos vérifiées');
  if (trust.length) lines.push(`🛡️ ${trust.join(' · ')}`);
  const st = getStatus(l.id);
  if (!isSeek(l) && st.s === 'reserve') lines.push('⏳ En cours de réservation');
  if (l.desc && l.desc !== 'Pas encore de description.') lines.push('', l.desc.length > 280 ? `${l.desc.slice(0, 277).trim()}…` : l.desc);
  lines.push('', `👉 ${isSeek(l) ? 'Voir le profil' : 'Voir l’annonce et les photos'} : ${url}`, 'Cohabitt · la colocation en confiance en Côte d’Ivoire');
  return { text: lines.join('\n'), url };
}
$('#shareBtn').addEventListener('click', async () => {
  const { text, url } = shareText(cur);
  try {
    // Le lien est dans le texte : WhatsApp et la plupart des applications n'affichent qu'un seul des deux champs
    if (navigator.share) await navigator.share({ title: `${cur.title} · Cohabitt`, text });
    else { await navigator.clipboard.writeText(text); toast('Annonce copiée avec son lien : collez-la où vous voulez'); }
  } catch (e) {
    if (e && e.name === 'AbortError') return;          // partage annulé
    try { await navigator.clipboard.writeText(text); toast('Annonce copiée avec son lien'); } catch { prompt('Copiez le lien de l’annonce :', url); }
  }
});
grid.addEventListener('click', e => {
  const b = e.target.closest('[data-open]'); if (!b) return;
  if (b.tagName === 'A' && (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1)) return;   // nouvel onglet : la page de l'annonce
  e.preventDefault(); openSheet(b.dataset.open);
});

/* ---------- Portefeuille : crédits d'annonces et de contacts, par numéro ---------- */
const EMPTY_WALLET = { gift: 0, own: 0, ownUntil: 0, sk: 0, contacts: 0, weekUntil: 0 };
// Solde tenu par le serveur ; copie locale pour l'affichage, mise à jour à chaque réponse
let WALLET = { tel: null, ...EMPTY_WALLET };
const wallet = (tel = (account() || {}).tel) => (tel && WALLET.tel === tel ? { ...EMPTY_WALLET, ...WALLET } : { ...EMPTY_WALLET });
function setWallet(tel, w) { if (w) WALLET = { tel, ...EMPTY_WALLET, ...w }; if (typeof accDlg !== 'undefined' && accDlg.open) renderAccount(); renderGift(); }
const dateFr = t => new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
const plural2 = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`;

/* ---------- Contacts : un annonceur débloqué ne se paie jamais deux fois ---------- */
const unlocked = new Set();
const isUnlocked = l => unlocked.has(l.id);
function applyUnlocks(list) {
  (list || []).forEach(u => {
    unlocked.add(u.id);
    const l = LISTINGS.find(x => x.id === u.id);
    if (l && u.tel) { l.tel = u.tel; if (u.contact) l.contact = u.contact; }
  });
}
// Compte, crédits et contacts débloqués du numéro connecté
async function syncAccount() {
  const acc = account();
  if (!acc) return;
  try {
    if (!session() || session().tel !== acc.tel) throw Object.assign(new Error('no_session'), { code: 'no_session' });
    const [a, list] = await Promise.all([rpc('account_upsert', { p_session: sid() }), rpc('my_unlocks', { p_session: sid() })]);
    if (!a) { store.set('mc_account', null); renderAccountBtn(); return; }
    setAccount(a);   // met à jour le portefeuille et le badge « Compte certifié »
    applyUnlocks(list);
    if (sheet.open && cur) renderContact();
  } catch (e) {
    if (e.code === 'no_session') { store.set('mc_account', null); store.set('mc_session', null); renderAccountBtn(); }   // session expirée : reconnexion par code
  }
}
function contactState() {
  const w = wallet();
  if (w.weekUntil > Date.now()) return { week: w.weekUntil };
  return { left: w.contacts };
}
function renderContact() {
  const l = cur;
  const open = isUnlocked(l);
  const st = account() ? contactState() : { left: 0 };
  const verb = 'Contacter';
  $('#sContact').hidden = !open;
  $('#visitBtn').hidden = open;
  $('#passNote').hidden = open;
  $('#visitLabel').textContent = st.week ? `${verb} · inclus` : st.left ? `${verb} · 1 contact` : `${verb} · dès ${fmt(OFFERS.contact[0].amount)} F`;
  $('#passNote').innerHTML = st.week
    ? `<i data-lucide="ticket"></i> Pass semaine actif jusqu’au <strong>${dateFr(st.week)}</strong> : contacts illimités.`
    : st.left
    ? `<i data-lucide="ticket"></i> Il vous reste <strong>${plural2(st.left, 'contact')}</strong>.`
    : `<i data-lucide="ticket"></i> ${OFFERS.contact[0].credits} contacts pour ${fmt(OFFERS.contact[0].amount)} F ou illimité 7 jours pour ${fmt(OFFERS.contact[1].amount)} F. Chaque annonceur ne se paie qu’une fois.`;
  if (typeof renderResa === 'function') renderResa();
  if (typeof renderVisit === 'function') renderVisit();
  $('#ctaContact').hidden = !open;
  $('#sContact').hidden = true;          // le contact s'affiche désormais en bas de la fiche
  if (!open) return;
  // Annonces publiées sur le site : WhatsApp direct de l'annonceur.
  // Annonces d'exemple (sans numéro) : mise en relation via le WhatsApp de Cohabitt.
  const who = (l.contact || (isSeek(l) ? l.prenom : '') || 'L’annonceur').split(' · ');
  $('#ctaWho').textContent = l.tel ? `${who[0]}${who[1] ? ` · ${who[1]}` : ''}` : 'Mise en relation par Cohabitt';
  $('#ctaNum').textContent = l.tel ? `+225 ${l.tel.replace(/(\d{2})(?=\d)/g, '$1 ')}` : `${who[0]} · via WhatsApp`;
  $('#ctaTel').href = l.tel ? `tel:+225${l.tel}` : wa(contactMessage(l));
  if (l.tel) $('#ctaTel').removeAttribute('target'); else { $('#ctaTel').target = '_blank'; $('#ctaTel').rel = 'noopener'; }
  $('#ctaWa').href = l.tel ? `https://wa.me/225${l.tel}?text=${encodeURIComponent(contactMessage(l))}` : wa(contactMessage(l));
  $('#ctaWa').setAttribute('aria-label', `Écrire à ${who[0]} sur WhatsApp, message prérempli`);
}
// Message WhatsApp prérempli : reprend l'offre telle qu'elle est publiée, pour que l'annonceur sache tout de suite de quoi on parle
function contactMessage(l) {
  const me = (account() || {}).prenom;
  const hello = `Bonjour${(l.contact || '').split(' · ')[0] && l.tel ? ` ${(l.contact || '').split(' · ')[0]}` : ''},`;
  const url = listingUrl(l);
  const F = n => `${fmt(n)} FCFA`;
  if (isSeek(l)) return [
    `Bonjour ${l.prenom || ''},`.replace(' ,', ','),
    `${me ? `Je m’appelle ${me}. ` : ''}J’ai vu votre annonce « ${l.title} » sur Cohabitt : vous cherchez ${l.besoin} colocataire${l.besoin > 1 ? 's' : ''} vers ${lieu(l)}, avec un budget de ${F(l.budget)} par personne et par mois.`,
    `Je cherche aussi une colocation dans ce secteur. Seriez-vous disponible pour en parler, ou pour se rencontrer cette semaine ?`,
    `Annonce : ${url}`].join('\n\n');
  const offer = isRent(l)
    ? `${typeTxt(l)} à ${lieu(l)}, ${F(l.loyer)} par mois${l.caution || l.avance ? ` (${l.caution} mois de caution + ${l.avance} mois d’avance)` : ''}${l.coloc ? `, colocation acceptée jusqu’à ${l.occupants}` : ''}`
    : `la place en colocation à ${lieu(l)}, ${F(l.part || per(l))} par personne et par mois${l.charges ? ` + ${F(l.charges)} de charges` : ''}${l.caution ? `, caution de ${l.caution} mois` : ''}`;
  return [
    hello,
    `${me ? `Je m’appelle ${me} et je ` : 'Je '}vous contacte via Cohabitt pour votre annonce « ${l.title} » : ${offer}.`,
    `${isRent(l) ? 'Le logement est-il toujours disponible ?' : 'La place est-elle toujours libre ?'} Je souhaiterais ${isRent(l) ? 'le visiter' : 'visiter et rencontrer les colocataires'}. Quand seriez-vous disponible ?`,
    `Annonce : ${url}`].join('\n\n');
}
async function unlockContact(l) {
  const tel = account().tel;
  const btn = $('#visitBtn');
  btn.disabled = true;
  let res;
  try { res = await rpc('unlock_contact', { p_session: sid(), p_listing: l.id }); }
  catch (e) {
    btn.disabled = false;
    if (e.code === 'no_credit') { setWallet(tel, { ...wallet(tel), contacts: 0, weekUntil: 0 }); return btn.click(); }
    return toast(sbError(e), 'triangle-alert');
  }
  btn.disabled = false;
  setWallet(tel, res.wallet);
  if (res.tel) { l.tel = res.tel; if (res.contact) l.contact = res.contact; }
  unlocked.add(l.id);
  resaFor = null;
  rpc('my_unlocks', { p_session: sid() }).then(applyUnlocks).catch(() => {});   // les autres annonces du même annonceur
  renderContact();
  icons();
  const w = res.wallet;
  toast(!res.charged ? (w.weekUntil > Date.now() ? 'Contact débloqué, inclus dans votre pass semaine.' : 'Contact débloqué, sans frais : annonceur déjà débloqué.')
    : w.contacts ? `Contact débloqué. Il vous reste ${plural2(w.contacts, 'contact')}.` : 'Contact débloqué. C’était votre dernier contact.', 'key-round');
  $('#sContact').scrollIntoView({ block: 'center', behavior: reduceMotion ? 'auto' : 'smooth' });
}
$('#visitBtn').addEventListener('click', () => {
  const l = cur;
  if (!account()) return openSignup({
    reason: 'Inscrivez-vous gratuitement pour contacter l’annonceur. Vos contacts seront rattachés à votre compte.',
    then: () => { if (sheet.open && cur === l) $('#visitBtn').click(); },
  });
  if (isUnlocked(l)) return renderContact();
  const st = contactState();
  if (st.week || st.left > 0) return unlockContact(l);
  pay({
    title: 'Débloquer le contact',
    lead: `Pour « ${l.title} ». Vous ne paierez plus jamais pour cet annonceur.`,
    offers: OFFERS.contact,
    tel: account().tel,
    listing: l.id,
    kind: 'unlock',
    onSuccess: () => unlockContact(l),
  });
});

/* ---------- Paiement Wave, encaissé via SasPay (minimaliste) : choix de l'offre, numéro, payer ---------- */
const payDlg = $('#pay');
let payCtx = null, payOffer = null;
const payView = v => $$('.pay__view', payDlg).forEach(x => x.hidden = x.dataset.pay !== v);
function pickOffer(key) {
  payOffer = payCtx.offers.find(o => o.key === key) || payCtx.offers[0];
  $$('.offer', payDlg).forEach(x => x.setAttribute('aria-checked', String(x.dataset.key === payOffer.key)));
  $('#payBtnLabel').textContent = `Payer ${fmt(payOffer.amount)} F avec Wave`;
}
function pay(ctx) {
  payCtx = ctx;
  payView('form');
  payDlg.classList.remove('is-done');
  $('#payTitle').textContent = ctx.title;
  $('#payLead').textContent = ctx.lead || '';
  $('#payLead').hidden = !ctx.lead;
  const single = ctx.offers.length === 1;
  $('#payOffers').innerHTML = ctx.offers.map(o => `
    <button type="button" class="offer${single ? ' is-single' : ''}" role="radio" data-key="${o.key}" aria-checked="false">
      <span class="offer__main"><strong>${o.label}${o.tag ? ` <em>${o.tag}</em>` : ''}</strong><small>${o.note}</small></span>
      <span class="offer__price">${fmt(o.amount)}&nbsp;F</span>
    </button>`).join('');
  pickOffer(ctx.selected || ctx.offers[0].key);
  $('#payErr').textContent = '';
  $('#payTel').closest('.phone').classList.remove('is-error');
  const saved = ctx.tel ? ctx.tel.replace(/(\d{2})(?=\d)/g, '$1 ') : store.get('mc_tel', '');
  if (saved && !$('#payTel').value) $('#payTel').value = saved;
  icons();
  payDlg.showModal();
}
$('#payOffers').addEventListener('click', e => { const b = e.target.closest('.offer'); if (b) pickOffer(b.dataset.key); });
$('#payOffers').addEventListener('keydown', e => {
  if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
  e.preventDefault();
  const list = payCtx.offers, i = list.indexOf(payOffer);
  const n = list[(i + (e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1) + list.length) % list.length];
  pickOffer(n.key);
  $(`.offer[data-key="${n.key}"]`, payDlg).focus();
});
function confetti() {
  const box = $('#confetti');
  if (reduceMotion) { box.innerHTML = ''; return; }
  const colors = ['#C9E07A', '#FFD66B', '#BFE3DF', '#1F3D2B', '#FFC9A8', '#FF7A45'];
  box.innerHTML = Array.from({ length: 42 }, (_, i) => {
    const a = (i / 42) * Math.PI * 2 + Math.random() * .4;
    const d = 90 + Math.random() * 110;
    const x = Math.cos(a) * d, y = Math.sin(a) * d - 40;
    const shape = i % 3 === 0 ? 'is-round' : i % 3 === 1 ? 'is-strip' : '';
    return `<i class="${shape}" style="--x:${x.toFixed(0)}px;--y:${y.toFixed(0)}px;--r:${Math.round(Math.random() * 540 - 270)}deg;--c:${colors[i % colors.length]};--d:${(Math.random() * .15).toFixed(2)}s"></i>`;
  }).join('');
}
/* Paiement Wave : le serveur crée la session de paiement ; les crédits ne sont ajoutés qu'à la
   confirmation de Wave (webhook ou vérification serveur). Sans clé Wave côté serveur : paiement simulé. */
const WAVE_FN = `${SB_URL}/functions/v1/wave-checkout`;
const SASPAY_FN = `${SB_URL}/functions/v1/saspay`;
// Prestataire : SasPay dès que sa clé est configurée côté serveur, sinon Wave direct, sinon paiement simulé.
// L'habillage reste toujours celui de Wave (logo, bouton bleu, animation du téléphone Wave).
let PAY_LIVE = false, PAY_FN = WAVE_FN, PAY_PROVIDER = 'wave';
function brandPay() {}
fetch(SASPAY_FN, { headers: { apikey: SB_KEY } }).then(r => r.json()).then(d => {
  if (d.live) { PAY_FN = SASPAY_FN; PAY_PROVIDER = 'saspay'; PAY_LIVE = true; brandPay(); return; }
  return fetch(WAVE_FN, { headers: { apikey: SB_KEY } }).then(r => r.json()).then(w => { PAY_LIVE = !!w.live; });
}).catch(() => fetch(WAVE_FN, { headers: { apikey: SB_KEY } }).then(r => r.json()).then(w => { PAY_LIVE = !!w.live; }).catch(() => {}));
async function waveFn(body) {
  let r, d;
  try { r = await fetch(PAY_FN, { method: 'POST', headers: { apikey: SB_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); d = await r.json().catch(() => ({})); }
  catch { throw Object.assign(new Error('network'), { code: 'network' }); }
  if (!r.ok) throw Object.assign(new Error(d.error || 'server'), { code: d.error || 'server' });
  return d;
}
const PAY_ERR = { not_configured: 'Le paiement est momentanément indisponible. Réessayez dans un instant ou contactez le service client.', wave_unavailable: 'Wave ne répond pas pour le moment. Réessayez dans un instant.', saspay_unavailable: 'Le service de paiement ne répond pas pour le moment. Réessayez dans un instant.', busy: 'Trop de demandes en même temps : réessayez dans une minute.', expired: 'Le délai de paiement est dépassé.', failed: 'Le paiement n’a pas abouti.',
  insufficient_funds: 'Solde Wave insuffisant.', 'insufficient-funds': 'Solde Wave insuffisant.', 'payer-mobile-mismatch': 'Payez avec le numéro Wave indiqué.', timeout: 'Paiement non confirmé pour l’instant.' };
// Attend la confirmation (toutes les 3 s, jusqu'à 20 min) ; s'arrête si la fenêtre est fermée
function waitPayment(payment, stillWaiting = () => true) {
  return new Promise((resolve, reject) => {
    const end = Date.now() + 20 * 60000;
    const tick = async () => {
      if (!stillWaiting()) return reject(Object.assign(new Error('cancel'), { code: 'cancel' }));
      try {
        const st = await waveFn({ action: 'check', session: sid(), payment });
        if (st.status === 'paid') return resolve(st);
        if (st.status === 'failed' || st.status === 'expired') return reject(Object.assign(new Error(st.status), { code: st.status }));
      } catch {}
      if (Date.now() > end) return reject(Object.assign(new Error('timeout'), { code: 'timeout' }));
      setTimeout(tick, 3000);
    };
    setTimeout(tick, 2500);
  });
}
$('#payForm').addEventListener('submit', e => {
  e.preventDefault();
  const tel = $('#payTel');
  if (tel.value.replace(/\D/g, '').length !== 10) {
    $('#payErr').textContent = 'Entrez votre numéro Wave à 10 chiffres.';
    tel.closest('.phone').classList.add('is-error');
    tel.focus();
    return;
  }
  store.set('mc_tel', tel.value);
  const offer = payOffer;
  $('#payWaitAmount').textContent = `${fmt(offer.amount)} F`;
  $('#payWaitTel').textContent = `+225 ${tel.value}`;
  payView('wait');
  $('#payWaitHelp').hidden = true;
  const ctx = payCtx;
  const started = Date.now();
  // Fenêtre ouverte tout de suite (sinon le navigateur la bloque), remplie quand Wave répond
  const win = PAY_LIVE ? window.open('', '_blank') : null;
  waveFn({ action: 'create', session: sid(), offer: offer.key, listing: ctx.listing || null, payer: digits(tel.value), return_url: location.origin })
    .then(async res => {
      if (res.demo) {                                   // paiement simulé, confirmé par le serveur
        await new Promise(ok => setTimeout(ok, Math.max(0, 1900 - (Date.now() - started))));
        return { ...res, wallet: await rpc('wallet_get', { p_session: sid() }) };
      }
      store.set('mc_pending_pay', { payment: res.payment, kind: ctx.kind || '', listing: ctx.listing || ctx.renew || '', at: Date.now() });
      if (win && !win.closed) win.location.href = res.url;
      else { location.href = res.url; return new Promise(() => {}); }   // fenêtre bloquée : on part sur Wave et on reviendra
      $('#payWaitHelp').hidden = false;
      $('#payReopen').onclick = ev => { ev.preventDefault(); window.open(res.url, '_blank'); };
      const st = await waitPayment(res.payment, () => payDlg.open);
      store.set('mc_pending_pay', null);
      return { ...st, payment: res.payment };
    })
    .then(res => {
    if (!payCtx || !payDlg.open) return;
    setWallet(ctx.tel, res.wallet);
    $('#payOkAmount').textContent = `${offer.label} · ${fmt(offer.amount)} F`;
    $('#payOkRef').textContent = `Référence ${res.payment}`;
    payView('ok');
    payDlg.classList.add('is-done');
    confetti();
    setTimeout(() => {
      payDlg.close();
      const done = payCtx && payCtx.onSuccess;
      payCtx = null;
      if (done) done(offer);
    }, reduceMotion ? 900 : 2100);
  }).catch(e => {
    if (win && !win.closed && e.code !== 'timeout') win.close();
    if (!payDlg.open || e.code === 'cancel') return;
    payView('form');
    $('#payErr').textContent = `Paiement non enregistré. ${PAY_ERR[e.code] || sbError(e)}`;
  });
});

/* Retour depuis Wave (?wave=ok|err&p=…) : onglet ouvert par Wave, ou page quittée pour payer */
(async () => {
  const q = new URLSearchParams(location.search);
  const w = q.get('wave') || q.get('pay'), pid = q.get('p');
  if (!w) return;
  history.replaceState(null, '', location.pathname + location.hash);
  if (window.opener && !window.opener.closed) {       // l'onglet d'origine attend déjà la confirmation
    toast(w === 'ok' ? 'Paiement envoyé. Revenez sur l’onglet Cohabitt précédent.' : 'Paiement annulé.', w === 'ok' ? 'circle-check' : 'circle-x');
    setTimeout(() => window.close(), 2500);
    return;
  }
  const pend = store.get('mc_pending_pay', null);
  if (w !== 'ok' || !pid) { store.set('mc_pending_pay', null); return toast('Paiement annulé ou refusé. Aucun montant n’a été débité.', 'circle-x'); }
  toast('Confirmation du paiement…', 'refresh-cw');
  let st;
  try { st = await waitPayment(pid); } catch (e) { return toast(PAY_ERR[e.code] || 'Paiement non confirmé. S’il a été débité, il sera crédité automatiquement.', 'triangle-alert'); }
  store.set('mc_pending_pay', null);
  if (account()) setWallet(account().tel, st.wallet);
  toast(`Paiement confirmé : ${st.label}.`, 'circle-check');
  if (!pend || pend.payment !== pid) return;
  if (pend.kind === 'unlock' && pend.listing) { openSheet(pend.listing); setTimeout(() => $('#visitBtn').click(), 400); }
  else if (pend.kind === 'renew' && pend.listing) renewListing(pend.listing);
  else if (pend.kind === 'publish') { toast('Crédits ajoutés : publiez votre annonce, elle sera mise en ligne sans repayer.', 'circle-check'); openPublish(); }
})();
payDlg.addEventListener('close', () => { if (!payDlg.classList.contains('is-done')) payCtx = null; });
payDlg.addEventListener('cancel', e => { if (!$('[data-pay="form"]', payDlg).hidden) return; e.preventDefault(); });
payDlg.addEventListener('click', e => { if (e.target === payDlg && !$('[data-pay="form"]', payDlg).hidden) payDlg.close(); });

/* ---------- Publier une annonce ---------- */
const pubDlg = $('#publish');
const pubForm = $('#pubForm');
const digits = v => String(v || '').replace(/\D/g, '');
const account = () => store.get('mc_account', null);
const formTel = () => (account() || {}).tel || digits(pubForm.tel.value);
const isOwner = () => pubForm.role.value === 'proprietaire';
const hasHome = () => pubForm.role.value !== 'locataire';   // propriétaire ou occupant : un logement à montrer
const groupOf = role => role === 'proprietaire' ? 'own' : 'sk';
const canPublish = (tel, group) => { const w = wallet(tel); return group === 'own' ? w.ownUntil > Date.now() || w.own > 0 : w.sk > 0; };
// Délai de 7 jours pour confirmer son identité après la première publication (fixé par le serveur)
const idDeadline = () => { const a = account(); return a && ['none', 'rejected'].includes(a.idStatus) && a.verifyBy ? a.verifyBy : 0; };
const jourMois = t => new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', timeZone: 'UTC' }).replace(/^1 /, '1er ');
let pubPhotos = [];   // { blob, url, room } : photos réduites, prêtes à être publiées, et ce qu'elles montrent
let pubBusy = 0;      // photos en cours de préparation
let pubDirty = false;

/* Annonces publiées par les utilisateurs : chargées depuis la base, photos sur Supabase Storage.
   Les annonces d'exemple restent dans le code (affichage immédiat) ; la base décide si elles sont en ligne. */
const fromRow = r => {
  const at = Date.parse(r.created_at);
  return { ...r.data, trust: r.trust || {}, photo_check: r.photo_check || null, id: r.id, kind: r.kind, role: r.role || r.data.role, title: r.kind === 'recherche' ? seekTitle({ ...r.data, ville: r.ville, commune: r.commune }) : r.title, ville: r.ville, commune: r.commune || '', quartier: r.quartier || '',
    user: !r.demo, at, until: r.until ? Date.parse(r.until) : 0, age: Math.max(0, Math.floor((Date.now() - at) / 36e5)), photos: r.data.photos || [], near: r.data.near || [], tags: r.data.tags || [] };
};
/* Score de confiance (0-100) et historique public de l'annonceur, calculés par le serveur */
let SCORES = {};
async function loadScores() { try { SCORES = (await rpc('trust_scores')) || {}; } catch { SCORES = {}; } }
const scoreOf = l => (SCORES[l.id] || {}).score ?? null;
// Badge orange : compte dont la pièce d'identité a été vérifiée par l'équipe (compte certifié)
const certified = l => !!(l && l.user && l.trust && l.trust.identity === true);
const CBADGE_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 1.8l2.6 1.9 3.2-.1 1 3 2.6 1.9-1 3.1 1 3-2.6 1.9-1 3.1-3.2-.1L12 22.2l-2.6-1.9-3.2.1-1-3.1-2.6-1.9 1-3-1-3.1 2.6-1.9 1-3 3.2.1z"/><path d="M8.2 12.3l2.5 2.5 5.1-5.3" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const cBadge = (txt = '') => `<span class="cbadge${txt ? ' cbadge--txt' : ''}" title="Compte vérifié et certifié par Cohabitt">${CBADGE_SVG}${txt ? `<span>${txt}</span>` : '<span class="sr-only">Compte certifié</span>'}</span>`;
// « Propriétaire vérifié » / « Agence vérifiée » / « Occupant vérifié » : identité + titre, mandat ou droit d'accueillir validés
function vBadge(l) {
  const t = l.trust || {};
  if (!l.user || !t.identity || t.right !== 'verified') return '';
  if (l.kind === 'coloc') return 'Occupant vérifié';
  const d = (SCORES[l.id] || {}).declared || l.ownerStatus;
  return d === 'mandataire' ? 'Agence vérifiée' : 'Propriétaire vérifié';
}
async function loadListings() {
  let rows;
  try { rows = await sbFetch('/rest/v1/listings?select=id,kind,role,title,ville,commune,quartier,data,demo,created_at,until,trust,photo_check&order=created_at.desc&limit=500'); }
  catch { if (!loaded) { loaded = loadFailed = true; render(); } return; }
  const live = new Set(rows.map(r => r.id));
  for (let i = LISTINGS.length - 1; i >= 0; i--) if (!LISTINGS[i].user && !live.has(LISTINGS[i].id)) LISTINGS.splice(i, 1);   // masquées par la modération
  rows.filter(r => !r.demo && !LISTINGS.some(l => l.id === r.id)).reverse().forEach(r => LISTINGS.unshift(fromRow(r)));
  // Annonces de ce compte qui ne sont plus en ligne (supprimées faute d'identité, retirées par l'équipe)
  if (rows.length < 500) store.set('mc_my', store.get('mc_my', []).map(m => ({ ...m, off: !live.has(m.id) })));
  await Promise.all([syncAccount(), loadResa(), loadScores()]);
  loaded = true; loadFailed = false;
  render();
  $('#menuNew').textContent = LISTINGS.filter(x => x.age < 48).length;
  const h = location.hash.slice(1);
  if (h && LISTINGS.some(l => l.id === h) && !sheet.open) openSheet(h);
}
loadListings();
$('#menuNew').textContent = LISTINGS.filter(x => x.age < 48).length;

function creditNote() {
  const tel = formTel(), w = wallet(tel), own = isOwner();
  if (!tel && !giftLeft(tel)) return '';
  if (own && w.ownUntil > Date.now()) return `Pack professionnel actif jusqu’au ${dateFr(w.ownUntil)} : publication incluse.`;
  if (giftLeft(tel)) return 'Cadeau de Noël : toutes vos annonces sont gratuites jusqu’au 20 janvier. Aucun paiement.';
  const n = own ? w.own : w.sk;
  return n ? `Il vous reste ${plural2(n, 'annonce')} dans votre pack. Une seule sera décomptée, au moment de la publication.` : '';
}
function syncPubCta() {
  const note = creditNote();
  $('#subNote').hidden = !note;
  $('#subNote').textContent = note;
  const ok = canPublish(formTel(), groupOf(pubForm.role.value));
  $('#pubNext').innerHTML = !lastStep() ? 'Continuer <i data-lucide="arrow-right"></i>' : giftLeft(formTel()) ? 'Publier gratuitement <i data-lucide="gift"></i>' : ok ? 'Publier maintenant <i data-lucide="check"></i>' : 'Continuer vers le paiement <i data-lucide="arrow-right"></i>';
  icons();
}
/* Publication en étapes courtes : [titre, sections affichées] */
const PUB_STEPS = {
  proprietaire: [['Le logement', 'role logement'], ['Adresse et loyer', 'lieu loyer'], ['Photos et contact', 'photos contact']],
  occupant: [['Le logement', 'role logement'], ['Adresse et occupants', 'lieu accueil'], ['Loyer et règles', 'regles'], ['Photos et contact', 'photos contact']],
  locataire: [['Votre recherche', 'role recherche lieu'], ['Budget et profil', 'budget profil'], ['Présentation et contact', 'photos contact']],
};
let pubStep = 0;
const pubSteps = () => PUB_STEPS[pubForm.role.value];
const lastStep = () => pubStep === pubSteps().length - 1;
const stepOf = el => pubSteps().findIndex(([, secs]) => secs.split(' ').includes((el.closest('.pub__sec') || { dataset: {} }).dataset.sec));
function goStep(n, move) {
  const steps = pubSteps(), body = $('.modal__body', pubForm);
  const back = n < pubStep;
  pubStep = Math.max(0, Math.min(n, steps.length - 1));
  const secs = steps[pubStep][1].split(' ');
  $$('.pub__sec', pubForm).forEach(x => { x.hidden = !secs.includes(x.dataset.sec); x.classList.toggle('is-first', x.dataset.sec === secs[0]); });
  $('#pubStepTxt').innerHTML = `Étape ${pubStep + 1} sur ${steps.length} · <strong>${steps[pubStep][0]}</strong>`;
  $('#pubBar').innerHTML = steps.map((_, i) => `<i class="${i <= pubStep ? 'is-on' : ''}"></i>`).join('');
  $('#pubBack').hidden = pubStep === 0;
  $('#pubConsent').hidden = !lastStep();
  $('#pubErr').textContent = '';
  syncPubCta();
  if (!move) return;
  $('#pubDraft').hidden = true;
  body.scrollTop = 0;
  body.classList.remove('is-next', 'is-back'); void body.offsetWidth; body.classList.add(back ? 'is-back' : 'is-next');
  $('#pubStepTxt').focus({ preventScroll: true });   // le lecteur d'écran annonce la nouvelle étape
  pubDirty = true; saveDraft();
}
function setRole() {
  const own = hasHome();
  $$('[data-own]', pubForm).forEach(x => x.hidden = !own);
  $$('[data-sk]', pubForm).forEach(x => x.hidden = own);
  pubForm.desc.placeholder = own ? 'L’état du logement, l’ambiance du quartier, les règles…' : 'Qui êtes-vous, votre rythme de vie, ce que vous attendez de vos colocataires…';
  $$('.is-invalid', pubForm).forEach(x => x.classList.remove('is-invalid'));
  renderUploads();
  goStep(0);
}

/* Brouillon : gardé sur l'appareil (champs dans localStorage, photos dans IndexedDB), effacé après publication ou déconnexion */
const DRAFT_DAYS = 14;
let draftTimer = 0, draftPhotos = false;
const draftDb = fn => new Promise((ok, no) => {
  const r = indexedDB.open('cohabitt', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('draft');
  r.onerror = () => no(r.error);
  r.onsuccess = () => {
    const db = r.result, t = db.transaction('draft', 'readwrite'), q = fn(t.objectStore('draft'));
    t.oncomplete = () => { db.close(); ok(q.result); };
    t.onerror = t.onabort = () => { db.close(); no(t.error); };
  };
});
function saveDraft() {
  clearTimeout(draftTimer);
  if (!pubDirty) return true;
  const v = {}, at = Date.now();
  [...pubForm.elements].forEach(el => {
    if (!el.name || el.type === 'file') return;
    if (el.type === 'radio') { if (el.checked) v[el.name] = el.value; }
    else if (el.type === 'checkbox') { v[el.name] = v[el.name] || []; if (el.checked) v[el.name].push(el.value); }
    else v[el.name] = el.value;
  });
  store.set('mc_draft', { at, step: pubStep, v });
  if (draftPhotos) { draftPhotos = false; draftDb(s => s.put(pubPhotos.map(({ url, ...p }) => p), 'photos')).catch(() => {}); }
  return (store.get('mc_draft', null) || {}).at === at;
}
const draftSoon = photos => { if (photos) draftPhotos = true; clearTimeout(draftTimer); draftTimer = setTimeout(saveDraft, 400); };
function clearDraft() {
  clearTimeout(draftTimer); draftPhotos = false; pubDirty = false;
  try { localStorage.removeItem('mc_draft'); } catch {}
  draftDb(s => s.delete('photos')).catch(() => {});
}
function readDraft() {
  const d = store.get('mc_draft', null);
  if (!d || !d.v || !PUB_STEPS[d.v.role]) return null;
  if (Date.now() - d.at > DRAFT_DAYS * 864e5) { clearDraft(); return null; }
  return d;
}
function fillDraft(d) {
  [...pubForm.elements].forEach(el => {
    if (!el.name || el.type === 'file' || !(el.name in d.v)) return;
    if (el.type === 'radio') el.checked = el.value === d.v[el.name];
    else if (el.type === 'checkbox') el.checked = d.v[el.name].includes(el.value);
    else el.value = d.v[el.name];
  });
  draftDb(s => s.get('photos')).then(list => {
    if (!pubDlg.open || !list || !list.length) return;
    pubPhotos = [...list.map(p => ({ ...p, url: URL.createObjectURL(p.thumb || p.blob) })), ...pubPhotos].slice(0, MAX_PHOTOS);
    renderUploads();
  }).catch(() => {});
}
addEventListener('pagehide', () => { if (pubDlg.open) saveDraft(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && pubDlg.open) saveDraft(); });
function togglePieces() { $('#piecesField').hidden = ['Studio', 'Chambre'].includes(pubForm.type.value); }
function toggleWantPieces() { pubForm.wantPieces.closest('.field').hidden = !pubForm.wantType.value; }
function openPublish() {
  if (document.body.classList.contains('menu-open')) setMenu(false);
  pubForm.reset();
  pubPhotos.forEach(p => URL.revokeObjectURL(p.url));
  pubPhotos = [];
  pubDirty = false;
  $('#pubErr').textContent = '';
  $('#pubLeave').hidden = true; $('#pubNext').hidden = false;
  $$('.is-invalid', pubForm).forEach(x => x.classList.remove('is-invalid'));
  const saved = store.get('mc_tel', '');
  if (saved) pubForm.tel.value = saved;
  const acc = account();
  if (acc && acc.role === 'locataire') pubForm.role.value = 'locataire';
  const draft = readDraft();
  if (draft) fillDraft(draft);
  $('#pubDraft').hidden = !draft;
  $('#pubReset').textContent = 'Tout effacer'; delete $('#pubReset').dataset.sure;
  if (acc) { pubForm.prenom.value = acc.prenom; pubForm.tel.value = acc.tel.replace(/(\d{2})(?=\d)/g, '$1 '); }
  $('#meFields').hidden = !!acc;
  $('#accountBox').innerHTML = acc
    ? `<p class="account-box__text">Publiée avec le compte de <strong>${esc(acc.prenom)}</strong> · +225 ${acc.tel.replace(/(\d{2})(?=\d)/g, '$1 ')}</p>`
    : `<p class="account-box__text">Pas de compte ? Il est créé gratuitement avec ces deux informations.</p>`;
  $('#occField').hidden = !pubForm.coloc.checked;
  syncDesc();
  setRole(); togglePieces(); toggleWantPieces(); toggleCommune(); updateCalc(); updateCalcSk();
  if (draft) { goStep(draft.step || 0); pubDirty = true; }
  pubDlg.showModal();
  $('.modal__body', pubForm).scrollTop = 0;
}
// Fermeture : la saisie reste en brouillon. Si le navigateur ne peut rien garder, on demande confirmation.
function askLeave() {
  if (!pubDirty) return pubDlg.close();
  if (saveDraft()) { pubDlg.close(); return toast('Brouillon gardé sur cet appareil : touchez « Publier » pour le reprendre.', 'circle-check'); }
  $('#pubLeave').hidden = false; $('#pubNext').hidden = true; $('#pubBack').hidden = true;
  $('#pubStay').focus();
}
$('#pubClose').addEventListener('click', askLeave);
pubDlg.addEventListener('cancel', e => { e.preventDefault(); askLeave(); });
pubDlg.addEventListener('click', e => { if (e.target === pubDlg) askLeave(); });
$('#pubStay').addEventListener('click', () => { $('#pubLeave').hidden = true; $('#pubNext').hidden = false; $('#pubBack').hidden = pubStep === 0; });
$('#pubBack').addEventListener('click', () => { $$('.is-invalid', pubForm).forEach(x => x.classList.remove('is-invalid')); goStep(pubStep - 1, true); });
// Effacer le brouillon : deux touches, pour ne pas tout perdre par erreur
$('#pubReset').addEventListener('click', e => {
  if (!e.target.dataset.sure) { e.target.dataset.sure = '1'; e.target.textContent = 'Confirmer : tout effacer'; return; }
  delete e.target.dataset.sure;
  clearDraft(); pubDlg.close(); openPublish();
});
$('#pubQuit').addEventListener('click', () => { pubDirty = false; pubDlg.close(); });

$$('[data-publish]').forEach(b => b.addEventListener('click', e => { e.preventDefault(); openPublish(); }));
$$('[data-close]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));
$$('input[name=role]', pubForm).forEach(r => r.addEventListener('change', setRole));
$$('input[name=type]', pubForm).forEach(r => r.addEventListener('change', togglePieces));
pubForm.wantType.addEventListener('change', toggleWantPieces);
pubForm.coloc.addEventListener('change', () => { $('#occField').hidden = !pubForm.coloc.checked; updateCalc(); });
[pubForm.caution, pubForm.avance, pubForm.occupants].forEach(x => x.addEventListener('change', updateCalc));
pubForm.besoin.addEventListener('change', updateCalcSk);
pubForm.desc.addEventListener('input', () => { syncDesc(); });
function syncDesc() { const n = pubForm.desc.value.trim().length; $('#descCount').textContent = n && n < MIN_DESC ? `encore ${plural2(MIN_DESC - n, 'caractère')}` : `${pubForm.desc.value.length} / 400`; }
// Une erreur corrigée disparaît tout de suite
['input', 'change'].forEach(ev => pubForm.addEventListener(ev, e => {
  pubDirty = true; draftSoon();
  const el = e.target;
  (el.closest('.phone') || el.closest('.suffix') || el).classList.remove('is-invalid');
  if (!$('.is-invalid', pubForm)) $('#pubErr').textContent = '';
  if (el.name === 'tel') syncPubCta();
}));

const MAX_PHOTOS = 10;
const MIN_DESC = 20;
// Ce que montre chaque photo : choix obligatoire, ou texte libre avec « Autre »
const ROOMS = ['Salon', 'Chambre', 'Cuisine', 'Salle de bain', 'Toilettes', 'Salle à manger', 'Entrée / couloir', 'Balcon / terrasse', 'Cour / jardin', 'Façade', 'Parking'];
const roomOk = p => (p.room || '').trim().length >= 2;
function roomField(p, i) {
  if (p.free) return `<input class="up-room" data-room="${i}" type="text" maxlength="40" value="${esc(p.room || '')}" placeholder="Ex. buanderie" aria-label="Description de la photo ${i + 1}">`;
  return `<select class="up-room" data-room="${i}" aria-label="Ce que montre la photo ${i + 1}"><option value="">Quelle pièce ?</option>${ROOMS.map(r => `<option${p.room === r ? ' selected' : ''}>${r}</option>`).join('')}<option value="*">Autre…</option></select>`;
}
// Deux photos « Chambre » deviennent « Chambre 1 » et « Chambre 2 » dans l'annonce
function roomNames(list) {
  const names = list.map(p => (p.room || '').replace(/[<>"]/g, '').trim().replace(/\s+/g, ' '));
  return names.map((n, i) => names.filter(x => x === n).length > 1 ? `${n} ${names.slice(0, i + 1).filter(x => x === n).length}` : n);
}
const MAX_MB = 10;                      // taille maximale d'une photo importée
function renderUploads() {
  const focus = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.room : undefined;
  const missing = new Set($$('#uploads .up-room.is-invalid').map(x => +x.dataset.room));
  $$('#uploads figure').forEach(f => f.remove());
  const add = $('#uploads .upload');
  $$('#uploads .upload').forEach(u => { u.hidden = pubPhotos.length + pubBusy >= MAX_PHOTOS; });
  $('#photoCount').textContent = pubBusy ? `(préparation de ${plural2(pubBusy, 'photo')}…)`
    : pubPhotos.length ? `(${pubPhotos.length} / ${MAX_PHOTOS})`
    : hasHome() ? `(une par pièce, ${MAX_PHOTOS} max.)` : '';
  pubPhotos.forEach((p, i) => add.insertAdjacentHTML('beforebegin',
    `<figure class="up-photo${hasHome() ? ' has-room' : ''}"><span class="up-photo__pic"><img src="${p.url}" alt="Photo ${i + 1}" decoding="async"><button type="button" data-rm="${i}" aria-label="Retirer la photo ${i + 1}"><i data-lucide="x"></i></button>${proofOk(p.proof) ? `<span class="up-proof" title="Date et position enregistrées"><i data-lucide="map-pin"></i>${new Date(p.proof.at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}</span>` : '<span class="up-proof up-proof--no" title="Sans date ni position : la photo ne sera pas vérifiée">Non vérifiée</span>'}</span>${hasHome() ? roomField(p, i) : ''}</figure>`));
  $$('#uploads .up-room').forEach(x => x.classList.toggle('is-invalid', missing.has(+x.dataset.room) && !roomOk(pubPhotos[+x.dataset.room])));
  if (focus !== undefined) $(`#uploads [data-room="${focus}"]`)?.focus();
  const nv = pubPhotos.filter(x => proofOk(x.proof)).length;
  $('#photoProofNote').innerHTML = !pubPhotos.length ? '' : nv === pubPhotos.length
    ? '<i data-lucide="badge-check"></i> Toutes vos photos sont datées et localisées : l’annonce affichera « Photos vérifiées ».'
    : `<i data-lucide="info"></i> ${nv} photo${nv > 1 ? 's' : ''} sur ${pubPhotos.length} datée${nv > 1 ? 's' : ''} et localisée${nv > 1 ? 's' : ''}. Prenez les autres avec « Prendre », sur place, pour obtenir « Photos vérifiées ».`;
  for (let k = 0; k < pubBusy; k++) add.insertAdjacentHTML('beforebegin', '<figure class="is-loading" aria-hidden="true"><span class="spin"></span></figure>');
  if (pubPhotos.length) $$('#uploads .upload').forEach(u => u.classList.remove('is-invalid'));
  icons();
}
// Réduit une photo à 1 280 px (JPEG) + une vignette 240 px pour l'aperçu.
// Mobile : une photo de téléphone (12 à 48 Mpx) décodée en taille réelle pèse 50 à 200 Mo en mémoire ;
// plusieurs à la fois faisaient planter l'onglet (écran blanc). On décode donc directement en taille
// réduite quand le navigateur le permet, une seule photo à la fois, et on libère tout aussitôt.
const MAX_SIDE = 1280, THUMB_SIDE = 240;
const canvasBlob = (src, w, h, side, q) => new Promise(resolve => {
  const k = Math.min(1, side / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, c.width, c.height);
  c.toBlob(b => { c.width = c.height = 0; resolve(b); }, 'image/jpeg', q);
});
// Empreinte visuelle (dHash 64 bits) : deux photos de la même pièce donnent des empreintes très proches,
// même recadrées légèrement ou recompressées. Sert à repérer les photos reprises d'une autre annonce.
const dHash = src => {
  try {
    const c = document.createElement('canvas'); c.width = 9; c.height = 8;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(src, 0, 0, 9, 8);
    const d = ctx.getImageData(0, 0, 9, 8).data;
    const g = i => d[i * 4] * .299 + d[i * 4 + 1] * .587 + d[i * 4 + 2] * .114;
    let hex = '';
    for (let y = 0; y < 8; y++) {
      let byte = 0;
      for (let x = 0; x < 8; x++) byte = (byte << 1) | (g(y * 9 + x) > g(y * 9 + x + 1) ? 1 : 0);
      hex += byte.toString(16).padStart(2, '0');
    }
    return hex;
  } catch { return null; }
};
const encode = async (src, w, h) => {
  const blob = await canvasBlob(src, w, h, MAX_SIDE, .8);
  const thumb = blob ? await canvasBlob(src, w, h, THUMB_SIDE, .7) : null;
  return blob ? { blob, thumb: thumb || blob, hash: dHash(src) } : null;
};

/* ---------- Photos vérifiées : date de prise de vue et position GPS ---------- */
// Lecture des données d'origine (EXIF) d'une photo JPEG avant sa réduction, qui les efface.
async function readExif(file) {
  try {
    const buf = await file.slice(0, 256 * 1024).arrayBuffer();
    const v = new DataView(buf);
    if (v.getUint16(0) !== 0xFFD8) return null;
    let o = 2;
    while (o + 4 < v.byteLength) {
      const marker = v.getUint16(o), size = v.getUint16(o + 2);
      if (marker === 0xFFE1 && v.getUint32(o + 4) === 0x45786966) return parseTiff(v, o + 10);
      if ((marker & 0xFF00) !== 0xFF00) break;
      o += 2 + size;
    }
  } catch {}
  return null;
}
function parseTiff(v, t) {
  const le = v.getUint16(t) === 0x4949;
  const u16 = o => v.getUint16(t + o, le), u32 = o => v.getUint32(t + o, le);
  const ifd = off => { const n = u16(off), tags = {}; for (let k = 0; k < n; k++) { const e = off + 2 + k * 12; tags[u16(e)] = e; } return tags; };
  const str = e => { const n = u32(e + 4), at = n > 4 ? u32(e + 8) : e + 8; let r = ''; for (let k = 0; k < n - 1; k++) r += String.fromCharCode(v.getUint8(t + at + k)); return r; };
  const rat3 = e => { const at = u32(e + 8); return [0, 1, 2].map(k => u32(at + k * 8) / (u32(at + k * 8 + 4) || 1)); };
  const out = {};
  const ifd0 = ifd(u32(4));
  if (ifd0[0x8769]) { const ex = ifd(u32(ifd0[0x8769] + 8)); const e = ex[0x9003] || ex[0x9004]; if (e) out.date = str(e); }
  if (!out.date && ifd0[0x0132]) out.date = str(ifd0[0x0132]);
  if (ifd0[0x8825]) {
    const g = ifd(u32(ifd0[0x8825] + 8));
    if (g[2] && g[4]) {
      const dms = a => a[0] + a[1] / 60 + a[2] / 3600;
      let lat = dms(rat3(g[2])), lng = dms(rat3(g[4]));
      if (g[1] && String.fromCharCode(v.getUint8(t + g[1] + 8)) === 'S') lat = -lat;
      if (g[3] && String.fromCharCode(v.getUint8(t + g[3] + 8)) === 'W') lng = -lng;
      if (isFinite(lat) && isFinite(lng) && (lat || lng)) Object.assign(out, { lat, lng });
    }
  }
  // « 2026:12:15 14:03:22 » (heure locale de l'appareil ; Abidjan = UTC)
  const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(out.date || '');
  out.at = m ? Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : null;
  return out;
}
// Position du téléphone au moment de la prise de vue (photos prises depuis Cohabitt)
let lastPos = null;
const getPos = () => new Promise(resolve => {
  if (lastPos && Date.now() - lastPos.t < 120000) return resolve(lastPos);
  if (!navigator.geolocation) return resolve(null);
  navigator.geolocation.getCurrentPosition(
    p => { lastPos = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy, t: Date.now() }; resolve(lastPos); },
    () => resolve(null), { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
});
const kmBetween = (a, b) => {
  const R = 6371, rad = x => x * Math.PI / 180;
  const h = Math.sin(rad(b[0] - a[0]) / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(rad(b[1] - a[1]) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};
// Preuve d'une photo : appareil photo (date + GPS du téléphone) ou EXIF d'origine
async function photoProof(file, fromCamera) {
  const ex = await readExif(file);
  const fresh = Date.now() - (file.lastModified || 0) < 10 * 60000;
  if (fromCamera && fresh) {
    const pos = (ex && ex.lat != null) ? { lat: ex.lat, lng: ex.lng, accuracy: null } : await getPos();
    return { source: 'camera', at: (ex && ex.at) || file.lastModified || Date.now(), ...(pos ? { lat: pos.lat, lng: pos.lng, accuracy: pos.accuracy } : {}) };
  }
  if (ex && ex.at) return { source: 'exif', at: ex.at, ...(ex.lat != null ? { lat: ex.lat, lng: ex.lng } : {}) };
  return null;
}
const proofOk = pr => !!(pr && pr.at && pr.lat != null && Date.now() - pr.at < 60 * 864e5);
const shrinkBitmap = async file => {
  if (!('createImageBitmap' in window)) return null;
  let bmp = null;
  try {
    // Décodage directement à 1 280 px de large : quelques Mo au lieu de 50 à 200 Mo.
    bmp = await createImageBitmap(file, { resizeWidth: MAX_SIDE, resizeQuality: 'medium' });
  } catch { return null; }
  try {
    // Navigateur qui ignore l'option de taille : on refuse les images démesurées en mémoire.
    if (bmp.width * bmp.height > 16e6) return null;
    return await encode(bmp, bmp.width, bmp.height);
  } catch { return null; }
  finally { if (bmp && bmp.close) bmp.close(); }
};
const shrinkImg = file => new Promise(resolve => {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.decoding = 'async';
  const done = r => { URL.revokeObjectURL(url); img.removeAttribute('src'); resolve(r); };
  img.onload = () => { encode(img, img.naturalWidth, img.naturalHeight).then(done, () => done(null)); };
  img.onerror = () => done(null);
  img.src = url;
});
const shrink = async file => (await shrinkBitmap(file)) || shrinkImg(file);
const pause = ms => new Promise(r => setTimeout(r, ms));
const isImage = f => (f.type || '').startsWith('image/') || /\.(jpe?g|png|webp|gif|heic|heif)$/i.test(f.name || '');
const onPhotos = fromCamera => async e => {
  const all = [...e.target.files];
  e.target.value = '';
  const errors = [];
  const room = MAX_PHOTOS - pubPhotos.length - pubBusy;
  let files = all.filter(f => {
    if (!isImage(f)) { errors.push(`${f.name} n’est pas une image`); return false; }
    if (f.size > MAX_MB * 1048576) { errors.push(`${f.name} dépasse ${MAX_MB} Mo`); return false; }
    return true;
  });
  if (files.length > room) { errors.push(`${files.length - room} photo${files.length - room > 1 ? 's' : ''} en trop (maximum ${MAX_PHOTOS})`); files = files.slice(0, room); }
  if (errors.length) toast(errors.join(' · '), 'image-off');
  pubDirty = true;
  pubBusy += files.length;
  renderUploads();
  const bad = [];
  // Une photo à la fois, avec une courte pause pour laisser le navigateur libérer la mémoire.
  for (const f of files) {
    let r = null, proof = null;
    try { proof = await photoProof(f, fromCamera); } catch { proof = null; }
    try { r = await shrink(f); } catch { r = null; }
    pubBusy -= 1;
    if (r) pubPhotos.push({ blob: r.blob, url: URL.createObjectURL(r.thumb), thumb: r.thumb, hash: r.hash, proof });
    if (r) draftSoon(true);
    else bad.push(`${f.name} : format non reconnu ou photo trop lourde pour ce téléphone, essayez une capture JPG`);
    renderUploads();
    await pause(40);
  }
  if (bad.length) toast(bad.join(' · '), 'image-off');
  if (fromCamera && pubPhotos.length && !pubPhotos[pubPhotos.length - 1].proof?.lat) toast('Position non disponible : autorisez la localisation pour que la photo soit vérifiée.', 'map-pin');
};
$('#pubPhotos').addEventListener('change', onPhotos(false));
$('#pubCamera').addEventListener('change', onPhotos(true));
// Demande la localisation dès le clic sur « Prendre », pour qu'elle soit prête à la prise de vue
$('#pubCamera').addEventListener('click', () => { getPos(); });
$('#uploads').addEventListener('click', e => {
  const b = e.target.closest('[data-rm]');
  if (!b) return;
  const [p] = pubPhotos.splice(+b.dataset.rm, 1);
  if (p) URL.revokeObjectURL(p.url);
  pubDirty = true; draftSoon(true);
  $$('#uploads .up-room').forEach(x => x.classList.remove('is-invalid'));
  renderUploads();
});
const onRoom = e => {
  const el = e.target.closest('[data-room]');
  const p = el && pubPhotos[+el.dataset.room];
  if (!p) return;
  draftSoon(true);
  if (el.tagName === 'SELECT' && el.value === '*') { p.free = true; p.room = ''; renderUploads(); $(`#uploads [data-room="${el.dataset.room}"]`)?.focus(); return; }
  p.room = el.value;
  // Champ libre laissé vide : retour à la liste
  if (e.type === 'change' && p.free && !el.value.trim()) { p.free = false; p.room = ''; renderUploads(); }
};
$('#uploads').addEventListener('change', onRoom);
$('#uploads').addEventListener('input', onRoom);
const money = (el, after) => el.addEventListener('input', e => { const d = e.target.value.replace(/\D/g, '').slice(0, 8); e.target.value = d ? fmt(+d) : ''; after(); });
money(pubForm.loyer, updateCalc);
money(pubForm.budget, updateCalcSk);
pubForm.age.addEventListener('input', e => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 2); });
function updateCalc() {
  const total = +pubForm.loyer.value.replace(/\D/g, '');
  const c = +pubForm.caution.value, a = +pubForm.avance.value;
  const occ = +pubForm.occupants.value;
  $('#calc').innerHTML = total
    ? `À l’entrée : <strong>${fmt(total * (c + a))} FCFA</strong> (${c} mois de caution + ${a} d’avance).${pubForm.coloc.checked ? ` En colocation à ${occ} : <strong>≈ ${fmt(total / occ)} FCFA par personne</strong> et par mois.` : ''}`
    : 'Renseignez le loyer pour voir le montant à l’entrée.';
}
function updateCalcSk() {
  const b = +pubForm.budget.value.replace(/\D/g, '');
  const n = +pubForm.besoin.value + 1;
  $('#calcSk').innerHTML = b
    ? `À ${n}, vous visez un loyer total d’environ <strong>${fmt(b * n)} FCFA</strong> par mois.`
    : 'Indiquez votre budget pour estimer le loyer total visé.';
}
function toggleCommune() {
  const abj = pubForm.ville.value === 'Abidjan';
  $('#communeField').hidden = !abj;
  if (!abj) pubForm.commune.value = '';
}
pubForm.ville.addEventListener('change', toggleCommune);
pubForm.tel.addEventListener('input', e => { const d = e.target.value.replace(/\D/g, '').slice(0, 10); e.target.value = d.replace(/(\d{2})(?=\d)/g, '$1 '); });
$('#payTel').addEventListener('input', e => { const d = e.target.value.replace(/\D/g, '').slice(0, 10); e.target.value = d.replace(/(\d{2})(?=\d)/g, '$1 '); e.target.closest('.phone').classList.remove('is-error'); $('#payErr').textContent = ''; });

// Contrôle l'étape affichée ; à la dernière, tout le formulaire
function validate() {
  const f = pubForm, all = lastStep();
  if (pubBusy && all) { $('#pubErr').textContent = 'Patientez quelques secondes : les photos se préparent.'; return false; }
  const own = hasHome();
  const errs = [];
  $$('.is-invalid', f).forEach(x => x.classList.remove('is-invalid'));
  const mark = (el, bad, what) => { if (!bad || (!all && stepOf(el) !== pubStep)) return; (el.closest('.phone') || el.closest('.suffix') || el).classList.add('is-invalid'); errs.push([el, what]); };
  if (own) {
    mark(f.title, f.title.value.trim().length < 4, 'le titre');
    if (isOwner()) mark(f.loyer, +f.loyer.value.replace(/\D/g, '') < 10000, 'le loyer (10 000 F minimum)');
    else mark(f.part, +f.part.value.replace(/\D/g, '') < 5000, 'la part de loyer (5 000 F minimum)');
  } else {
    mark(f.budget, +f.budget.value.replace(/\D/g, '') < 5000, 'le budget');
    mark(f.age, !(+f.age.value >= 16 && +f.age.value <= 99), 'votre âge');
  }
  mark(f.ville, !f.ville.value, 'la ville');
  mark(f.commune, f.ville.value === 'Abidjan' && !f.commune.value, 'la commune');
  const noRoom = own && all ? $$('#uploads .up-room').filter(x => !roomOk(pubPhotos[+x.dataset.room])) : [];
  noRoom.forEach((x, i) => { x.classList.add('is-invalid'); if (!i) errs.push([x, noRoom.length > 1 ? `ce que montrent ${noRoom.length} photos` : 'ce que montre la photo']); });
  mark(f.desc, f.desc.value.trim().length < MIN_DESC, own ? `la description (${MIN_DESC} caractères minimum)` : `votre présentation (${MIN_DESC} caractères minimum)`);
  if (!account()) {
    mark(f.prenom, f.prenom.value.trim().length < 2, 'votre prénom');
    mark(f.tel, f.tel.value.replace(/\D/g, '').length !== 10, 'votre numéro WhatsApp (10 chiffres)');
  }
  const noPhoto = own && all && pubPhotos.length === 0;
  $$('#uploads .upload').forEach(u => u.classList.toggle('is-invalid', noPhoto));
  const what = errs.map(e => e[1]);
  if (noPhoto) what.push('au moins une photo du logement');
  if (errs[0] && stepOf(errs[0][0]) !== pubStep) goStep(stepOf(errs[0][0]), true);   // champ d'une étape précédente
  $('#pubErr').textContent = what.length ? `À compléter : ${what.join(', ')}.` : '';
  if (errs[0]) { errs[0][0].focus(); errs[0][0].scrollIntoView({ block: 'center', behavior: reduceMotion ? 'auto' : 'smooth' }); }
  else if (noPhoto) $('#uploads').scrollIntoView({ block: 'center', behavior: reduceMotion ? 'auto' : 'smooth' });
  return !what.length;
}

async function publishNow(fresh = false) {
  const f = pubForm;
  const own = hasHome();
  const acc = account();
  const prenom = acc ? acc.prenom : f.prenom.value.trim();
  const tel = acc ? acc.tel : digits(f.tel.value);
  const at = Date.now();
  const l = {
    id: `u-${at}`, user: true, role: f.role.value, at, until: at + LISTING_DAYS * 864e5,
    ville: f.ville.value, commune: f.commune.value, quartier: f.quartier.value.trim(), age: 0,
    desc: f.desc.value.trim(),
    near: [], tel, contact: `${prenom} · ${{ proprietaire: f.ownerStatus.value === 'mandataire' ? 'agence / mandataire' : 'propriétaire', occupant: 'occupant du logement', locataire: 'cherche des colocataires' }[f.role.value]}`,
    photos: [],
  };
  if (f.role.value === 'occupant') {
    // Parcours A : chambre dans un logement déjà occupé, avec règles de cohabitation
    const type = f.type.value, now = +f.occNow.value, places = +f.occPlaces.value, part = +f.part.value.replace(/\D/g, '');
    Object.assign(l, {
      kind: 'coloc', title: f.title.value.trim(), type, pieces: ['Studio', 'Chambre'].includes(type) ? 1 : +f.pieces.value,
      part, loyer: part * (now + places), chambres: now + places, places, occupants: now + places,
      charges: +f.occCharges.value.replace(/\D/g, '') || 0, caution: +f.occCaution.value, avance: 0, dispo: +f.occDispo.value,
      tags: $$('input[name=tags]:checked', f).map(c => c.value), occupation: f.occupation.value,
      rules: { shared: $$('input[name=shared]:checked', f).map(c => c.value), rules: $$('input[name=rules]:checked', f).map(c => c.value), preavis: +f.preavis.value },
    });
  } else if (own) {
    const type = f.type.value;
    const coloc = f.coloc.checked;
    const occ = coloc ? +f.occupants.value : 1;
    Object.assign(l, { ownerStatus: f.ownerStatus.value,
      kind: 'location', title: f.title.value.trim(), type, pieces: ['Studio', 'Chambre'].includes(type) ? 1 : +f.pieces.value,
      loyer: +f.loyer.value.replace(/\D/g, ''), caution: +f.caution.value, avance: +f.avance.value,
      coloc, occupants: occ, chambres: occ, places: occ, dispo: +f.dispo.value,
      tags: $$('input[name=tags]:checked', f).map(c => c.value),
    });
  } else {
    const besoin = +f.besoin.value, budget = +f.budget.value.replace(/\D/g, '');
    Object.assign(l, {
      kind: 'recherche', prenom, years: +f.age.value, activite: f.activite.value,
      wantType: f.wantType.value, wantPieces: f.wantType.value ? +f.wantPieces.value : 0, budget, besoin,
      loyer: budget * (besoin + 1), chambres: besoin + 1, places: besoin, dispo: +f.dispoSk.value,
      habits: $$('input[name=habits]:checked', f).map(c => c.value), genre: f.genre.value, tags: [],
    });
    l.title = seekTitle(l);
  }
  const isNew = fresh;
  let offered = false;
  store.set('mc_tel', tel.replace(/(\d{2})(?=\d)/g, '$1 '));
  const submit = $('#pubForm [type=submit]');
  submit.disabled = true; submit.classList.add('is-loading');
  const token = newToken();
  // Photos déjà publiées par un autre annonceur : refus avant tout paiement ou décompte de crédit
  const hashes = pubPhotos.map(x => x.hash || '');
  if (hashes.some(Boolean) && sid()) {
    let dup = [];
    try { dup = (await rpc('photo_dupes', { p_session: sid(), p_hashes: hashes })) || []; } catch { dup = []; }
    if (dup.length) {
      submit.disabled = false; submit.classList.remove('is-loading');
      $('#pubErr').textContent = `${dup.length > 1 ? `Les photos ${dup.map(i => i + 1).join(', ')} sont déjà utilisées` : `La photo ${dup[0] + 1} est déjà utilisée`} dans l’annonce d’un autre annonceur. Retirez-${dup.length > 1 ? 'les' : 'la'} et prenez vos propres photos du logement.`;
      $('#uploads').scrollIntoView({ block: 'center', behavior: reduceMotion ? 'auto' : 'smooth' });
      return;
    }
  }
  try {
    // 1. photos vers le stockage (photo + miniature), 2. publication : le serveur vérifie et décompte le crédit
    const rooms = own ? roomNames(pubPhotos) : [];
    l.photos = await Promise.all(pubPhotos.map(async (p, i) => {
      const [full, thumb] = await Promise.all([uploadPhoto(`${l.id}/${i}.jpg`, p.blob), uploadPhoto(`${l.id}/t${i}.jpg`, p.thumb || p.blob)]);
      return { room: rooms[i] || `Photo ${i + 1}`, src: full, thumb };
    }));
    const { tel: _t, contact: _c, user: _u, age: _a, at: _at, until: _un, ...payload } = l;
    const res = await rpc('publish_listing', { p_session: sid(), p_listing: { ...payload, id: l.id, contact: l.contact }, p_token: token });
    l.until = res.until; offered = !!res.offered;
    setWallet(tel, res.wallet);
    // 3. preuves des photos (date, GPS, empreinte) : enregistrées à part, GPS exact jamais public
    if (pubPhotos.length && sid()) {
      const g = geoOf(l);
      const proofs = pubPhotos.map((x, i) => ({ idx: i, hash: x.hash, source: x.proof?.source || null,
        taken_at: x.proof?.at ? new Date(x.proof.at).toISOString() : null, lat: x.proof?.lat ?? null, lng: x.proof?.lng ?? null,
        accuracy: x.proof?.accuracy ?? null, km: g && x.proof?.lat != null ? Math.round(kmBetween(g, [x.proof.lat, x.proof.lng]) * 10) / 10 : null })).filter(x => x.hash);
      try {
        const pc = await rpc('photo_proofs_submit', { p_session: sid(), p_listing: l.id, p_proofs: proofs });
        l.photo_check = pc.check;
        if (pc.hidden) toast('Certaines photos figurent déjà dans une autre annonce : votre annonce est en attente de contrôle.', 'triangle-alert');
      } catch {}
    }
  } catch (e) {
    submit.disabled = false; submit.classList.remove('is-loading');
    $('#pubErr').textContent = `Annonce non publiée. ${sbError(e)}`;
    // Plus d'annonce offerte ni de crédit (offre terminée entre-temps) : le bouton repasse au paiement
    if (e.code === 'no_credit') { setWallet(tel, { ...wallet(tel), gift: 0, own: 0, sk: 0 }); syncPubCta(); }
    return;
  }
  submit.disabled = false; submit.classList.remove('is-loading');
  const mine = store.get('mc_my', []);
  mine.unshift({ id: l.id, token, tel, title: l.title, lieu: lieuCourt(l), kind: l.kind, role: l.role, at, until: l.until });
  store.set('mc_my', mine.slice(0, 50));
  pubPhotos = [];
  clearDraft();
  LISTINGS.unshift(l);
  unlocked.add(l.id);            // l'annonceur voit son propre contact
  pubDlg.close();
  resetFilters();
  sortBy = 'recent';
  $$('.sort button').forEach(x => x.setAttribute('aria-checked', String(x.dataset.sort === 'recent')));
  render();
  $('#menuNew').textContent = LISTINGS.filter(x => x.age < 48).length;
  $('#annonces').scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth' });
  toast(isNew ? `Annonce en ligne et compte créé. Bienvenue ${prenom} !` : offered ? 'Annonce offerte en ligne pour 30 jours.' : 'Annonce en ligne pour 30 jours.', isNew ? 'user-round-check' : 'circle-check');
  // Niveau de confiance : inviter à vérifier identité et justificatif (requis avant toute location conclue)
  await syncAccount();
  const by = idDeadline();
  if ((todoOf() || {}).photo) setTimeout(() => toast(`Il manque votre photo${todoOf()?.docs ? ' et votre pièce d’identité' : ''} : ajoutez-les dans Mon compte.`.replace('-les', todoOf()?.docs ? '-les' : '-la'), 'image-plus'), 3400);
  else if (by) setTimeout(() => toast(`Confirmez votre identité avant le ${jourMois(by)} (Mon compte → Vérifications), sinon vos annonces seront supprimées.`, 'shield-check'), 3400);
  else if (own) setTimeout(() => toast('Prochaine étape : ajoutez votre justificatif (Mon compte → Vérifications).', 'shield-check'), 3400);
}

let pubCodeBusy = false;
pubForm.addEventListener('submit', e => {
  e.preventDefault();
  if (!validate()) return;
  if (!lastStep()) return goStep(pubStep + 1, true);
  // Délai d'identité dépassé : inutile de payer, la publication serait refusée
  if (idDeadline() && idDeadline() < Date.now()) { $('#pubErr').textContent = SB_ERR.verify_first; return; }
  const tel = formTel();
  const group = groupOf(pubForm.role.value);
  const go = async () => {
    const fresh = !account();
    if (fresh) {                       // inscription gratuite au moment de la première publication
      try { await signIn(tel, pubForm.prenom.value.trim(), pubForm.role.value); }
      catch (e) { $('#pubErr').textContent = sbError(e); return; }
    }
    if (giftLeft(tel) || canPublish(tel, group)) return publishNow(fresh);
    pay({
      title: 'Choisissez votre pack',
      lead: 'En ligne dès le paiement. Les crédits restants sont gardés sur votre compte.',
      offers: OFFERS[group],
      tel,
      kind: 'publish',
      onSuccess: () => publishNow(fresh),
    });
  };
  if (isVerified(tel)) return go();
  if (pubCodeBusy) return;
  pubCodeBusy = true;
  requestCode(tel).then(data => {
    // Code par e-mail et numéro sans compte : on demande l'e-mail (inscription), puis la publication reprend
    if (data.error === 'email_needed') return openSignup({
      reason: 'Créez votre compte gratuit pour publier : votre annonce est gardée.',
      tel: tel.replace(/(\d{2})(?=\d)/g, '$1 '), nom: pubForm.prenom.value.trim(),
      then: () => { pubForm.tel.value = suForm.suTel.value; pubForm.requestSubmit(); },
    });
    verifyPhone(tel, go, () => { pubForm.tel.focus(); pubForm.tel.select(); }, {}, data);
  }).finally(() => { pubCodeBusy = false; });
});

/* ---------- Renouveler / supprimer une de mes annonces ---------- */
function renewListing(id) {
  const tel = account().tel;
  const m = store.get('mc_my', []).find(x => x.id === id);
  if (!m) return;
  const group = groupOf(m.role || (m.kind === 'recherche' ? 'locataire' : 'proprietaire'));
  const apply = async () => {
    let res;
    try { res = await rpc('renew_listing', { p_id: id, p_token: m.token }); }
    catch (e) { return toast(sbError(e), 'triangle-alert'); }
    setWallet(tel, res.wallet);
    const until = res.until;
    store.set('mc_my', store.get('mc_my', []).map(x => x.id === id ? { ...x, until } : x));
    const live = LISTINGS.find(x => x.id === id);
    if (live) live.until = until; else loadListings();
    render();
    if (accDlg.open) renderAccount();
    toast(`Annonce renouvelée jusqu’au ${dateFr(until)}`, 'refresh-cw');
  };
  if (canPublish(tel, group)) return apply();
  pay({ title: 'Renouveler l’annonce', lead: `« ${m.title} » repart pour 30 jours.`, offers: OFFERS[group], tel, kind: 'renew', renew: id, onSuccess: () => apply() });
}
async function deleteListing(id) {
  const m = store.get('mc_my', []).find(x => x.id === id);
  if (m && m.token) {
    try { await rpc('delete_listing', { p_id: id, p_token: m.token }); }
    catch (e) { if (e.code !== 'not_owner') return toast(sbError(e), 'triangle-alert'); }
  }
  store.set('mc_my', store.get('mc_my', []).filter(x => x.id !== id));
  const i = LISTINGS.findIndex(x => x.id === id);
  if (i > -1) LISTINGS.splice(i, 1);
  render();
  renderAccount();
  toast('Annonce supprimée');
}


/* ---------- Signaler une annonce (enregistré dans la base, traité dans le centre de contrôle) ---------- */
const repDlg = $('#report');
const repForm = $('#repForm');
function openReport(l) {
  if (!account() || !sid()) return openSignup({
    reason: 'Connectez-vous pour signaler une annonce : l’équipe pourra vous recontacter sur WhatsApp.',
    then: () => openReport(l),
  });
  repForm.reset();
  repForm.dataset.listing = l.id;
  $('#repListing').textContent = l.title;
  $('#repErr').textContent = '';
  icons();
  repDlg.showModal();
}
$('#reportBtn').addEventListener('click', () => { if (cur) openReport(cur); });
repDlg.addEventListener('click', e => { if (e.target === repDlg) repDlg.close(); });
repForm.addEventListener('submit', async e => {
  e.preventDefault();
  const btn = $('#repSubmit');
  btn.disabled = true;
  try {
    const res = await rpc('report_listing', { p_session: sid(), p_listing: repForm.dataset.listing, p_reason: repForm.repReason.value, p_text: repForm.repText.value.trim() || null });
    repDlg.close();
    toast(res.already ? 'Vous avez déjà signalé cette annonce : l’équipe s’en occupe.' : 'Signalement envoyé. Merci, l’équipe Cohabitt va vérifier.', 'flag');
  } catch (err) {
    $('#repErr').textContent = err.code === 'too_many' ? 'Trop de signalements aujourd’hui. Contactez le service client sur WhatsApp.' : sbError(err);
  } finally { btn.disabled = false; }
});

/* ---------- Code de confirmation (6 caractères, valable 5 minutes, 3 essais, usage unique) ---------- */
// À brancher : envoi réel via l'API WhatsApp Business, côté serveur (le code ne doit jamais être généré dans le navigateur).
// Le code est généré et envoyé par le serveur (fonction Supabase « send-otp ») ; il n'apparaît à l'écran
// qu'en mode démonstration, tant qu'aucun fournisseur WhatsApp n'est configuré côté serveur.
const otpDlg = $('#otp');
const boxes = $$('#otpBoxes input');
const isVerified = tel => { const s = session(); return !!(s && s.tel === tel && s.token); };
let otp = null, otpDone = null, otpBack = null, otpTimerId = null;
// Demande un code au serveur (Supabase génère les 6 caractères) ; extra = { email, mode: 'new' | 'login' }
async function requestCode(tel, extra = {}) {
  try {
    const r = await fetch(`${SB_URL}/functions/v1/send-otp`, { method: 'POST', headers: { apikey: SB_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ tel, ...extra }) });
    return await r.json().catch(() => ({ error: 'server' }));
  } catch { return { error: 'network' }; }
}
function showCode(data) {
  const onScreen = !!(data && data.ok && data.code);
  $('#otpDemoCode').textContent = onScreen ? data.code : '';
  $('#otpDemo').hidden = !onScreen;
  const mail = !!(data && data.via === 'email');
  $('#otpLeadText').textContent = onScreen ? 'Code de confirmation généré pour le' : mail ? 'Nous avons envoyé un code de 6 caractères à' : 'Nous avons envoyé un code de 6 caractères sur WhatsApp au';
  if (mail) $('#otpTel').textContent = otp.extra.email || 'l’adresse e-mail de votre compte';
  $('#otpSpam').hidden = !mail;
}
async function sendCode(tel, extra = {}, pre = null) {
  otp = { tel, extra, resendAt: Date.now() + 60000 };
  $('#otpDemo').hidden = true;
  $('#otpSpam').hidden = true;
  $('#otpErr').textContent = '';
  tickResend();
  const data = pre || await requestCode(tel, extra);
  if (!otp || otp.tel !== tel) return;
  if (data.retry_in) { otp.resendAt = Date.now() + data.retry_in * 1000; tickResend(); }
  if (data.ok) { otp.flow = data.flow || null; showCode(data); return; }   // flow : identifiant de cette demande, exigé à la vérification
  otp.resendAt = data.error === 'too_soon' || data.error === 'too_many' ? otp.resendAt : Date.now();
  tickResend();
  $('#otpErr').textContent = {
    too_soon: 'Un code vient d’être envoyé : patientez avant d’en demander un autre.',
    too_many: 'Trop de demandes de code. Réessayez dans une heure.',
    bad_tel: 'Ce numéro n’est pas valide.',
    bad_email: 'L’adresse e-mail du compte n’est pas valide. Écrivez au service client.',
    no_email: 'Ce compte n’a pas encore d’adresse e-mail. Écrivez au service client pour l’ajouter.',
    send_failed: 'Envoi du code impossible pour le moment. Réessayez dans un instant.',
    not_configured: 'La confirmation par code est momentanément indisponible.',
  }[data.error] || 'Connexion impossible. Vérifiez votre réseau puis demandez un nouveau code.';
}
function tickResend() {
  clearInterval(otpTimerId);
  const run = () => {
    const left = Math.ceil((otp.resendAt - Date.now()) / 1000);
    $('#otpResend').hidden = left > 0;
    $('#otpTimer').textContent = left > 0 ? `Renvoyer le code dans ${left} s` : 'Pas reçu ?';
    if (left <= 0) clearInterval(otpTimerId);
  };
  run(); otpTimerId = setInterval(run, 1000);
}
function verifyPhone(tel, done, back, extra = {}, pre = null) {
  otpDone = done;
  otpBack = back || null;
  $('#otpTel').textContent = '+225 ' + tel.replace(/(\d{2})(?=\d)/g, '$1 ');
  boxes.forEach(b => { b.value = ''; b.classList.remove('is-invalid'); });
  $('#otpErr').textContent = '';
  sendCode(tel, extra, pre);
  icons();
  otpDlg.showModal();
  setTimeout(() => boxes[0].focus(), 50);
}
boxes.forEach((b, i) => {
  b.addEventListener('input', () => {
    const d = b.value.replace(/[^0-9a-z]/gi, '').toUpperCase();
    if (d.length > 1) { d.slice(0, 6).split('').forEach((c, k) => { if (boxes[i + k]) boxes[i + k].value = c; }); boxes[Math.min(5, i + d.length - 1)].focus(); }
    else { b.value = d; if (d && boxes[i + 1]) boxes[i + 1].focus(); }
    boxes.forEach(x => x.classList.remove('is-invalid')); $('#otpErr').textContent = '';
    if (boxes.every(x => x.value)) $('#otpForm').requestSubmit();
  });
  b.addEventListener('keydown', e => {
    if (e.key === 'Backspace' && !b.value && boxes[i - 1]) { boxes[i - 1].focus(); boxes[i - 1].value = ''; }
    if (e.key === 'ArrowLeft' && boxes[i - 1]) boxes[i - 1].focus();
    if (e.key === 'ArrowRight' && boxes[i + 1]) boxes[i + 1].focus();
  });
});
let otpBusy = false;
$('#otpForm').addEventListener('submit', async e => {
  e.preventDefault();
  if (otpBusy || !otp) return;
  const typed = boxes.map(b => b.value).join('');
  const fail = msg => { $('#otpErr').textContent = msg; boxes.forEach(b => b.classList.add('is-invalid')); window.MOTION && MOTION.shake($('#otpBoxes')); };
  if (typed.length < 6) return fail('Entrez les 6 caractères du code.');
  otpBusy = true;
  let res;
  try {
    res = await rpc('otp_check', { p_tel: otp.tel, p_code: typed, p_flow: otp.flow || null });
    if (res && res.error) throw Object.assign(new Error(res.error), { left: res.left });   // refus renvoyé par le serveur
  }
  catch (err) {
    otpBusy = false;
    boxes.forEach(b => b.value = ''); boxes[0].focus();
    const m = String(err.message || '');
    if (m.startsWith('otp_wrong')) { const left = err.left ?? +(m.split(':')[1] || 0); return fail(left > 0 ? `Code incorrect. Il vous reste ${left} essai${left > 1 ? 's' : ''}.` : 'Trop d’erreurs. Demandez un nouveau code.'); }
    if (m === 'otp_locked') { otp.resendAt = Date.now(); tickResend(); return fail('3 essais incorrects : ce code est annulé. Demandez un nouveau code.'); }
    if (m === 'otp_flow') { otp.resendAt = Date.now(); tickResend(); return fail('Ce code ne correspond pas à cette demande. Demandez un nouveau code.'); }
    if (m === 'otp_expired') { otp.resendAt = Date.now(); tickResend(); return fail('Ce code n’est plus valable (expiré ou annulé). Demandez-en un nouveau.'); }
    return fail(sbError(err));
  }
  otpBusy = false;
  store.set('mc_session', { tel: res.tel, token: res.session });
  if (res.account && (!account() || account().tel === res.tel)) setAccount(res.account);
  clearInterval(otpTimerId);
  otpDlg.close();
  toast('Code confirmé', 'badge-check');
  const done = otpDone; otpDone = null; done && done();
});
$('#otpResend').addEventListener('click', () => { sendCode(otp.tel, otp.extra); boxes.forEach(b => { b.value = ''; b.classList.remove('is-invalid'); }); $('#otpErr').textContent = ''; boxes[0].focus(); toast('Nouveau code demandé', 'refresh-cw'); });
$('#otpChange').addEventListener('click', () => { otpDlg.close(); otpBack && otpBack(); });
otpDlg.addEventListener('close', () => clearInterval(otpTimerId));

/* ---------- Statut des annonces : Disponible → En cours de réservation (72 h) → Loué ----------
   Tenu par le serveur (table reservations). Le site garde une copie des statuts publics
   (sans identité) et demande à la base la vue de la personne connectée. */
const RESA_HOURS = 72;
let RESA = {};
async function loadResa() {
  try { RESA = (await rpc('resa_states')) || {}; } catch { return; }
  render();
  if (sheet.open && cur) renderResa();
}
function getStatus(id) {
  const st = RESA[id];
  if (!st) return { s: 'dispo' };
  if (st.s === 'reserve' && st.until < Date.now()) return { s: 'dispo' };   // expiration automatique
  return st;
}
const leftTxt = until => { const m = Math.max(0, Math.round((until - Date.now()) / 60000)); const h = Math.floor(m / 60); return h >= 24 ? `${Math.floor(h / 24)} j ${h % 24} h` : h ? `${h} h ${String(m % 60).padStart(2, '0')}` : `${m} min`; };
function statusBadge(l, small) {
  const st = getStatus(l.id);
  if (isSeek(l)) return st.s === 'loue' ? `<span class="avail avail--red"><i data-lucide="users"></i>Complet</span>` : `<span class="avail avail--green"><i data-lucide="circle-check"></i>Recherche active</span>`;
  if (st.s === 'loue') return `<span class="avail avail--red"><i data-lucide="key-round"></i>Loué</span>`;
  if (st.s === 'reserve') return `<span class="avail avail--orange"><i data-lucide="hourglass"></i>En cours de réservation${small ? '' : ` · ${leftTxt(st.until)}`}</span>`;
  return `<span class="avail avail--green"><i data-lucide="circle-check"></i>Disponible</span>`;
}

// Vue de la personne connectée pour l'annonce ouverte (annonceur ou colocataire)
let resaView = null, resaFor = null;
async function refreshResaView(l) {
  resaFor = l.id;
  try { resaView = await rpc('resa_mine', { p_session: sid(), p_listing: l.id }); } catch { resaView = null; }
  if (cur === l) renderResa();
}
const dateLong = t => new Date(t).toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
// Ce qu'il manque avant de conclure (calculé par le serveur)
const missingHtml = v => (v.missing || []).length
  ? `<div class="resa__checks"><strong>Avant de conclure la location</strong><ul>${v.missing.map(k => `<li><i data-lucide="circle-dashed"></i>${MISSING[k] || k}</li>`).join('')}</ul>
     ${v.missing.some(k => ['tenant_id', 'owner_id', 'group_id', 'right'].includes(k)) ? '<button class="resa__link" type="button" data-goto-verif>Envoyer mes justificatifs</button>' : ''}</div>`
  : '';
// Accord de colocation : occupants nommés (comme sur le bail), montants, règles, répartition
function agreementHtml(a) {
  if (!a) return '';
  const r = a.rules || {};
  return `<details class="resa__agreement" open><summary>Accord de colocation</summary>
    <dl class="rules__dl">
      <dt>Logement</dt><dd>${esc(a.title)} · ${esc(a.lieu || '')}</dd>
      <dt>Annonceur</dt><dd>${esc(a.annonceur || '')}${a.occupation ? ` · ${esc(OCCUPATION[a.occupation] || '')}` : ''}</dd>
      <dt>Occupants à inscrire au bail</dt><dd>${(a.occupants || []).map(esc).join(', ')}</dd>
      <dt>${a.kind === 'coloc' ? 'Part de loyer' : 'Loyer'}</dt><dd>${fmt(a.part || a.loyer || 0)} FCFA / mois${a.charges ? ` · charges ${fmt(a.charges)} FCFA` : ''}</dd>
      <dt>Caution / avance</dt><dd>${a.caution || 0} mois / ${a.avance || 0} mois</dd>
      ${r.shared ? `<dt>Espaces partagés</dt><dd>${(r.shared || []).map(k => SHARED[k]).filter(Boolean).join(', ') || '—'}</dd>` : ''}
      ${r.preavis ? `<dt>Départ</dt><dd>Préavis de ${r.preavis >= 60 ? '2 mois' : r.preavis >= 30 ? '1 mois' : '15 jours'}</dd>` : ''}
    </dl>
    ${(r.rules || []).length ? `<ul class="rules__list">${r.rules.map(k => RULES[k] ? `<li><i data-lucide="check"></i>${RULES[k]}</li>` : '').join('')}</ul>` : ''}
    <p class="muted small">Le contrat de bail doit nommer chacun des occupants ci-dessus et préciser leurs obligations.</p>
    <button class="resa__link" type="button" data-print-agreement><i data-lucide="download"></i> Télécharger ma copie</button></details>`;
}
const acceptBox = () => '<label class="resa__accept"><input type="checkbox" data-accept> J’ai lu l’accord de colocation et je l’accepte</label>';
function renderResa() {
  const l = cur, box = $('#sResa');
  $('#sStatus').innerHTML = statusBadge(l);
  if (isSeek(l) || !account() || !sid()) { box.hidden = true; icons(); return; }
  if (resaFor !== l.id) { box.hidden = true; refreshResaView(l); return; }
  const v = resaView;
  if (!v || !v.can) { box.hidden = true; icons(); return; }
  const step = (label, done) => `<li class="${done ? 'is-done' : ''}"><i data-lucide="${done ? 'circle-check' : 'circle-dashed'}"></i>${label}</li>`;
  const a = v.active;
  let html = `<div class="resa__head"><h3 class="info__h" id="resaTitle">Statut de l’annonce</h3>${statusBadge(l)}</div>`;

  if (a && a.state === 'rented') {
    html += `<p class="resa__text">${a.mine ? 'Location confirmée par les deux parties.' : 'Ce logement a été loué.'} L’annonce est retirée de la plateforme.</p>`;
  } else if (v.role === 'owner') {
    const res = (v.requests || []).find(r => r.state === 'reserved');
    if (res) {
      html += `<p class="resa__text">Réservé par <strong>${esc(res.prenom)}</strong> jusqu’au <strong>${dateLong(res.until)}</strong>. Sans confirmation de la location par vous deux d’ici là, l’annonce redevient disponible.</p>
        <ul class="resa__steps">${step(`${esc(res.prenom)} confirme la location`, res.final_tenant)}${step('Vous confirmez la location', res.final_owner)}</ul>
        ${missingHtml(v)}${agreementHtml(a && a.agreement)}
        ${res.final_owner ? `<p class="resa__wait"><i data-lucide="clock-3"></i> En attente de la confirmation de ${esc(res.prenom)}.</p>` : `${acceptBox()}<button class="btn btn--red" type="button" data-resa="final" data-id="${res.id}"${(v.missing || []).length ? ' disabled' : ''}><i data-lucide="key-round"></i> Je confirme la location</button>`}
        <button class="resa__cancel" type="button" data-resa="cancel" data-id="${res.id}">Annuler la réservation</button>`;
    } else {
      const reqs = (v.requests || []).filter(r => r.state === 'intent');
      html += reqs.length
        ? `<p class="resa__text">Ces personnes ont visité et veulent réserver. Choisissez avec qui : le logement est alors bloqué <strong>${RESA_HOURS} h</strong> pour finaliser.</p>
          <ul class="resa__reqs">${reqs.map(r => `<li><span><i data-lucide="${r.verified ? 'badge-check' : 'user-round-check'}"></i>${esc(r.prenom)} souhaite réserver<small>${r.verified ? 'Identité vérifiée' : 'Identité non vérifiée'}</small></span><button class="btn btn--orange btn--sm" type="button" data-resa="intent" data-id="${r.id}">Réserver avec ${esc(r.prenom)}</button></li>`).join('')}</ul>
          ${!v.me_verified ? '<p class="resa__note"><i data-lucide="shield-check"></i> Vérifiez votre identité pour accepter une demande.</p><button class="btn btn--dark btn--sm" type="button" data-goto-verif><i data-lucide="badge-check"></i> Vérifier mon identité</button>' : ''}`
        : `<p class="resa__text">Aucune demande de réservation pour l’instant. Les personnes qui ont débloqué votre contact peuvent confirmer ici leur intention de réserver après la visite.</p>`;
    }
  } else if (a && a.state === 'reserved' && !a.mine) {
    html += `<p class="resa__text"><strong>Ce logement est actuellement réservé</strong> jusqu’au <strong>${dateLong(a.until)}</strong>. Si la location n’est pas confirmée d’ici là, l’annonce redeviendra disponible.</p>`;
  } else {
    const m = v.mine;
    if (m && m.state === 'reserved') {
      html += `<p class="resa__text">Réservation en cours jusqu’au <strong>${dateLong(m.until)}</strong>. Sans confirmation de la location par les deux parties d’ici là, l’annonce redevient disponible.</p>
        <ul class="resa__steps">${step('Vous confirmez la location', m.final_tenant)}${step('L’annonceur confirme la location', m.final_owner)}</ul>
        ${missingHtml(v)}${agreementHtml(m.agreement)}
        ${m.final_tenant ? '<p class="resa__wait"><i data-lucide="clock-3"></i> En attente de la confirmation de l’annonceur.</p>' : `${acceptBox()}<button class="btn btn--red" type="button" data-resa="final"${(v.missing || []).length ? ' disabled' : ''}><i data-lucide="key-round"></i> Je confirme la location</button>`}
        <button class="resa__cancel" type="button" data-resa="cancel">Annuler la réservation</button>`;
    } else {
      html += `<p class="resa__text">Vous êtes d’accord après la visite ? Chacun confirme son intention de réserver. Le logement est alors bloqué <strong>${RESA_HOURS} h</strong> pour finaliser.</p>
        <ul class="resa__steps">${step('Vous confirmez', m && m.intent_tenant)}${step('L’annonceur confirme', m && m.intent_owner)}</ul>
        ${m ? '<p class="resa__wait"><i data-lucide="clock-3"></i> En attente de la confirmation de l’annonceur.</p><button class="resa__cancel" type="button" data-resa="cancel">Retirer ma demande</button>'
            : !v.demo && !v.me_verified
            ? `<p class="resa__note"><i data-lucide="shield-check"></i> ${v.me_id_status === 'pending' ? 'Votre identité est en cours de vérification : vous pourrez réserver dès sa validation.' : 'Pour réserver, vérifiez d’abord votre identité. C’est gratuit et vos documents restent privés.'}</p>${v.me_id_status === 'pending' ? '' : '<button class="btn btn--dark" type="button" data-goto-verif><i data-lucide="badge-check"></i> Vérifier mon identité</button>'}`
            : '<button class="btn btn--orange" type="button" data-resa="intent"><i data-lucide="handshake"></i> Je confirme mon intention de réserver</button>'}`;
      if (v.expired && !a) html += '<p class="resa__note">La dernière réservation a expiré sans confirmation : l’annonce est de nouveau disponible.</p>';
    }
  }
  box.innerHTML = html;
  box.hidden = false;
  icons();
}
// Copie de l'accord : page imprimable (enregistrer en PDF depuis le téléphone ou l'ordinateur)
function printAgreement(det) {
  const w = window.open('', '_blank');
  if (!w) { toast('Autorisez l’ouverture de fenêtres pour télécharger l’accord.', 'triangle-alert'); return; }
  const body = det.cloneNode(true);
  body.querySelectorAll('button, svg').forEach(n => n.remove());
  w.document.write(`<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>Accord Cohabitt · ${esc(cur ? cur.title : '')}</title>
    <style>body{font:15px/1.55 system-ui,sans-serif;color:#1c2a17;max-width:720px;margin:2rem auto;padding:0 1.25rem}h1{font-size:1.4rem;margin:0 0 .25rem}
    summary{list-style:none;font-weight:700;font-size:1.1rem;margin:1.25rem 0 .5rem}dl{display:grid;grid-template-columns:auto 1fr;gap:.35rem 1rem}dt{color:#55624f}dd{margin:0;font-weight:600}
    table{border-collapse:collapse;width:100%;margin-top:1rem}th,td{border:1px solid #ccd3c0;padding:.35rem .5rem;text-align:left}ul{padding-left:1.1rem}.foot{margin-top:2rem;font-size:.8rem;color:#55624f}</style></head>
    <body><h1>Accord de location · Cohabitt</h1><p>Édité le ${new Date().toLocaleString('fr-FR')} · annonce ${esc(cur ? cur.id : '')}</p>${body.innerHTML}
    <p class="foot">Accord accepté en ligne par chaque partie sur Cohabitt et archivé dans leur compte. Il ne remplace pas le contrat de bail.</p></body></html>`);
  w.document.close(); w.focus(); setTimeout(() => w.print(), 300);
}
$('#tabMine').addEventListener('click', e => {
  if (e.target.closest('[data-goto-verif]')) openAccountTab('tVerif');
  if (e.target.closest('[data-push-on]')) pushOn(true);
});
$('#tabMine').addEventListener('change', e => { if (e.target.matches('[data-todo-photo]')) addPhoto(e.target); });
$('#sResa').addEventListener('click', async e => {
  const pa = e.target.closest('[data-print-agreement]'); if (pa) return printAgreement(pa.closest('details'));
  if (e.target.closest('[data-goto-verif]')) { sheet.close(); return openAccountTab('tVerif'); }
  const b = e.target.closest('[data-resa]'); if (!b || b.disabled) return;
  const l = cur, action = b.dataset.resa;
  const accept = !!($('[data-accept]', $('#sResa')) || {}).checked;
  if (action === 'final' && !accept) { toast('Cochez l’acceptation de l’accord de colocation.', 'triangle-alert'); return; }
  b.disabled = true;
  let v;
  try { v = await rpc('resa_act', { p_session: sid(), p_listing: l.id, p_action: action, p_resa: b.dataset.id || null, p_accept: accept }); }
  catch (err) {
    b.disabled = false;
    const code = String(err.message || '').split(':')[0];
    toast({ not_available: 'Une autre réservation est déjà en cours pour ce logement.', not_unlocked: 'Débloquez d’abord le contact de l’annonceur.', bad_state: 'La situation a changé : affichage mis à jour.',
      id_required: 'Vérifiez d’abord votre identité (Mon compte → Vérifications).', owner_id_required: 'Vérifiez votre identité pour accepter une demande.',
      group_id_required: 'Chaque membre de votre groupe doit d’abord vérifier son identité.', accept_required: 'Cochez l’acceptation de l’accord de colocation.',
      checks_required: 'Des vérifications manquent encore avant de conclure.' }[code] || sbError(err), 'triangle-alert');
    return refreshResaView(l);
  }
  resaView = v; resaFor = l.id;
  await loadResa();
  const a = v.active;
  if (a && a.state === 'rented') {
    toast('Location confirmée : l’annonce est retirée de la plateforme', 'key-round');
    setTimeout(() => sheet.open && sheet.close(), 2200);
    return;
  }
  if (action === 'cancel') toast('Réservation annulée : l’annonce est de nouveau disponible');
  else if (a && a.state === 'reserved' && (action === 'intent' || action === 'demo_owner') && a.mine) toast(`Logement réservé pour ${RESA_HOURS} h`, 'hourglass');
  else if (action === 'intent') toast('Intention de réserver enregistrée', 'handshake');
  else toast('Confirmation enregistrée', 'check');
});
// Mise à jour automatique (expiration des 72 h, changements faits par l'autre partie)
setInterval(() => { if (!document.hidden) { loadResa(); if (sheet.open && cur && resaFor === cur.id) refreshResaView(cur); } }, 60000);

/* ---------- Chaîne WhatsApp : nouvelles annonces ---------- */
// Lien public de la chaîne (bouton « Recevoir les annonces », centre de contrôle).
const WHATSAPP_CHANNEL = 'https://whatsapp.com/channel/0029VbEzXPEJ93wYmmn2ML3m';
/* Diffusion dans la chaîne WhatsApp : depuis le centre de contrôle, en 1 clic (fonction channel-broadcast). */
const followBtn = $('#followChannel');
if (followBtn) followBtn.href = WHATSAPP_CHANNEL;
const WA_TEXT = {
  owner: 'Bonjour Cohabitt, je souhaite publier une annonce de colocation.',
  help: 'Bonjour Cohabitt, j’ai une question.',
  report: 'Bonjour Cohabitt, je souhaite signaler une annonce. Lien ou titre de l’annonce : ',
};
document.addEventListener('click', e => {
  const a = e.target.closest('[data-wa]');
  if (!a) return;
  e.preventDefault();
  window.open(wa(WA_TEXT[a.dataset.wa] || WA_TEXT.help), '_blank', 'noopener');
});

/* ---------- Service client ---------- */
const helpDlg = $('#help');
const helpHTML = () => $('#helpTpl').content.cloneNode(true);
$('#helpBody').appendChild(helpHTML());
document.addEventListener('click', e => {
  const h = e.target.closest('[data-help]');
  if (!h) return;
  e.preventDefault();
  if (document.body.classList.contains('menu-open')) setMenu(false);
  icons();
  helpDlg.showModal();
});
helpDlg.addEventListener('click', e => { if (e.target === helpDlg) helpDlg.close(); });

/* ---------- Compte : inscription gratuite (nom + WhatsApp + e-mail + code de confirmation) ---------- */
const accDlg = $('#account');
$('#tabHelp').appendChild(helpHTML());
function setAccount(a) {
  const prev = account();
  if (!prev || prev.tel !== a.tel) { store.set('mc_my', (store.get('mc_my', []) || []).filter(m => m.tel === a.tel)); unlocked.clear(); }
  const { wallet: w, ...acc } = a;
  store.set('mc_account', acc);
  if (w) setWallet(acc.tel, w);
  renderAccountBtn();
}
// Crée le compte (prénom fourni) ou retrouve celui du numéro ; renvoie null si aucun compte
async function signIn(tel, prenom, role, email) {
  const a = await rpc('account_upsert', { p_session: sid(), p_prenom: prenom || null, p_role: role || null, p_email: email || null });
  if (!a) return null;
  setAccount(a);
  rpc('my_unlocks', { p_session: sid() }).then(applyUnlocks).catch(() => {});
  return a;
}
function renderAccountBtn() {
  const acc = account();
  renderGift();
  $('#accountBtn').hidden = !acc;
  if (typeof loadNotifs === 'function') { if (acc) loadNotifs(); else $('#bellBtn').hidden = true; }
  $('#signupBtn').hidden = !!acc;
  if (acc) $('#accountInitial').textContent = acc.prenom.charAt(0).toUpperCase();
  $('#accountBtn').classList.toggle('is-certified', !!(acc && acc.verified));
  $('#menuSignup strong').textContent = acc ? 'Mon compte' : 'Inscription gratuite';
  $('#menuSignup small').textContent = acc ? `${acc.prenom} · annonces, crédits, contacts` : 'Nom, numéro et e-mail, sans mot de passe';
}
function openAccount() {
  if (document.body.classList.contains('menu-open')) setMenu(false);
  renderAccount(); selectTab('tMine'); accDlg.showModal();
}

const suDlg = $('#signup');
const suForm = $('#suForm');
let suMode = 'new', suThen = null;
function suSet(mode) {
  suMode = mode;
  $$('.su-new', suDlg).forEach(x => x.hidden = mode !== 'new');
  $('#suTitle').textContent = mode === 'new' ? 'Créer mon compte' : 'Me connecter';
  $('.gift-note', suDlg).hidden = mode !== 'new' || !giftLeft();
  $('#suLead').textContent = mode === 'new' ? 'Gratuit et sans mot de passe : vous recevez un code de confirmation par e-mail.' : 'Entrez le numéro et l’e-mail de votre compte : vous recevez un code de confirmation par e-mail.';
  $('#suSwitchText').textContent = mode === 'new' ? 'Déjà un compte ?' : 'Pas encore de compte ?';
  $('#suSwitch').textContent = mode === 'new' ? 'Se connecter' : 'Créer un compte';
  $('#suErr').textContent = '';
  $$('.is-invalid', suForm).forEach(x => x.classList.remove('is-invalid'));
}
function openSignup(o = {}) {
  if (document.body.classList.contains('menu-open')) setMenu(false);
  suThen = o.then || null;
  suForm.reset();
  const saved = store.get('mc_tel', '');
  if (o.tel || saved) suForm.suTel.value = o.tel || saved;
  if (o.nom) suForm.suNom.value = o.nom;
  suSet(o.mode || 'new');
  $('#suReason').hidden = !o.reason;
  $('#suReason').textContent = o.reason || '';
  icons();
  suDlg.showModal();
  setTimeout(() => (suMode === 'new' ? suForm.suNom : suForm.suTel.value ? suForm.suEmail : suForm.suTel).focus(), 60);
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-signup]');
  if (!b) return;
  e.preventDefault();
  if (account()) openAccount(); else openSignup();
});
$('#suSwitch').addEventListener('click', () => {
  const next = suMode === 'new' ? 'login' : 'new';
  const done = () => { suSet(next); (next === 'new' ? suForm.suNom : suForm.suTel).focus(); };
  if (window.MOTION && MOTION.on) MOTION.flip(suDlg, done); else done();
});
suDlg.addEventListener('click', e => { if (e.target === suDlg) suDlg.close(); });
suForm.suTel.addEventListener('input', e => { const d = e.target.value.replace(/\D/g, '').slice(0, 10); e.target.value = d.replace(/(\d{2})(?=\d)/g, '$1 '); });
// Prénom d'affichage déduit de l'e-mail (aicha.kone@… → Aicha), modifiable plus tard
const prenomFromEmail = email => {
  const part = (email.split('@')[0].split(/[._\-+0-9]+/).find(x => x.length >= 2) || '').toLowerCase();
  return part ? part.charAt(0).toUpperCase() + part.slice(1, 30) : 'Membre';
};
const SU_ERR = {
  exists: 'Ce numéro a déjà un compte : connectez-vous.',
  no_account: 'Aucun compte avec ce numéro. Créez-le, c’est gratuit.',
  email_mismatch: 'Cet e-mail ne correspond pas au compte de ce numéro.',
  email_taken: 'Cet e-mail est déjà utilisé par un autre compte.',
  bad_email: 'Cette adresse e-mail n’est pas valide.',
  no_email: 'Ce compte n’a pas encore d’adresse e-mail. Écrivez au service client pour l’ajouter.',
  bad_tel: 'Ce numéro n’est pas valide.',
  too_soon: 'Un code vient d’être envoyé : patientez une minute avant d’en demander un autre.',
  too_many: 'Trop de demandes de code. Réessayez dans une heure.',
  not_configured: 'La confirmation par code est momentanément indisponible.',
  send_failed: 'Envoi du code impossible pour le moment. Réessayez dans un instant.',
};
let suBusy = false;
suForm.addEventListener('submit', async e => {
  e.preventDefault();
  if (suBusy) return;
  const tel = digits(suForm.suTel.value);
  const email = suForm.suEmail.value.trim().toLowerCase();
  const nom = suForm.suNom.value.trim().replace(/\s+/g, ' ');
  const err = (msg, el) => { $('#suErr').textContent = msg; if (el) { (el.closest('.phone') || el).classList.add('is-invalid'); el.focus(); window.MOTION && MOTION.shake(el.closest('.field') || el); } };
  $$('.is-invalid', suForm).forEach(x => x.classList.remove('is-invalid'));
  $('#suErr').textContent = '';
  if (suMode === 'new' && nom.length < 2) return err('Indiquez votre nom.', suForm.suNom);
  if (tel.length !== 10) return err('Entrez votre numéro WhatsApp à 10 chiffres.', suForm.suTel);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return err('Entrez une adresse e-mail valide.', suForm.suEmail);
  const mode = suMode === 'new' ? 'new' : 'login';
  suBusy = true; $('#suOk').disabled = true;
  const data = await requestCode(tel, { email, mode });
  suBusy = false; $('#suOk').disabled = false;
  if (!data.ok) {
    if (data.error === 'exists') { suSet('login'); return err(SU_ERR.exists); }
    if (data.error === 'no_account') { suSet('new'); return err(SU_ERR.no_account, suForm.suNom); }
    const field = ['email_mismatch', 'email_taken', 'bad_email'].includes(data.error) ? suForm.suEmail : data.error === 'bad_tel' ? suForm.suTel : null;
    return err(SU_ERR[data.error] || 'Connexion impossible. Vérifiez votre réseau puis réessayez.', field);
  }
  const finish = async () => {
    let acc;
    try { acc = await signIn(tel, mode === 'new' ? (nom || prenomFromEmail(email)) : null, mode === 'new' ? 'cherche' : null, email); }
    catch (e2) { suDlg.showModal(); return err(String(e2.message || '').includes('email_taken') ? SU_ERR.email_taken : sbError(e2), suForm.suEmail); }
    if (!acc) { suDlg.showModal(); suSet('new'); return err(SU_ERR.no_account); }
    store.set('mc_tel', suForm.suTel.value);
    suDlg.close();
    toast(mode === 'new' ? `Bienvenue ${acc.prenom.split(' ')[0]} ! ${giftLeft(tel) ? 'Vos annonces sont gratuites jusqu’au 20 janvier.' : 'Votre compte gratuit est créé.'}` : `Bon retour ${acc.prenom} !`, 'user-round-check');
    if (window.MOTION) { const btn = $('#accountBtn'); mode === 'new' ? MOTION.celebrate(btn) : MOTION.pop(btn); }
    if (mode === 'new' && !suThen) setTimeout(() => { if (!document.querySelector('dialog[open]')) verifPop(true); }, 1600);
    const t = suThen; suThen = null; if (t) t();
  };
  suDlg.close();
  verifyPhone(tel, finish, () => { suDlg.showModal(); suForm.suTel.focus(); }, { email, mode }, data);
});

function selectTab(id) {
  $$('.tabs [role=tab]', accDlg).forEach(t => {
    const on = t.id === id;
    t.setAttribute('aria-selected', String(on));
    $('#' + t.getAttribute('aria-controls')).hidden = !on;
  });
}
$$('.tabs [role=tab]', accDlg).forEach(t => t.addEventListener('click', () => selectTab(t.id)));
function renderAccount() {
  const acc = account();
  const w = wallet(acc.tel);
  const now = Date.now();
  const mine = store.get('mc_my', []);
  const contacts = [...unlocked].map(id => LISTINGS.find(l => l.id === id)).filter(l => l && !l.user);
  $('#accAvatar').textContent = acc.prenom.charAt(0).toUpperCase();
  $('#accTitle').innerHTML = `${esc(acc.prenom)}${acc.verified ? ` ${cBadge('Compte certifié')}` : ''}`;
  $('#accAvatar').classList.toggle('is-certified', !!acc.verified);
  $('#accTel').textContent = `+225 ${acc.tel.replace(/(\d{2})(?=\d)/g, '$1 ')}`;
  $('#accSince').textContent = `Membre gratuit depuis le ${dateFr(acc.since)}`;
  const row = (ic, label, val) => `<li><i data-lucide="${ic}"></i><span>${label}</span><strong>${val}</strong></li>`;
  const gift = giftLeft(acc.tel);
  const active = gift || w.own || w.ownUntil > now || w.sk || w.contacts || w.weekUntil > now;
  $('#accPlan').className = `plan-card${active ? ' is-active' : ''}`;
  $('#accPlan').innerHTML = `
    <div class="plan-card__top"><span class="plan-card__badge"><i data-lucide="wallet"></i> Mes crédits</span><span>Compte gratuit</span></div>
    <ul class="credits">
      ${gift ? row('gift', 'Annonces jusqu’au 20 janvier', 'Gratuites') : ''}
      ${row('key-round', 'Annonces propriétaire', w.ownUntil > now ? `illimitées jusqu’au ${dateFr(w.ownUntil)}` : w.own)}
      ${row('users', 'Annonces colocation', w.sk)}
      ${row('ticket', 'Contacts', w.weekUntil > now ? `illimités jusqu’au ${dateFr(w.weekUntil)}` : w.contacts)}
    </ul>
    ${active ? '' : `<p class="plan-card__text">Les crédits s’achètent à la publication ou au premier contact, dès ${fmt(minPrice())} F.</p>`}`;
  const todo = todoOf();
  $('#accCountMine').textContent = mine.length;
  $('#accCountContacts').textContent = w.weekUntil > now ? '∞' : w.contacts;
  $('#tabMine').innerHTML = mine.length
    ? `${todo ? todoCard(todo) : idDeadline() > now && mine.some(m => !m.off) ? `<p class="mine-note"><i data-lucide="shield-check"></i><span>Confirmez votre identité avant le <strong>${jourMois(idDeadline())}</strong>, sinon vos annonces seront supprimées. <button type="button" data-goto-verif>Envoyer ma pièce</button></span></p>` : ''}<ul class="rows">${mine.map(m => {
        const exp = m.until && m.until < now, off = !!m.off;
        return `<li class="row${exp || off ? ' is-expired' : ''}"><span class="row__ico"><i data-lucide="${m.kind === 'recherche' ? 'users' : 'home'}"></i></span>
          <span class="row__main"><strong>${esc(m.title)}</strong><small>${esc(m.lieu)} · ${off ? 'n’est plus en ligne' : exp ? `expirée le ${dateFr(m.until)}` : m.until ? `en ligne jusqu’au ${dateFr(m.until)}` : `publiée le ${dateFr(m.at)}`}</small>
            <span class="row__acts">${exp && !off ? `<button type="button" class="row__btn row__btn--main" data-renew="${m.id}"><i data-lucide="refresh-cw"></i> Renouveler</button>` : ''}<button type="button" class="row__btn" data-del="${m.id}">Supprimer</button></span></span>
          <span class="pill ${exp || off ? 'pill--pending' : 'pill--live'}">${off ? 'Retirée' : exp ? 'Expirée' : 'En ligne'}</span></li>`;
      }).join('')}</ul>`
    : `${todo ? todoCard(todo) : ''}<div class="empty-state"><i data-lucide="home"></i><p>Aucune annonce pour l’instant.</p><button class="btn btn--dark btn--sm" type="button" data-publish>Publier une annonce</button></div>`;
  $('#tabContacts').innerHTML = contacts.length
    ? `<ul class="rows">${contacts.map(l => `<li class="row">${l.photos.length ? `<img class="row__img" src="${src(l.photos[0], 120, 90)}" alt="">` : `<span class="row__ico"><i data-lucide="users"></i></span>`}<span class="row__main"><strong>${esc(l.title)}</strong><small>${esc(lieuCourt(l))} · ${fmt(per(l))} FCFA / mois</small></span><button class="row__go" type="button" data-goto="${l.id}" aria-label="Ouvrir ${esc(l.title)}"><i data-lucide="arrow-right"></i></button></li>`).join('')}</ul>`
    : `<div class="empty-state"><i data-lucide="key-round"></i><p>Les contacts que vous débloquez apparaissent ici. Un annonceur ne se paie qu’une fois.</p></div>`;
  $$('[data-publish]', accDlg).forEach(b => b.onclick = () => { accDlg.close(); openPublish(); });
  icons();
  renderPendingReviews();
}

/* ---------- Avis : après une location conclue, le locataire note l'annonceur ---------- */
const stars = (n, cls = 'stars') => `<span class="${cls}" aria-label="${n} sur 5">${[1, 2, 3, 4, 5].map(k => `<i class="${k <= Math.round(n) ? 'is-on' : ''}" aria-hidden="true">★</i>`).join('')}</span>`;
const noteFr = n => String(n).replace('.', ',');
let pendingReviews = [];
async function renderPendingReviews() {
  if (!sid()) return;
  try { pendingReviews = (await rpc('reviews_pending', { p_session: sid() })) || []; } catch { return; }
  $('#tContacts').classList.toggle('has-dot', pendingReviews.length > 0);
  const box = $('#tabContacts');
  $('.rv-pending', box)?.remove();
  if (!pendingReviews.length) return;
  box.insertAdjacentHTML('afterbegin', `<section class="rv-pending">${pendingReviews.map(r => `
    <form class="rv-form" data-resa="${r.resa}">
      <p class="rv-form__h"><i data-lucide="star"></i> Votre avis sur ${esc(r.annonceur || 'l’annonceur')}</p>
      <p class="rv-form__sub">${esc(r.title)} · ${esc(r.lieu || '')}</p>
      <fieldset class="rv-stars"><legend class="sr-only">Votre note</legend>
        ${[5, 4, 3, 2, 1].map(k => `<input type="radio" name="rating" id="rv-${r.resa}-${k}" value="${k}"><label for="rv-${r.resa}-${k}" title="${k} sur 5">★</label>`).join('')}
      </fieldset>
      <textarea name="text" maxlength="500" rows="3" placeholder="Accueil, état du logement, respect de l’accord… (facultatif)"></textarea>
      <p class="form-msg is-error" data-err></p>
      <button class="btn btn--dark btn--sm" type="submit">Publier mon avis</button>
      <p class="rv-form__fine">Votre avis est public, signé de l’initiale de votre prénom. Il compte dans le score de confiance de l’annonceur.</p>
    </form>`).join('')}</section>`);
  $$('.rv-form', box).forEach(f => f.addEventListener('submit', async e => {
    e.preventDefault();
    const err = $('[data-err]', f), btn = $('button[type=submit]', f), rating = +(f.rating.value || 0);
    if (!rating) { err.textContent = 'Choisissez une note de 1 à 5 étoiles.'; return; }
    btn.disabled = true; err.textContent = '';
    try {
      await rpc('review_submit', { p_session: sid(), p_resa: f.dataset.resa, p_rating: rating, p_text: f.text.value });
      toast('Merci, votre avis est publié', 'star');
      renderPendingReviews(); loadScores().then(render);
    } catch (x) {
      btn.disabled = false;
      const code = String(x.message || '').split(':')[0];
      err.textContent = { already_reviewed: 'Vous avez déjà donné votre avis sur cette location.', not_allowed: 'Seul le locataire d’une location conclue peut donner son avis.' }[code] || sbError(x);
    }
  }));
  icons();
}
// Renouveler une annonce expirée ; supprimer demande une confirmation (pas de remboursement)
accDlg.addEventListener('click', e => {
  const r = e.target.closest('[data-renew]');
  if (r) return renewListing(r.dataset.renew);
  const d = e.target.closest('[data-del]');
  if (!d) return;
  if (d.dataset.confirm) return deleteListing(d.dataset.del);
  d.dataset.confirm = '1';
  d.classList.add('is-danger');
  d.textContent = 'Confirmer · non remboursée';
  setTimeout(() => { if (d.isConnected) { delete d.dataset.confirm; d.classList.remove('is-danger'); d.textContent = 'Supprimer'; } }, 4000);
});
$('#accountBtn').addEventListener('click', openAccount);
accDlg.addEventListener('click', e => {
  if (e.target === accDlg) return accDlg.close();
  const g = e.target.closest('[data-goto]');
  if (g) { accDlg.close(); openSheet(g.dataset.goto); }
});
$('#logout').addEventListener('click', () => {
  const s = sid(); todoPop(false);
  if (s) pushOff(s).finally(() => rpc('session_end', { p_session: s }).catch(() => {}));
  store.set('mc_session', null);
  store.set('mc_account', null);
  clearDraft();
  WALLET = { tel: null, ...EMPTY_WALLET };
  unlocked.clear();
  accDlg.close();
  renderAccountBtn();
  toast('Vous êtes déconnecté.');
});
renderAccountBtn();

/* ---------- Hero pickers (lieu, budget, disponibilité) ---------- */
const picker = $('#picker');
const scrim = $('#pickerScrim');
const norm = t => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const isSheet = () => matchMedia('(max-width: 600px)').matches;
let openTok = null;

function countWith(o = {}) {
  const q = o.q ?? sQ.value, b = +(o.b ?? sB.value), d = +(o.d ?? sD.value);
  const [k, v] = q.split(':');
  return LISTINGS.filter(l => getStatus(l.id).s !== 'loue' && (!q || (k === 'c' ? l.commune === v : l.ville === v)) && (!b || per(l) <= b) && l.dispo <= d).length;
}
const plural = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`;

// Replace each native select by a button
const TOKENS = [
  { sel: sQ, kind: 'lieu', label: 'Choisir la ville ou la commune' },
  { sel: sB, kind: 'budget', label: 'Choisir le budget par mois' },
  { sel: sD, kind: 'dispo', label: 'Choisir la date d’arrivée' },
];
TOKENS.forEach(t => {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'token__btn';
  btn.setAttribute('aria-haspopup', 'dialog');
  btn.setAttribute('aria-expanded', 'false');
  btn.setAttribute('aria-label', t.label);
  btn.innerHTML = `<span class="token__txt"></span><span class="token__chev" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg></span>`;
  t.sel.hidden = true;
  t.sel.tabIndex = -1;
  t.sel.after(btn);
  t.btn = btn;
  btn.closest('.token').dataset.kind = t.kind;
  btn.addEventListener('click', e => { e.stopPropagation(); openTok === t ? closePicker() : openPicker(t); });
});
function syncTokens() {
  TOKENS.forEach(t => {
    const txt = t.sel.options[t.sel.selectedIndex].text;
    t.btn.querySelector('.token__txt').textContent = txt;
    t.btn.classList.toggle('is-set', t.sel.selectedIndex > 0);
  });
}
function setVal(sel, value, text) {
  if (![...sel.options].some(o => o.value === value)) {
    const o = new Option(text, value);
    sel.add(o);
  }
  sel.value = value;
  sel.dispatchEvent(new Event('change'));
  syncTokens();
}

/* --- contents --- */
const COMMUNES = [...sQ.querySelectorAll('optgroup[label="Abidjan"] option')].map(o => o.value).filter(v => v.startsWith('c:')).map(v => v.slice(2));
const VILLES = [...sQ.querySelectorAll('optgroup[label="Autres villes"] option')].map(o => o.value.slice(2));

function lieuHTML(term = '') {
  const t = norm(term.trim());
  const match = n => !t || norm(n).includes(t);
  const pill = (val, name) => {
    const n = countWith({ q: val });
    return `<button type="button" class="pk-pill${sQ.value === val ? ' is-on' : ''}" data-val="${val}" data-txt="à ${esc(name)}">${esc(name)}${n ? `<em>${n}</em>` : ''}</button>`;
  };
  const com = COMMUNES.filter(match);
  const vil = VILLES.filter(match);
  const abjMatch = match('Abidjan');
  return `
    ${!t ? nearHTML() : ''}
    ${!t ? `<button type="button" class="pk-all${!sQ.value ? ' is-on' : ''}" data-val="" data-txt="partout"><i data-lucide="globe-2"></i><span><strong>Partout en Côte d’Ivoire</strong><small>${plural(countWith({ q: '' }), 'annonce')}</small></span></button>` : ''}
    ${abjMatch || com.length ? `<p class="pk-h">Abidjan</p><div class="pk-pills">${abjMatch ? pill('v:Abidjan', 'Toutes les communes') : ''}${com.map(c => pill('c:' + c, c)).join('')}</div>` : ''}
    ${vil.length ? `<p class="pk-h">Autres villes</p><div class="pk-pills">${vil.map(v => pill('v:' + v, v)).join('')}</div>` : ''}
    ${!com.length && !vil.length && !abjMatch ? `<p class="pk-empty">Aucune ville ne correspond à « ${esc(term)} ».</p>` : ''}`;
}
function renderLieu() {
  picker.innerHTML = `
    <div class="pk-head"><span class="pk-ico"><i data-lucide="map-pin"></i></span><p class="pk-title">Où cherchez-vous&nbsp;?</p><button type="button" class="pk-x" aria-label="Fermer"><i data-lucide="x"></i></button></div>
    <label class="pk-search"><i data-lucide="search"></i><span class="sr-only">Rechercher une ville ou une commune</span><input type="search" placeholder="Ville ou commune…" autocomplete="off"></label>
    <div class="pk-scroll" id="pkList">${lieuHTML()}</div>`;
  const inp = $('input', picker);
  inp.addEventListener('input', () => { $('#pkList').innerHTML = lieuHTML(inp.value); icons(); });
  $('#pkList').addEventListener('click', e => {
    if (e.target.closest('#pkNear')) { e.stopPropagation(); return userPos ? locOff() : locAsk(); }
    const b = e.target.closest('[data-val]');
    if (!b) return;
    setVal(sQ, b.dataset.val, b.dataset.txt);
    closePicker(true);
  });
  setTimeout(() => !isSheet() && inp.focus(), 30);
}

const B_MIN = 25000, B_MAX = 250000, B_STEP = 5000;
function renderBudget() {
  let v = +sB.value || 0;
  const presets = [50000, 75000, 100000, 150000];
  picker.innerHTML = `
    <div class="pk-head"><span class="pk-ico"><i data-lucide="wallet"></i></span><p class="pk-title">Votre budget par mois</p><button type="button" class="pk-x" aria-label="Fermer"><i data-lucide="x"></i></button></div>
    <p class="pk-sub">Votre part du loyer, par personne.</p>
    <p class="pk-big"><span id="pkB"></span></p>
    <div class="pk-hist" id="pkHist" aria-hidden="true"></div>
    <input class="pk-range" type="range" min="${B_MIN}" max="${B_MAX}" step="${B_STEP}" value="${v || B_MAX}" aria-label="Budget maximum par mois">
    <div class="pk-scale" aria-hidden="true"><span>${fmt(B_MIN)}</span><span>${fmt(B_MAX)}+</span></div>
    <div class="pk-chips">
      <button type="button" class="pk-chip" data-b="0">Tout budget</button>
      ${presets.map(p => `<button type="button" class="pk-chip" data-b="${p}">${fmt(p)}</button>`).join('')}
    </div>
    <button type="button" class="btn btn--dark btn--block pk-ok" id="pkOk"></button>`;
  const range = $('.pk-range', picker);
  const BINS = 18, binW = (B_MAX - B_MIN) / BINS;
  const bins = Array(BINS).fill(0);
  LISTINGS.forEach(l => { const i = Math.min(BINS - 1, Math.max(0, Math.floor((per(l) - B_MIN) / binW))); bins[i]++; });
  const maxBin = Math.max(1, ...bins);
  $('#pkHist').innerHTML = bins.map((n, i) => `<span data-lo="${B_MIN + i * binW}" style="--h:${n ? 18 + n / maxBin * 82 : 6}%"></span>`).join('');
  const paint = () => {
    $('#pkB').innerHTML = v ? `${fmt(v)} <small>FCFA max</small>` : `Tout budget`;
    const pct = ((v || B_MAX) - B_MIN) / (B_MAX - B_MIN) * 100;
    range.style.setProperty('--p', `${pct}%`);
    $$('.pk-chip', picker).forEach(c => c.classList.toggle('is-on', +c.dataset.b === v));
    $$('#pkHist span').forEach(b => b.classList.toggle('is-in', !v || +b.dataset.lo < v));
    const n = countWith({ b: v });
    $('#pkOk').textContent = n ? `Voir ${plural(n, 'annonce')}` : 'Aucune annonce à ce prix';
  };
  range.addEventListener('input', () => { v = +range.value >= B_MAX ? 0 : +range.value; paint(); });
  $$('.pk-chip', picker).forEach(c => c.addEventListener('click', () => { v = +c.dataset.b; range.value = v || B_MAX; paint(); }));
  $('#pkOk').addEventListener('click', () => {
    setVal(sB, String(v), v ? `${fmt(v)} FCFA` : 'tout budget');
    closePicker(true);
  });
  paint();
}

function renderDispo() {
  const now = new Date();
  const month = k => new Date(now.getFullYear(), now.getMonth() + k, 1).toLocaleDateString('fr-FR', { month: 'long' });
  const opts = [
    ['9', 'peu importe', 'Peu importe', 'Toutes les disponibilités', 'infinity'],
    ['0', 'maintenant', 'Maintenant', 'Je peux emménager tout de suite', 'zap'],
    ['1', 'ce mois-ci', 'Ce mois-ci', `Avant la fin ${/^[aeiou]/.test(month(0)) ? 'd’' : 'de '}${month(0)}`, 'calendar'],
    ['2', 'le mois prochain', 'Le mois prochain', `En ${month(1)}`, 'calendar-clock'],
  ];
  picker.innerHTML = `
    <div class="pk-head"><span class="pk-ico"><i data-lucide="calendar-days"></i></span><p class="pk-title">Quand emménagez-vous&nbsp;?</p><button type="button" class="pk-x" aria-label="Fermer"><i data-lucide="x"></i></button></div>
    <div class="pk-opts" role="listbox" aria-label="Disponibilité">
      ${opts.map(([val, txt, t, sub, ic]) => {
        const n = countWith({ d: val });
        return `<button type="button" role="option" aria-selected="${sD.value === val}" class="pk-opt${sD.value === val ? ' is-on' : ''}" data-val="${val}" data-txt="${txt}">
          <span class="pk-opt__ico"><i data-lucide="${ic}"></i></span>
          <span class="pk-opt__main"><strong>${t}</strong><small>${sub}</small></span>
          <span class="pk-opt__n">${n}</span>
        </button>`;
      }).join('')}
    </div>`;
  $$('.pk-opt', picker).forEach(b => b.addEventListener('click', () => { setVal(sD, b.dataset.val, b.dataset.txt); closePicker(true); }));
}

/* --- open / close / position --- */
function place() {
  if (!openTok) return;
  if (isSheet()) { picker.style.left = picker.style.top = ''; return; }
  const r = openTok.btn.getBoundingClientRect();
  const w = picker.offsetWidth;
  const left = Math.min(Math.max(16, r.left + r.width / 2 - w / 2), innerWidth - w - 16);
  picker.style.left = `${left + scrollX}px`;
  picker.style.top = `${r.bottom + scrollY + 14}px`;
  picker.style.setProperty('--ax', `${r.left + r.width / 2 - left}px`);
}
function openPicker(t) {
  closePicker();
  openTok = t;
  picker.dataset.kind = t.kind;
  ({ lieu: renderLieu, budget: renderBudget, dispo: renderDispo })[t.kind]();
  picker.setAttribute('aria-label', t.label);
  picker.hidden = false;
  scrim.hidden = !isSheet();
  if (isSheet()) document.body.classList.add('is-locked');
  t.btn.setAttribute('aria-expanded', 'true');
  t.btn.closest('.token').classList.add('is-open');
  icons();
  place();
  requestAnimationFrame(() => picker.classList.add('is-in'));
  $('.pk-x', picker).addEventListener('click', () => closePicker(true));
  if (t.kind !== 'lieu') setTimeout(() => ($('.is-on', picker) || $('button', picker)).focus({ preventScroll: true }), 30);
}
function closePicker(refocus) {
  if (!openTok) return;
  const t = openTok;
  openTok = null;
  picker.classList.remove('is-in');
  picker.hidden = true;
  scrim.hidden = true;
  document.body.classList.remove('is-locked');
  t.btn.setAttribute('aria-expanded', 'false');
  t.btn.closest('.token').classList.remove('is-open');
  if (refocus) t.btn.focus({ preventScroll: true });
}
document.addEventListener('click', e => { if (openTok && !picker.contains(e.target) && !e.target.closest('.token__btn')) closePicker(); });
scrim.addEventListener('click', () => closePicker());
addEventListener('keydown', e => { if (e.key === 'Escape' && openTok) closePicker(true); });
addEventListener('resize', place);
syncTokens();

/* ---------- Héros : « une chambre / une colocation / un appartement » ---------- */
(() => {
  const rotor = $('.rotor'); if (!rotor) return;
  const track = $('.rotor__track', rotor), items = $$('span', track);
  let i = 0;
  // largeur fixe = mot le plus long : la phrase ne se recompose plus à chaque changement de mot
  const size = () => { rotor.style.width = `${Math.max(...items.map(x => x.getBoundingClientRect().width))}px`; };
  const go = () => {
    i++;
    track.style.transition = 'transform .7s cubic-bezier(.16,1,.3,1)';
    track.style.transform = `translateY(${-i * 100 / items.length}%)`;
    size();
    if (i === items.length - 1) setTimeout(() => { track.style.transition = 'none'; i = 0; track.style.transform = 'translateY(0)'; size(); }, 720);
  };
  (document.fonts ? document.fonts.ready : Promise.resolve()).then(() => {
    size();
    if (!reduceMotion) setInterval(() => { if (!document.hidden) go(); }, 2600);
  });
  addEventListener('resize', size);
})();

/* ---------- Champs en erreur : annoncés aux lecteurs d'écran, avec le message de la fenêtre ---------- */
{
  const SEL = 'input, select, textarea';
  const sync = box => {
    if (box.matches('.form-msg')) return;
    const bad = box.matches('.is-invalid, .is-error');
    (box.matches(SEL) ? [box] : $$(SEL, box)).forEach(el => {
      const msg = $('[role=alert][id]', el.closest('dialog'));
      if (bad) { el.setAttribute('aria-invalid', 'true'); if (msg) el.setAttribute('aria-describedby', msg.id); }
      else if (el.getAttribute('aria-invalid')) { el.removeAttribute('aria-invalid'); el.removeAttribute('aria-describedby'); }
    });
  };
  const mo = new MutationObserver(list => list.forEach(m => { if (m.target.matches(`${SEL}, .phone, .suffix, .upload`)) sync(m.target); }));
  $$('dialog form').forEach(f => mo.observe(f, { subtree: true, attributes: true, attributeFilter: ['class'] }));
}

/* ---------- Init ---------- */
render();
icons();
(document.fonts ? document.fonts.ready : Promise.resolve()).then(fitAll);
addEventListener('resize', fitAll);
// Arrivée depuis une page de ville ou de commune (/?lieu=c:Cocody) : la recherche s'ouvre sur ce lieu
{
  const lieuQ = new URLSearchParams(location.search).get('lieu');
  if (lieuQ && [...sQ.options].some(o => o.value === lieuQ)) { sQ.value = lieuQ; sQ.dispatchEvent(new Event('change')); }
  if (lieuQ) history.replaceState(null, '', location.pathname + location.hash);
}
const deep = LISTINGS.find(l => `#${l.id}` === location.hash);
if (deep) openSheet(deep.id);
if (location.hash === '#publier') openPublish();

/* ==========================================================
   PARCOURS DE COLOCATION (cahier des charges §4)
   Rejoindre un logement déjà occupé
   Socle commun : vérification d'identité, niveaux de confiance, accord de colocation.
   Les règles sont appliquées par le serveur ; le site ne fait qu'afficher et guider.
   ========================================================== */
const OCCUPATION = {
  proprietaire_occupant: 'Propriétaire qui habite le logement',
  locataire_accord: 'Locataire, avec l’accord écrit du bailleur',
  sous_location: 'Locataire, sous-location autorisée par le bail',
};
const SHARED = { salon: 'Salon', cuisine: 'Cuisine', sdb: 'Salle de bain', cour: 'Cour ou terrasse', buanderie: 'Buanderie' };
const RULES = { calme22: 'Calme après 22 h', visiteurs: 'Visiteurs prévenus à l’avance', nuit: 'Pas d’invité la nuit', nonfumeur: 'Non-fumeur', animaux: 'Animaux acceptés', menage: 'Ménage à tour de rôle' };
const MISSING = {
  tenant_id: 'Identité du candidat vérifiée',
  owner_id: 'Identité de l’annonceur vérifiée',
  right: 'Droit d’occuper ou titre / mandat vérifié',
  housing: 'Logement vérifié par l’équipe',
};
const VERIF_FN = `${SB_URL}/functions/v1/verif-docs`;

/* ---------- Fiche : niveau de confiance et règles de cohabitation ---------- */
// Date de prise de vue la plus récente des photos vérifiées
function pcDate(pc) { const t = (pc.items || []).filter(x => x.ok && x.at).map(x => Date.parse(x.at)).sort((a, b) => b - a)[0]; return t ? new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : ''; }
function photoMeta(l, k) { const it = ((l.photo_check || {}).items || []).find(x => x.i === k && x.ok); return it ? ` · <i data-lucide="map-pin"></i> ${new Date(it.at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })}` : ''; }
// Derniers avis publics de l'annonceur (chargés à l'ouverture de la fiche)
async function loadReviews(l) {
  const sc = SCORES[l.id] || {};
  if (!sc.reviews) return;
  let d; try { d = await rpc('reviews_for', { p_listing: l.id }); } catch { return; }
  const box = $('#sReviews');
  if (!box || cur !== l || !d || !(d.items || []).length) return;
  box.innerHTML = `<h4 class="trust__sub">Avis des locataires ${stars(d.avg)} <small>${noteFr(d.avg)}/5 · ${d.count} avis</small></h4>
    <ul>${d.items.map(r => `<li>${stars(r.rating, 'stars stars--sm')}<p>${r.text ? esc(r.text) : '<em>Sans commentaire</em>'}</p><small>${esc(r.author)} · ${new Date(r.at).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })}</small></li>`).join('')}</ul>`;
  box.hidden = false;
}
function renderTrust(l) {
  const box = $('#sTrust'), rb = $('#sRules');
  if (isSeek(l)) { box.hidden = rb.hidden = true; return; }
  if (!l.user) {
    box.innerHTML = `<p class="trust__demo" id="trustTitle"><i data-lucide="shield-check"></i> Annonce d’exemple : les vérifications d’identité et de logement s’appliquent aux annonces des utilisateurs.</p>`;
  } else {
    const t = l.trust || {};
    const row = (ok, label, wait) => `<li class="${ok ? 'is-ok' : wait ? 'is-wait' : ''}"><i data-lucide="${ok ? 'circle-check' : wait ? 'clock-3' : 'circle-dashed'}"></i>${label}${wait && !ok ? ' <small>en cours</small>' : ''}</li>`;
    const sc = SCORES[l.id] || {}, score = sc.score ?? null;
    const tone = score == null ? '' : score >= 70 ? 'is-high' : score >= 40 ? 'is-mid' : 'is-low';
    const since = sc.since ? new Date(sc.since).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }) : '';
    box.innerHTML = `<div class="trust__head"><h3 class="info__h" id="trustTitle">Confiance</h3>${score != null ? `<span class="trust__score ${tone}">${score}<small>/100</small></span>` : ''}</div>
      ${vBadge(l) ? `<p class="trust__badge"><i data-lucide="badge-check"></i>${vBadge(l)}</p>` : ''}
      <p class="trust__lvl">Niveau de vérification ${t.level || 0} / 3</p>
      <ul class="trust__list">
        ${row(t.identity, 'Identité de l’annonceur vérifiée')}
        ${row(t.right === 'verified', l.kind === 'coloc' ? 'Droit d’accueillir un colocataire vérifié' : 'Titre de propriété ou mandat vérifié', t.right === 'pending')}
        ${row(t.housing, 'Logement vérifié par l’équipe Cohabitt')}
        ${(() => { const pc = l.photo_check; if (!pc || !pc.total) return row(false, 'Photos datées et localisées sur place'); const all = pc.verified >= pc.total;
          return row(all, all ? `Photos vérifiées : prises sur place${pcDate(pc) ? `, le ${pcDate(pc)}` : ''}` : `Photos vérifiées : ${pc.verified} sur ${pc.total}`); })()}
      </ul>
      ${since ? `<h4 class="trust__sub">Historique de l’annonceur</h4>
      <dl class="trust__stats">
        <div><dt>Membre depuis</dt><dd>${since}</dd></div>
        <div><dt>Annonces publiées</dt><dd>${sc.published || 0}</dd></div>
        <div><dt>Locations conclues</dt><dd>${sc.rented || 0}</dd></div>
        <div><dt>Taux d’annulation</dt><dd>${sc.cancel_rate == null ? '—' : `${sc.cancel_rate} %`}</dd></div>
        <div><dt>Note des locataires</dt><dd>${sc.reviews ? `${noteFr(sc.rating)}/5 <small>· ${sc.reviews} avis</small>` : '<small>Pas encore d’avis</small>'}</dd></div>
        <div><dt>Répond aux demandes</dt><dd>${sc.reply_hours == null ? '<small>Pas encore mesuré</small>' : sc.reply_hours < 1 ? 'en moins d’1 h' : sc.reply_hours < 48 ? `en ${Math.round(sc.reply_hours)} h` : `en ${Math.round(sc.reply_hours / 24)} j`}</dd></div>
      </dl>
      <div class="rv-list" id="sReviews" hidden></div>` : ''}
      <p class="trust__note">Aucune location ne peut être conclue sur Cohabitt avant ${l.kind === 'coloc' ? 'la vérification du droit d’occuper' : 'la vérification du titre ou du mandat et du logement'}. <a href="guide.html#score" target="_blank">Comment est calculé le score&nbsp;?</a></p>`;
  }
  box.hidden = false;
  if (l.user) loadReviews(l);
  const r = l.rules;
  if (l.kind === 'coloc' && r) {
    rb.innerHTML = `<h3 class="info__h" id="rulesTitle">Règles de cohabitation</h3>
      <dl class="rules__dl">
        <dt>Publiée par</dt><dd>${esc(OCCUPATION[l.occupation] || 'Un occupant du logement')}</dd>
        <dt>Part de loyer</dt><dd>${fmt(l.part || per(l))} FCFA / mois</dd>
        ${l.charges ? `<dt>Charges</dt><dd>${fmt(l.charges)} FCFA / mois</dd>` : ''}
        <dt>Caution</dt><dd>${l.caution ? `${l.caution} mois de part de loyer` : 'Aucune'}</dd>
        <dt>Espaces partagés</dt><dd>${(r.shared || []).map(k => SHARED[k]).filter(Boolean).join(', ') || 'À préciser avec l’occupant'}</dd>
        <dt>Départ</dt><dd>Préavis de ${r.preavis >= 60 ? '2 mois' : r.preavis >= 30 ? '1 mois' : '15 jours'}</dd>
      </dl>
      ${(r.rules || []).length ? `<ul class="rules__list">${r.rules.map(k => RULES[k] ? `<li><i data-lucide="check"></i>${RULES[k]}</li>` : '').join('')}</ul>` : ''}`;
    rb.hidden = false;
  } else rb.hidden = true;
}

/* ---------- Envoi de justificatifs (stockage privé, liens temporaires) ---------- */
async function sendVerification(kind, files, extra = {}) {
  const r = await fetch(VERIF_FN, { method: 'POST', headers: { apikey: SB_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'start', session: sid(), kind, files: files.map(f => ({ type: f.type })), ...extra }) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error || 'server'), { code: d.error || 'server' });
  for (let i = 0; i < files.length; i++) {
    const up = await fetch(d.uploads[i].url, { method: 'PUT', headers: { 'Content-Type': files[i].type }, body: files[i] });
    if (!up.ok) throw Object.assign(new Error('upload'), { code: 'upload' });
  }
  return d.id;
}
const VERIF_ERR = { already_verified: 'Votre identité est déjà vérifiée.', bad_file: 'Formats acceptés : photo (JPG, PNG, WebP) ou PDF.', too_many: 'Trop d’envois aujourd’hui, réessayez demain.', upload: 'Envoi d’un fichier impossible : vérifiez la connexion puis réessayez.', not_owner: 'Cette annonce n’est pas rattachée à votre compte.' };
const okFile = f => f && ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(f.type) && f.size <= 5 * 1024 * 1024;

/* ---------- Compte → Vérifications ---------- */
async function renderVerif() {
  const box = $('#tabVerif');
  if (!sid()) { box.innerHTML = '<p class="muted">Connectez-vous pour gérer vos vérifications.</p>'; return; }
  box.innerHTML = '<p class="muted">Chargement…</p>';
  let v;
  try { v = await rpc('verif_mine', { p_session: sid() }); } catch (e) { box.innerHTML = `<p class="form-msg is-error">${sbError(e)}</p>`; return; }
  const idState = v.identity;
  // Tuile d'envoi de fichier : toute la tuile est cliquable, le nom du fichier choisi s'y affiche
  const fileTile = (name, ico, label, hint) => `<label class="vf-file"><input type="file" name="${name}" accept="image/jpeg,image/png,image/webp,application/pdf">
    <span class="vf-file__ico"><i data-lucide="${ico}"></i></span><span class="vf-file__txt"><strong>${label}</strong><small data-hint="${esc(hint)}">${hint}</small></span></label>`;
  const CHIP = { verified: ['ok', 'Vérifié'], pending: ['wait', 'En cours'], todo: ['todo', 'À envoyer'], rejected: ['bad', 'À renvoyer'] };
  const chip = st => `<span class="vf-chip vf-chip--${CHIP[st][0]}">${CHIP[st][1]}</span>`;
  const dot = st => `<span class="vf-step__dot" aria-hidden="true">${st === 'verified' ? '<i data-lucide="check"></i>' : st === 'pending' ? '<i data-lucide="clock-3"></i>' : ''}</span>`;
  const step = (st, title, sub, form, open) => (st === 'verified' || st === 'pending')
    ? `<li class="vf-step is-${st}"><div class="vf-step__row">${dot(st)}<span class="vf-step__main"><strong>${title}</strong><small>${sub}</small></span>${chip(st)}</div></li>`
    : `<li class="vf-step is-${st}"><details${open ? ' open' : ''}><summary class="vf-step__row">${dot(st)}<span class="vf-step__main"><strong>${title}</strong><small>${sub}</small></span>${chip(st)}</summary>${form}</details></li>`;

  const steps = [];
  const idSt = idState === 'verified' ? 'verified' : idState === 'pending' ? 'pending' : idState === 'rejected' ? 'rejected' : 'todo';
  steps.push({ st: idSt, html: (open) => step(idSt, 'Pièce d’identité',
    idSt === 'verified' ? 'Vous pouvez réserver et conclure un accord' : idSt === 'pending' ? 'Reçue · vérification sous 24 h'
      : idSt === 'rejected' ? `Refusée${v.identity_note ? ` : ${esc(v.identity_note)}` : ''} · renvoyez-la` : idDeadline() ? (idDeadline() > Date.now() ? `À envoyer avant le ${jourMois(idDeadline())} pour garder vos annonces en ligne` : 'Nécessaire pour publier à nouveau') : 'Recto de la pièce et un selfie',
    `<form class="vf-form" data-verif="identity">
       <div class="vf-files">
         ${fileTile('front', 'id-card', 'Recto', 'CNI, passeport ou titre de séjour')}
         ${fileTile('back', 'id-card', 'Verso', 'Facultatif pour un passeport')}
         ${fileTile('selfie', 'scan-face', 'Selfie avec la pièce', 'Visage et pièce bien visibles')}
       </div>
       <p class="form-msg is-error" data-err></p>
       <button class="btn btn--dark btn--block" type="submit">Envoyer pour vérification</button>
     </form>`, open) });
  (v.listings || []).forEach(l => {
    const t = l.trust || {}, coloc = l.kind === 'coloc';
    const st = t.right === 'verified' ? 'verified' : t.right === 'pending' ? 'pending' : l.note ? 'rejected' : 'todo';
    steps.push({ st, html: (open) => step(st, esc(l.title),
      st === 'verified' ? `Logement certifié · niveau ${t.level || 0} / 3` : st === 'pending' ? 'Justificatif reçu · vérification sous 24 h'
        : st === 'rejected' ? `Refusé : ${esc(l.note)}` : coloc ? 'Votre droit d’accueillir un colocataire' : 'Titre de propriété ou mandat',
      `<form class="vf-form" data-verif="${coloc ? 'occupancy' : 'ownership'}" data-listing="${l.id}">
         <label class="field"><span>${coloc ? 'Votre situation' : 'Vous êtes'}</span><select name="declared">${coloc
           ? Object.entries(OCCUPATION).map(([k, t2]) => `<option value="${k}"${l.declared === k ? ' selected' : ''}>${t2}</option>`).join('')
           : [['proprietaire', 'Propriétaire'], ['mandataire', 'Agence ou intermédiaire mandaté']].map(([k, t2]) => `<option value="${k}"${l.declared === k ? ' selected' : ''}>${t2}</option>`).join('')}</select></label>
         <div class="vf-files">${fileTile('doc', 'house', coloc ? 'Justificatif' : 'Titre ou mandat', coloc ? 'Titre de propriété, ou bail + accord écrit du bailleur' : 'Attestation de propriété, ACD ou mandat signé')}</div>
         <p class="form-msg is-error" data-err></p>
         <button class="btn btn--dark btn--block" type="submit">Envoyer le justificatif</button>
       </form>`, open) });
  });
  const done = steps.filter(x => x.st === 'verified').length, total = steps.length;
  const firstTodo = steps.findIndex(x => x.st === 'todo' || x.st === 'rejected');
  const all = done === total;
  box.innerHTML = `<div class="vf">
      <div class="vf-sum${all ? ' is-done' : ''}">
        <span class="vf-sum__ico"><i data-lucide="${all ? 'badge-check' : 'shield-check'}"></i></span>
        <span class="vf-sum__txt"><strong>${all ? 'Compte certifié' : 'Certifiez votre compte'}</strong>
          <small>${all ? 'Vos annonces affichent le badge vérifié' : `${done} étape${done > 1 ? 's' : ''} validée${done > 1 ? 's' : ''} sur ${total}`}</small></span>
        <span class="vf-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${done}" aria-label="Progression de la certification"><i style="width:${Math.round(done / total * 100)}%"></i></span>
      </div>
      <ol class="vf-steps">${steps.map((x, i) => x.html(i === firstTodo)).join('')}</ol>
      <p class="vf-note"><i data-lucide="shield-check"></i> Documents privés : seuls les vérificateurs Cohabitt y ont accès, le temps de la vérification.</p>
    </div>`;
  $$('.vf-file input', box).forEach(inp => inp.addEventListener('change', () => {
    const tile = inp.closest('.vf-file'), small = $('small', tile), f = inp.files[0];
    tile.classList.toggle('is-set', !!f);
    small.textContent = f ? f.name : small.dataset.hint;
    $('.vf-file__ico', tile).innerHTML = `<i data-lucide="${f ? 'check' : 'upload'}"></i>`; icons();
  }));
  $$('form[data-verif]', box).forEach(f => f.addEventListener('submit', async e => {
    e.preventDefault();
    const kind = f.dataset.verif, err = $('[data-err]', f), btn = $('button[type=submit]', f);
    const files = kind === 'identity' ? [f.front.files[0], f.back.files[0], f.selfie.files[0]].filter(Boolean) : [f.doc.files[0]].filter(Boolean);
    if (kind === 'identity' && (!f.front.files[0] || !f.selfie.files[0])) { err.textContent = 'Ajoutez au moins le recto de la pièce et le selfie.'; return; }
    if (!files.length) { err.textContent = 'Ajoutez le justificatif.'; return; }
    if (!files.every(okFile)) { err.textContent = 'Chaque fichier : photo ou PDF, 5 Mo maximum.'; return; }
    btn.disabled = true; err.textContent = '';
    try {
      await sendVerification(kind, files, kind === 'identity' ? {} : { listing: f.dataset.listing, declared: { status: f.declared.value } });
      toast('Documents envoyés : vérification sous 24 h', 'badge-check');
      renderVerif(); loadListings().then(loadNotifs);
    } catch (x) { btn.disabled = false; err.textContent = VERIF_ERR[x.code] || sbError(x); }
  }));
  icons();
}

$('#tVerif').addEventListener('click', () => renderVerif());
function openAccountTab(tab) { if (!account()) return openSignup(); openAccount(); selectTab(tab); if (tab === 'tVerif') renderVerif(); }

/* ==========================================================
   Notifications (cloche), alertes de recherche et demandes de visite
   ========================================================== */
const ntDlg = $('#notifs');
let NOTIFS = { unread: 0, items: [] }, ALERTS = [];
const NT_ICON = { alert_match: 'search', search_reminder: 'search', listing_published: 'circle-check', listing_expiring: 'clock-3', listing_expired: 'clock-3',
  visit_request: 'calendar-clock', visit_confirmed: 'calendar-check', visit_proposed: 'calendar-clock', visit_declined: 'calendar-clock', visit_cancelled: 'calendar-clock',
  payment_ok: 'wallet', profile_todo: 'image-plus', payment_failed: 'circle-alert', listing_removed: 'flag', listing_unavailable: 'flag', verify_docs: 'shield-check' };
const NT_TONE = { verify_docs: 'warn', profile_todo: 'warn', payment_failed: 'bad', listing_removed: 'bad', listing_unavailable: 'bad', listing_expired: 'warn', listing_expiring: 'warn', visit_request: 'new', alert_match: 'new' };
const agoShort = t => { const m = Math.round((Date.now() - Date.parse(t)) / 60000); return m < 1 ? 'à l’instant' : m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} j`; };
async function loadNotifs() {
  if (!sid()) { $('#bellBtn').hidden = true; return; }
  try { NOTIFS = (await rpc('notif_list', { p_session: sid() })) || NOTIFS; } catch { return; }
  $('#bellBtn').hidden = false;
  const n = NOTIFS.unread || 0;
  $('#bellN').hidden = !n; $('#bellN').textContent = n > 9 ? '9+' : n;
  $('#bellBtn').setAttribute('aria-label', n ? `Notifications, ${n} non lue${n > 1 ? 's' : ''}` : 'Notifications');
  if (ntDlg.open) renderNotifs();
}
function renderNotifs() {
  const items = NOTIFS.items || [];
  $('#ntSum').textContent = NOTIFS.unread ? `${NOTIFS.unread} non lue${NOTIFS.unread > 1 ? 's' : ''}` : 'Tout est lu';
  $('#ntAll').hidden = !NOTIFS.unread;
  $('#ntList').innerHTML = items.length ? items.map(x => `<li class="${x.read ? '' : 'is-new'}"><button type="button" data-nt="${x.id}">
      <span class="nt__ico nt__ico--${NT_TONE[x.kind] || 'mute'}"><i data-lucide="${NT_ICON[x.kind] || 'bell'}"></i></span>
      <span class="nt__main"><strong>${esc(x.title)}</strong><small>${esc(x.body || '')}</small></span>
      <span class="nt__at">${agoShort(x.at)}</span></button></li>`).join('')
    : '<li class="nt__empty"><i data-lucide="bell"></i><span>Aucune notification pour l’instant. Créez une alerte pour être prévenu des nouvelles annonces.</span></li>';
  renderAlerts();
  icons();
}
function placeLabel(place) {
  if (!place) return 'Partout';
  const o = [...sQ.options].find(x => x.value === place);
  return (o ? o.textContent.trim() : place.slice(2)).replace(/^(à|a|en)\s+/i, '');
}
const budgetLabel = b => +b ? `${fmt(+b)} F max` : 'tout budget';
const kindLabel = k => ({ logement: 'Logements', recherche: 'Colocataires', all: 'Toutes les annonces' }[k] || 'Toutes les annonces');
function renderAlerts() {
  $('#alList').innerHTML = ALERTS.length ? ALERTS.map(a => `<li><span><strong>${esc(placeLabel(a.place))} · ${esc(budgetLabel(a.budget))}</strong><small>${esc(kindLabel(a.kindf))}</small></span>
      <span class="alerts__acts"><button type="button" class="alerts__go" data-al-go="${a.id}">Voir</button><button type="button" class="alerts__del" data-al-del="${a.id}" aria-label="Supprimer l’alerte"><i data-lucide="trash-2"></i></button></span></li>`).join('')
    : '<li class="muted alerts__none">Aucune alerte. Choisissez une commune et un budget, puis touchez « Être alerté ».</li>';
  $('#alAdd').hidden = ALERTS.length >= 5;
}
async function loadAlerts() { if (!sid()) return; try { ALERTS = (await rpc('alert_list', { p_session: sid() })) || []; } catch {} }
async function openNotifs() {
  if (!account()) return openSignup({ reason: 'Connectez-vous pour voir vos notifications.' });
  renderNotifs(); ntDlg.showModal();
  await Promise.all([loadNotifs(), loadAlerts()]); renderNotifs();
}
function applyAlert(a) {
  setVal(sQ, a.place || '', placeLabel(a.place));
  setVal(sB, String(a.budget || 0), budgetLabel(a.budget));
  kindF = a.kindf || 'all';
  $$('.kinds button').forEach(x => x.setAttribute('aria-checked', String(x.dataset.kind === kindF)));
  render();
  $('#annonces').scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth' });
}
async function saveAlert() {
  if (!account()) return openSignup({ reason: 'Créez votre compte gratuit pour être alerté des nouvelles annonces.', then: saveAlert });
  const place = sQ.value || '', budget = +sB.value || 0, kindf = kindF || 'all';
  const label = `${placeLabel(place)} · ${budgetLabel(budget)}`;
  try { ALERTS = await rpc('alert_save', { p_session: sid(), p_place: place, p_budget: budget, p_kindf: kindf, p_label: label }); }
  catch (e) { return toast(String(e.message || '').includes('too_many') ? 'Vous avez déjà 5 alertes : supprimez-en une pour en créer une autre.' : sbError(e), 'triangle-alert'); }
  toast(`Alerte créée : ${label}. Vous serez prévenu dans la cloche.`, 'bell');
  if (ntDlg.open) renderNotifs();
  loadNotifs();
}
$('#bellBtn').addEventListener('click', openNotifs);
$('#alertBtn')?.addEventListener('click', saveAlert);
$('#alAdd').addEventListener('click', () => { ntDlg.close(); saveAlert(); });
$('#ntAll').addEventListener('click', async () => {
  try { await rpc('notif_read', { p_session: sid() }); } catch {}
  (NOTIFS.items || []).forEach(x => { x.read = true; }); NOTIFS.unread = 0; renderNotifs(); loadNotifs();
});
ntDlg.addEventListener('click', async e => {
  if (e.target === ntDlg || e.target.closest('[data-close]')) return ntDlg.close();
  const del = e.target.closest('[data-al-del]');
  if (del) { try { ALERTS = await rpc('alert_delete', { p_session: sid(), p_id: del.dataset.alDel }); } catch {} renderNotifs(); return toast('Alerte supprimée'); }
  const go = e.target.closest('[data-al-go]');
  if (go) { const a = ALERTS.find(x => x.id === go.dataset.alGo); ntDlg.close(); if (a) applyAlert(a); return; }
  const b = e.target.closest('[data-nt]'); if (!b) return;
  const x = (NOTIFS.items || []).find(y => y.id === b.dataset.nt); if (!x) return;
  if (!x.read) { rpc('notif_read', { p_session: sid(), p_id: x.id }).catch(() => {}); x.read = true; NOTIFS.unread = Math.max(0, NOTIFS.unread - 1); loadNotifs(); }
  ntDlg.close();
  const link = x.link || '';
  if (link === 'account') return openAccount();
  if (link === 'account:todo') return openAccountTab('tMine');
  if (link === 'account:verif') return openAccountTab('tVerif');   // envoyer ses documents
  if (link.startsWith('search:')) { await loadAlerts(); const a = ALERTS.find(y => y.id === link.slice(7)); return a ? applyAlert(a) : null; }
  if (LISTINGS.some(l => l.id === link)) return openSheet(link);
  toast('Cette annonce n’est plus en ligne.', 'info');
});
setInterval(() => { if (!document.hidden && sid()) loadNotifs(); }, 60000);
// Lien reçu par WhatsApp ou notification du téléphone (…/?compte=verifications, …/?compte=profil) : ouvre Mon compte au bon endroit
const COMPTE = { verifications: ['tVerif', 'Connectez-vous pour envoyer vos documents de vérification.'], profil: ['tMine', 'Connectez-vous pour compléter votre annonce.'] };
{
  const [tab, reason] = COMPTE[new URLSearchParams(location.search).get('compte')] || [];
  if (tab) {
    history.replaceState(null, '', location.pathname + location.hash);
    const go = () => syncAccount().finally(() => openAccountTab(tab));
    setTimeout(() => { const d = document.querySelector('dialog[open]'); if (d) d.close(); account() ? go() : openSignup({ mode: 'login', reason, then: go }); }, 900);
  }
}
setTimeout(loadNotifs, 1200);

/* ---------- Fiche : demande de visite ---------- */
const slotTxt = t => new Date(t).toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
const VISIT_ERR = { not_unlocked: 'Débloquez d’abord le contact de l’annonceur.', bad_slot: 'Choisissez un créneau entre dans 1 heure et dans 30 jours.', already: 'Vous avez déjà une visite en cours pour cette annonce.',
  too_many: 'Trop de demandes aujourd’hui, réessayez demain.', bad_state: 'La situation a changé : affichage mis à jour.', own_listing: 'C’est votre annonce.' };
let visitView = null, visitFor = null;
function slotFields(prefix) {
  const d = new Date(), iso = x => x.toISOString().slice(0, 10);
  const max = new Date(Date.now() + 30 * 864e5);
  const hours = []; for (let h = 8; h <= 19; h++) for (const m of ['00', '30']) hours.push(`${String(h).padStart(2, '0')}:${m}`);
  return `<div class="visit__slot"><label class="field"><span>Jour</span><input type="date" name="${prefix}Day" min="${iso(d)}" max="${iso(max)}" required></label>
    <label class="field"><span>Heure</span><select name="${prefix}Hour">${hours.map(h => `<option${h === '10:00' ? ' selected' : ''}>${h}</option>`).join('')}</select></label></div>`;
}
const readSlot = (f, prefix) => { const d = f[`${prefix}Day`].value, h = f[`${prefix}Hour`].value; return d ? new Date(`${d}T${h}:00`) : null; };
async function loadVisit(l) {
  visitFor = l.id;
  try { visitView = await rpc('visit_mine', { p_session: sid(), p_listing: l.id }); } catch { visitView = null; }
  if (cur === l) renderVisit();
}
function renderVisit() {
  const l = cur, box = $('#sVisit');
  if (!l || isSeek(l) || !l.user || !account() || !sid()) { box.hidden = true; return; }
  if (visitFor !== l.id) { box.hidden = true; loadVisit(l); return; }
  const v = visitView;
  if (!v || !v.can) { box.hidden = true; return; }
  let html = '<h3 class="info__h" id="visitTitle">Visite</h3>';
  if (v.role === 'owner') {
    const items = v.items || [];
    html += items.length ? `<ul class="visit__reqs">${items.map(x => `<li>
        <div class="visit__who"><strong>${esc(x.visitor || 'Un visiteur')}</strong>${x.verified ? '<span class="visit__ok"><i data-lucide="badge-check"></i> Identité vérifiée</span>' : ''}</div>
        <p class="visit__when">${x.state === 'confirmed' ? 'Confirmée · ' : x.state === 'proposed' ? 'Vous avez proposé · ' : 'Demande · '}<strong>${slotTxt(x.state === 'proposed' ? x.proposed : x.slot)}</strong></p>
        ${x.message ? `<p class="visit__msg">« ${esc(x.message)} »</p>` : ''}
        ${x.state === 'requested' ? `<div class="visit__acts"><button class="btn btn--dark btn--sm" type="button" data-visit="confirm" data-id="${x.id}">Confirmer</button><button class="btn btn--ghost btn--sm" type="button" data-visit-other="${x.id}">Autre créneau</button><button class="visit__link" type="button" data-visit="decline" data-id="${x.id}">Refuser</button></div>` : ''}
        ${x.state === 'proposed' ? '<p class="visit__wait"><i data-lucide="clock-3"></i> En attente de la réponse du visiteur.</p>' : ''}
        ${x.state === 'confirmed' ? `<button class="visit__link" type="button" data-visit="decline" data-id="${x.id}">Annuler la visite</button>` : ''}
        <form class="visit__other" data-other-form="${x.id}" hidden>${slotFields('o')}<button class="btn btn--dark btn--sm" type="submit">Proposer ce créneau</button></form>
      </li>`).join('')}</ul>` : '<p class="visit__text">Aucune demande de visite pour l’instant. Les personnes qui ont débloqué votre contact peuvent en envoyer une ici.</p>';
  } else {
    const m = v.mine, open = m && ['requested', 'proposed', 'confirmed'].includes(m.state) && Date.parse(m.proposed || m.slot) > Date.now() - 2 * 36e5;
    if (open && m.state === 'requested') html += `<p class="visit__text">Demande envoyée pour le <strong>${slotTxt(m.slot)}</strong>. Vous serez prévenu dans la cloche dès que l’annonceur répond.</p><button class="visit__link" type="button" data-visit="cancel" data-id="${m.id}">Annuler la demande</button>`;
    else if (open && m.state === 'proposed') html += `<p class="visit__text">L’annonceur propose le <strong>${slotTxt(m.proposed)}</strong>.</p><div class="visit__acts"><button class="btn btn--dark btn--sm" type="button" data-visit="accept" data-id="${m.id}">Accepter ce créneau</button><button class="visit__link" type="button" data-visit="cancel" data-id="${m.id}">Annuler</button></div>`;
    else if (open && m.state === 'confirmed') html += `<p class="visit__done"><i data-lucide="calendar-check"></i> Visite confirmée le <strong>${slotTxt(m.slot)}</strong>.</p><p class="visit__note">Ne versez aucune somme avant d’avoir visité.</p><button class="visit__link" type="button" data-visit="cancel" data-id="${m.id}">Annuler la visite</button>`;
    else html += `${m && m.state === 'declined' ? '<p class="visit__note">L’annonceur ne pouvait pas à ce créneau : proposez-en un autre.</p>' : ''}
      <form class="visit__form" id="visitForm"><p class="visit__text">Choisissez un créneau : l’annonceur confirme ou en propose un autre.</p>${slotFields('v')}
        <label class="field"><span>Message <small>(facultatif)</small></span><input name="vMsg" maxlength="300" placeholder="Je peux aussi le samedi matin…"></label>
        <p class="form-msg is-error" data-err></p><button class="btn btn--dark btn--sm" type="submit"><i data-lucide="calendar-clock"></i> Demander une visite</button></form>`;
  }
  box.innerHTML = html; box.hidden = false; icons();
}
$('#sVisit').addEventListener('click', async e => {
  const other = e.target.closest('[data-visit-other]');
  if (other) { const f = $(`[data-other-form="${other.dataset.visitOther}"]`); f.hidden = !f.hidden; return; }
  const b = e.target.closest('[data-visit]'); if (!b) return;
  b.disabled = true;
  try { visitView = await rpc('visit_respond', { p_session: sid(), p_visit: b.dataset.id, p_action: b.dataset.visit }); }
  catch (x) { b.disabled = false; toast(VISIT_ERR[String(x.message || '').split(':')[0]] || sbError(x), 'triangle-alert'); return loadVisit(cur); }
  toast({ confirm: 'Visite confirmée : le visiteur est prévenu', decline: 'Réponse envoyée', accept: 'Visite confirmée : l’annonceur est prévenu', cancel: 'Visite annulée' }[b.dataset.visit] || 'C’est noté', 'calendar-check');
  renderVisit(); loadNotifs();
});
$('#sVisit').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, err = $('[data-err]', f), btn = $('button[type=submit]', f);
  if (f.matches('[data-other-form]')) {
    const s = readSlot(f, 'o'); if (!s) return toast('Choisissez un jour.', 'triangle-alert');
    btn.disabled = true;
    try { visitView = await rpc('visit_respond', { p_session: sid(), p_visit: f.dataset.otherForm, p_action: 'propose', p_slot: s.toISOString() }); }
    catch (x) { btn.disabled = false; return toast(VISIT_ERR[String(x.message || '').split(':')[0]] || sbError(x), 'triangle-alert'); }
    toast('Nouveau créneau proposé', 'calendar-clock'); return renderVisit();
  }
  const s = readSlot(f, 'v');
  if (!s) { err.textContent = 'Choisissez le jour de la visite.'; return; }
  btn.disabled = true; err.textContent = '';
  try { visitView = await rpc('visit_request', { p_session: sid(), p_listing: cur.id, p_slot: s.toISOString(), p_message: f.vMsg.value }); }
  catch (x) { btn.disabled = false; err.textContent = VISIT_ERR[String(x.message || '').split(':')[0]] || sbError(x); return; }
  toast('Demande de visite envoyée à l’annonceur', 'calendar-check'); renderVisit();
});


/* ---------- Annonce à compléter (recherche de colocataires) : photo et pièce d'identité ----------
   Ce qui manque est calculé par le serveur (compte.todo) ; null dès que la photo est ajoutée et la pièce envoyée. */
const STANDALONE = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const todoOf = () => (account() || {}).todo || null;
const pushReady = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
function todoCard(t) {
  const by = idDeadline(), refused = account().idStatus === 'rejected';
  const line = (done, ic, title, small, act) => `<li class="${done ? 'is-done' : ''}"><i data-lucide="${done ? 'check' : ic}"></i><span><strong>${title}</strong><small>${small}</small></span>${done ? '' : act}</li>`;
  return `<section class="todo" aria-labelledby="todoH"><h3 class="todo__h" id="todoH">Complétez votre annonce</h3><ul class="todo__list">
    ${line(!t.photo, 'image-plus', 'Votre photo', t.photo ? `Pour « ${esc(t.title)} »` : 'Ajoutée', `<label class="btn btn--dark btn--sm todo__file">Ajouter<input type="file" accept="image/*" class="sr-only" data-todo-photo="${esc(t.photo || '')}"></label>`)}
    ${line(!t.docs, 'shield-check', 'Votre pièce d’identité', !t.docs ? 'Envoyée' : refused ? 'Refusée : renvoyez-en une' : by ? `Avant le ${jourMois(by)}, sinon vos annonces sont supprimées` : 'Pour confirmer votre compte', '<button type="button" class="btn btn--dark btn--sm" data-goto-verif>Envoyer</button>')}
    </ul>${pushReady() && Notification.permission === 'default' ? '<button type="button" class="todo__push" data-push-on><i data-lucide="bell"></i> Me le rappeler sur ce téléphone</button>' : ''}</section>`;
}
async function addPhoto(input) {
  const file = input.files[0], id = input.dataset.todoPhoto, label = input.closest('label');
  input.value = '';
  if (!file || !id || label.classList.contains('is-loading')) return;
  if (!isImage(file)) return toast('Ce fichier n’est pas une image.', 'image-off');
  if (file.size > MAX_MB * 1048576) return toast(`Photo trop lourde (${MAX_MB} Mo maximum).`, 'image-off');
  label.classList.add('is-loading'); input.disabled = true;
  try {
    const proof = await photoProof(file, false).catch(() => null), r = await shrink(file).catch(() => null);
    if (!r) { toast('Format non reconnu : essayez une photo JPG.', 'image-off'); return; }
    const dup = r.hash ? await rpc('photo_dupes', { p_session: sid(), p_hashes: [r.hash] }).catch(() => []) : [];
    if (dup && dup.length) { toast('Cette photo figure déjà dans l’annonce d’une autre personne.', 'triangle-alert'); return; }
    const folder = `${id}-${Math.random().toString(36).slice(2, 8).padEnd(6, '0')}`;
    await Promise.all([uploadPhoto(`${folder}/0.jpg`, r.blob), uploadPhoto(`${folder}/t0.jpg`, r.thumb)]);
    const l = LISTINGS.find(x => x.id === id);
    const res = await rpc('listing_add_photo', { p_session: sid(), p_listing: id, p_folder: folder, p_room: l && l.kind === 'coloc' ? 'Logement' : null });
    if (l) l.photos = res.photos;
    store.set('mc_account', { ...account(), todo: res.todo });
    if (r.hash) {
      const pc = await rpc('photo_proofs_submit', { p_session: sid(), p_listing: id, p_proofs: [{ idx: 0, hash: r.hash, source: proof?.source || null, taken_at: proof?.at ? new Date(proof.at).toISOString() : null, lat: proof?.lat ?? null, lng: proof?.lng ?? null, accuracy: null, km: null }] }).catch(() => null);
      if (pc && l) l.photo_check = pc.check;
    }
    render(); loadNotifs();
    toast(res.todo?.photo ? 'Photo ajoutée. Une autre de vos annonces n’en a pas encore.' : res.todo ? 'Photo ajoutée. Il reste votre pièce d’identité à envoyer.' : 'Photo ajoutée : votre annonce est complète.', 'circle-check');
  } catch (e) { toast(sbError(e), 'circle-alert'); }
  finally { if (accDlg.open && account()) renderAccount(); }
}
// Abonnement de ce téléphone aux rappels ; ask = demander l'autorisation (toujours après un geste de la personne)
async function pushOn(ask) {
  if (!pushReady() || !sid()) return false;
  try {
    const perm = ask && Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
    if (perm !== 'granted') { if (ask) { toast('Rappels non activés. Vous les retrouverez dans la cloche.', 'bell'); if (accDlg.open) renderAccount(); } return false; }
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      const { publicKey } = await sbFetch('/functions/v1/push-notify');
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(atob(publicKey.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)) });
    }
    const j = sub.toJSON();
    await rpc('push_save', { p_session: sid(), p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth });
    if (ask) { toast('Rappels activés sur ce téléphone', 'bell'); if (accDlg.open) renderAccount(); }
    return true;
  } catch (e) { if (ask) toast('Rappels indisponibles sur cet appareil pour le moment.', 'bell'); return false; }
}
// Déconnexion : ce téléphone ne reçoit plus les rappels du compte
async function pushOff(s) {
  try {
    const reg = pushReady() && await navigator.serviceWorker.getRegistration(), sub = reg && await reg.pushManager.getSubscription();
    if (sub) { await rpc('push_drop', { p_session: s, p_endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe(); }
  } catch {}
}
// Application installée : petit rappel à l'écran, une fois par jour au plus, tant qu'il manque quelque chose
const tpBox = $('#todoPop'), TODO_EVERY = 24 * 60 * 60 * 1000;
function todoPop(show) {
  if (show) {
    const t = todoOf();
    $('#tpTitle').textContent = t.photo && t.docs ? 'Votre annonce est incomplète' : t.photo ? 'Il manque votre photo' : 'Confirmez votre compte';
    $('#tpMsg').textContent = t.photo && t.docs ? 'Ajoutez votre photo et votre pièce d’identité' : t.photo ? 'Ajoutez-la à votre annonce' : 'Envoyez votre pièce d’identité';
    tpBox.hidden = false; void tpBox.offsetWidth; tpBox.classList.add('is-in');
  } else {
    tpBox.classList.remove('is-in');
    setTimeout(() => { if (!tpBox.classList.contains('is-in')) tpBox.hidden = true; }, 450);
  }
}
function todoAuto() {
  if (!STANDALONE || document.hidden || !todoOf() || document.querySelector('dialog[open]') || document.body.classList.contains('menu-open')) return;
  if (Date.now() - store.get('mc_todo_at', 0) < TODO_EVERY) return;
  store.set('mc_todo_at', Date.now());
  todoPop(true);
}
$('#tpClose').addEventListener('click', () => todoPop(false));
$('#tpGo').addEventListener('click', () => {
  todoPop(false);
  if (pushReady() && Notification.permission === 'default') pushOn(true);
  openAccountTab('tMine');
});
setTimeout(() => { if (sid() && pushReady() && Notification.permission === 'granted') pushOn(false); }, 5000);
setInterval(todoAuto, 15000);   // dès que l'écran est libre

/* ---------- Application installable (PWA Android et iOS) ---------- */
if ('serviceWorker' in navigator && window.isSecureContext && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
  addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
(() => {
  const btn = $('#installBtn'), dlg = $('#installDlg');
  if (!btn) return;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  let deferred = null;
  if (STANDALONE) return;
  if (ios) btn.hidden = false;                                     // iPhone / iPad : instructions « Sur l'écran d'accueil »
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; btn.hidden = false; });   // Android, Chrome, Edge
  addEventListener('appinstalled', () => { btn.hidden = true; deferred = null; toast('Cohabitt est installée sur votre appareil', 'circle-check'); });
  btn.addEventListener('click', async () => {
    if (document.body.classList.contains('menu-open') && typeof setMenu === 'function') setMenu(false);
    if (deferred) { deferred.prompt(); const r = await deferred.userChoice.catch(() => null); deferred = null; if (r && r.outcome === 'accepted') btn.hidden = true; return; }
    if (dlg) { icons(); dlg.showModal(); }
  });
})();
