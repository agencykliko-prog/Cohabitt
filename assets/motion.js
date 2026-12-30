/* Cohabitt — animations du site et du centre de contrôle (GSAP 3.12.5, hébergé sur le site).
   Principe : des mouvements courts, doux et lisibles. Rien ne bloque la saisie ; tout s'arrête
   si la personne a choisi « réduire les animations » dans son appareil. */
(function () {
  const g = window.gsap;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Sans GSAP (ou animations réduites) : les fonctions existent mais exécutent directement
  const NOOP = { on: false, swap: (el, paint) => paint(), cardsIn() {}, pill() {}, shake() {}, celebrate() {}, view() {}, toTop() { scrollTo(0, 0); }, pop() {}, flip(el, change) { change(); } };
  if (!g || reduce) { window.MOTION = NOOP; return; }
  if (window.ScrollToPlugin) g.registerPlugin(window.ScrollToPlugin);
  document.documentElement.classList.add('has-gsap');
  g.defaults({ ease: 'power3.out', duration: .5 });

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const visible = el => el && el.offsetParent !== null;
  const M = { on: true };

  /* ---------- Retour en haut / logo : remontée douce, puis le logo fait un petit saut ---------- */
  M.toTop = () => {
    const logo = $('.nav__logo img, .nf__logo img');
    const hop = () => logo && g.timeline()
      .to(logo, { y: -7, scaleY: 1.06, duration: .18, ease: 'power2.out' })
      .to(logo, { y: 0, scaleY: .94, duration: .16, ease: 'power2.in' })
      .to(logo, { scaleY: 1, duration: .5, ease: 'elastic.out(1, .4)' });
    const y = scrollY;
    if (y < 4) { hop(); return; }
    g.to(window, { scrollTo: { y: 0, autoKill: true }, duration: Math.min(1.3, .55 + y / 5000), ease: 'power3.inOut', onComplete: hop });
  };
  document.addEventListener('click', e => {
    // Liens internes (#annonces…) : défilement doux par GSAP (le défilement CSS est coupé pour ne pas se battre avec lui)
    const link = e.target.closest('a[href^="#"]:not([href="#"]):not([href="#top"])');
    if (link && !e.defaultPrevented && !link.closest('dialog')) {
      const target = document.getElementById(decodeURIComponent(link.getAttribute('href').slice(1)));
      if (target) {
        e.preventDefault();
        g.to(window, { scrollTo: { y: target, offsetY: 84, autoKill: true }, duration: .9, ease: 'power3.inOut' });
        history.replaceState(null, '', link.getAttribute('href'));
        return;
      }
    }
    const a = e.target.closest('a[href="#top"], [data-top]');
    if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey) return;
    e.preventDefault();
    if (document.body.classList.contains('menu-open') && typeof window.setMenu === 'function') window.setMenu(false);
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    const ico = a.querySelector('svg');
    if (ico) g.fromTo(ico, { y: 0 }, { keyframes: [{ y: -10, opacity: 0, duration: .22, ease: 'power2.in' }, { y: 10, duration: 0 }, { y: 0, opacity: 1, duration: .35, ease: 'back.out(2)' }] });
    M.toTop();
  });

  /* ---------- Annonces : sortie rapide, puis entrée en cascade ---------- */
  let swapId = 0;
  M.swap = (el, paint) => {
    const id = ++swapId;
    const old = [...el.children].filter(visible).slice(0, 12);
    if (!old.length) { paint(); return; }
    g.killTweensOf(old);
    let done = false;
    const go = () => { if (done || id !== swapId) return; done = true; paint(); };
    g.to(old, { opacity: 0, y: -10, scale: .97, duration: .18, ease: 'power2.in', stagger: { amount: .08 }, onComplete: go });
    setTimeout(go, 450);   // filet de sécurité : la liste se met à jour même si l'onglet ne dessine pas
  };
  M.cardsIn = (el) => {
    const cards = [...el.children];
    const first = cards.slice(0, 9), rest = cards.slice(9);
    g.set(rest, { clearProps: 'all' });
    g.fromTo(first, { opacity: 0, y: 28, scale: .96, rotation: i => (i % 2 ? .8 : -.8) },
      { opacity: 1, y: 0, scale: 1, rotation: 0, duration: .65, ease: 'back.out(1.35)', stagger: .055, clearProps: 'transform,opacity' });
  };

  /* ---------- Sélecteurs « Tout / Logements / Colocataires » et tri : pastille qui glisse ---------- */
  const pills = new Map();
  M.pill = (group, instant) => {
    if (!group) return;
    let p = pills.get(group);
    if (!p) {
      p = document.createElement('span');
      p.className = 'seg-pill'; p.setAttribute('aria-hidden', 'true');
      group.prepend(p); pills.set(group, p);
      group.classList.add('has-pill');
      new ResizeObserver(() => M.pill(group, true)).observe(group);
      instant = true;
    }
    const on = group.querySelector('[aria-checked="true"]');
    if (!on || !on.offsetWidth) { g.set(p, { opacity: 0 }); p._on = null; return; }
    const to = { x: on.offsetLeft, y: on.offsetTop, width: on.offsetWidth, height: on.offsetHeight, opacity: 1 };
    if (instant || p._on === on) { p._on = on; g.set(p, to); return; }
    p._on = on;
    g.to(p, { ...to, duration: .5, ease: 'power3.out' });
    g.fromTo(p, { scaleY: .82 }, { scaleY: 1, duration: .55, ease: 'elastic.out(1, .5)' });
  };

  /* ---------- Menu (burger) : le cercle s'ouvre depuis le bouton, les liens montent en vague ---------- */
  let menuTl = null;
  M.menu = (menu, open) => {
    if (!menu) return;
    if (menuTl) menuTl.kill();
    const body = document.body;
    const links = $$('.menu__nav a', menu);
    const side = $$('.menu__side > *', menu).filter(el => !el.hidden);
    const foot = $$('.menu__foot', menu);
    const burger = $('.burger');
    if (burger) g.fromTo(burger, { scale: .82 }, { scale: 1, duration: .6, ease: 'elastic.out(1, .45)', clearProps: 'scale,transform' });
    if (open) {
      body.classList.remove('menu-closing');
      menuTl = g.timeline()
        .fromTo(menu, { '--mr': '0%' }, { '--mr': '150%', duration: .8, ease: 'expo.inOut' })
        .fromTo(links, { opacity: 0, y: 46, rotation: 3, transformOrigin: '0% 100%' },
          { opacity: 1, y: 0, rotation: 0, duration: .7, ease: 'back.out(1.5)', stagger: .07 }, .22)
        .fromTo(side, { opacity: 0, x: 36, scale: .96 }, { opacity: 1, x: 0, scale: 1, duration: .6, stagger: .08 }, .36)
        .fromTo(foot, { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: .5 }, .5);
    } else {
      body.classList.add('menu-closing');
      menuTl = g.timeline({ onComplete: () => { body.classList.remove('menu-closing'); g.set([...links, ...side, ...foot], { clearProps: 'opacity,transform' }); } })
        .to([...links, ...side, ...foot], { opacity: 0, y: -14, duration: .2, ease: 'power2.in', stagger: .025 })
        .to(menu, { '--mr': '0%', duration: .5, ease: 'power3.inOut' }, .12);
    }
  };

  /* ---------- Fenêtres : entrée qui « pose » la carte, contenu en cascade ---------- */
  const VARS = ['--gx', '--gy', '--gs', '--gr', 'opacity'];
  const reset = d => VARS.forEach(v => d.style.removeProperty(v));
  M.dialogIn = d => {
    if (d.classList.contains('signup')) return signupIn(d);
    const isDrawer = d.classList.contains('drawer') || d.classList.contains('cc-panel');
    g.killTweensOf(d);
    if (isDrawer) g.fromTo(d, { '--gx': '100%' }, { '--gx': '0%', duration: .55, ease: 'power4.out', onComplete: () => reset(d) });
    else g.fromTo(d, { opacity: 0, '--gy': '46px', '--gs': .95 }, { opacity: 1, '--gy': '0px', '--gs': 1, duration: .55, ease: 'back.out(1.5)', onComplete: () => reset(d) });
    const body = d.querySelector('.modal__body, .sheet__body, .drawer__body, .cc-panel__body, .otp__boxes');
    const kids = body ? [...body.children].filter(visible).slice(0, 8) : [];
    if (kids.length) g.from(kids, { opacity: 0, y: 14, duration: .45, delay: .12, stagger: .045, clearProps: 'transform,opacity' });
    if (d.id === 'otp') otpIn(d);
  };
  const native = HTMLDialogElement.prototype.showModal;
  HTMLDialogElement.prototype.showModal = function () {
    native.call(this);
    try { M.dialogIn(this); } catch (_) { /* une animation ne doit jamais empêcher la fenêtre de s'ouvrir */ }
  };

  /* ---------- Inscription : la petite maison se construit, la porte s'ouvre, le formulaire arrive ---------- */
  function signupIn(d) {
    const house = d.querySelector('.su-house');
    const tl = g.timeline();
    g.killTweensOf(d);
    tl.fromTo(d, { opacity: 0, '--gy': '60px', '--gs': .9, '--gr': '-1.5deg' }, { opacity: 1, '--gy': '0px', '--gs': 1, '--gr': '0deg', duration: .7, ease: 'back.out(1.6)', onComplete: () => reset(d) });
    if (house) {
      const [body, roof, door, win, spark] = ['.h-body', '.h-roof', '.h-door', '.h-win', '.h-spark'].map(s => house.querySelector(s));
      tl.fromTo(body, { scaleY: 0, transformOrigin: '50% 100%' }, { scaleY: 1, duration: .4, ease: 'back.out(2)' }, .15)
        .fromTo(roof, { y: -30, opacity: 0 }, { y: 0, opacity: 1, duration: .45, ease: 'bounce.out' }, .3)
        .fromTo(win, { scale: 0, transformOrigin: '50% 50%' }, { scale: 1, duration: .35, ease: 'back.out(3)' }, .55)
        .fromTo(door, { scaleX: 1, transformOrigin: '0% 50%' }, { scaleX: .25, duration: .35, ease: 'power2.inOut', yoyo: true, repeat: 1 }, .7)
        .fromTo(spark, { scale: 0, rotation: -90, opacity: 0, transformOrigin: '50% 50%' }, { scale: 1, rotation: 0, opacity: 1, duration: .5, ease: 'back.out(3)' }, .8);
    }
    const kids = [d.querySelector('.modal__title'), ...$$('.su-body > *', d), ...$$('.su-foot > *', d)].filter(visible);
    tl.from(kids, { opacity: 0, x: -18, duration: .45, stagger: .06, clearProps: 'transform,opacity' }, .25);
  }
  // Passage « Créer mon compte » ↔ « Me connecter » : le titre bascule, les champs se réordonnent
  M.flip = (scope, change) => {
    const title = scope.querySelector('.modal__title');
    const house = scope.querySelector('.su-house');
    let done = false;
    setTimeout(() => { if (!done) { done = true; change(); g.set(title, { clearProps: 'all' }); } }, 400);
    g.to(title, { rotationX: 90, opacity: 0, duration: .16, ease: 'power2.in', onComplete: () => {
      if (done) return; done = true;
      change();
      g.fromTo(title, { rotationX: -90, opacity: 0 }, { rotationX: 0, opacity: 1, duration: .4, ease: 'back.out(2)', clearProps: 'transform,opacity' });
      g.from($$('.su-body > *, .su-foot > *', scope).filter(visible), { opacity: 0, y: 10, duration: .35, stagger: .04, clearProps: 'transform,opacity' });
    } });
    if (house) g.fromTo(house, { rotation: 0 }, { keyframes: [{ rotation: -8, duration: .12 }, { rotation: 6, duration: .12 }, { rotation: 0, duration: .4, ease: 'elastic.out(1, .4)' }] });
  };

  /* ---------- Code de confirmation : les cases tombent une à une, le code se révèle lettre par lettre ---------- */
  function otpIn(d) {
    g.from($$('.otp__boxes input', d), { y: -24, opacity: 0, rotation: () => g.utils.random(-12, 12), duration: .55, ease: 'bounce.out', stagger: .06, delay: .2, clearProps: 'transform,opacity' });
    const code = d.querySelector('#otpDemoCode');
    if (code && code.textContent && !code.querySelector('span')) {
      const txt = code.textContent;
      code.setAttribute('aria-label', txt);
      code.innerHTML = [...txt].map(c => `<span aria-hidden="true" style="display:inline-block">${c}</span>`).join('');
      g.from(code.children, { rotationX: -90, opacity: 0, y: 8, duration: .45, ease: 'back.out(2)', stagger: .07, delay: .35 });
    }
  }
  M.shake = el => el && g.fromTo(el, { x: 0 }, { keyframes: { x: [0, -10, 9, -6, 4, 0] }, duration: .45, ease: 'power1.inOut', clearProps: 'transform' });

  /* ---------- Bienvenue : confettis qui jaillissent du bouton du compte ---------- */
  M.celebrate = origin => {
    const r = origin && origin.offsetWidth ? origin.getBoundingClientRect() : { left: innerWidth / 2, top: innerHeight / 3, width: 0, height: 0 };
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const colors = ['#C9E07A', '#FFD66B', '#BFE3DF', '#1F3D2B', '#FFC9A8', '#FF7A45'];
    const layer = document.createElement('div');
    layer.className = 'burst'; layer.setAttribute('aria-hidden', 'true');
    document.body.appendChild(layer);
    for (let i = 0; i < 36; i++) {
      const p = document.createElement('i');
      p.style.background = colors[i % colors.length];
      if (i % 3 === 0) p.style.borderRadius = '50%';
      if (i % 3 === 1) { p.style.width = '5px'; p.style.height = '13px'; }
      layer.appendChild(p);
      const a = g.utils.random(Math.PI * .1, Math.PI * .9), v = g.utils.random(110, 260);
      g.set(p, { x: cx, y: cy });
      g.timeline()
        .to(p, { x: cx + Math.cos(a) * v * (i % 2 ? 1 : -1), duration: 1.3, ease: 'power2.out' }, 0)
        .to(p, { y: cy + Math.sin(a) * v * .35 + 10, duration: .45, ease: 'power2.out' }, 0)
        .to(p, { y: `+=${g.utils.random(160, 320)}`, duration: .85, ease: 'power1.in' }, .45)
        .to(p, { rotation: g.utils.random(-540, 540), duration: 1.3, ease: 'none' }, 0)
        .to(p, { opacity: 0, duration: .3 }, 1);
    }
    setTimeout(() => layer.remove(), 1600);
    if (origin) M.pop(origin);
  };
  M.pop = el => el && g.fromTo(el, { scale: .6 }, { scale: 1, duration: .8, ease: 'elastic.out(1.1, .35)', clearProps: 'transform' });

  /* ---------- Centre de contrôle : chaque rubrique arrive en douceur ---------- */
  // Chiffre qui défile de 0 à sa valeur (le texte final reste exactement celui affiché par le centre)
  const countUp = (el, delay = 0) => {
    const txt = el.textContent, n = parseInt(txt.replace(/[^\d]/g, ''), 10);
    if (!n || /[^\d\s\u202f\u00a0]/.test(txt.trim())) return;
    const o = { v: 0 };
    g.to(o, { v: n, duration: Math.min(1.4, .6 + String(n).length * .08), delay, ease: 'power2.out',
      onUpdate: () => { el.textContent = Math.round(o.v).toLocaleString('fr-FR'); }, onComplete: () => { el.textContent = txt; } });
  };
  M.view = el => {
    if (!el) return;
    const grid = el.querySelector(':scope > .bd');
    const blocks = [...(grid || el).children].filter(visible).slice(0, 10);
    g.fromTo(blocks, { opacity: 0, y: 18 }, { opacity: 1, y: 0, duration: .5, stagger: .06, clearProps: 'transform,opacity' });
    const title = $('#title');
    if (title) g.fromTo(title, { opacity: 0, x: -10 }, { opacity: 1, x: 0, duration: .45, clearProps: 'transform,opacity' });
    // Chiffres clés : chiffre d'affaires, ventes, encaissé, courbe
    $$('.fin-card__value > span:first-child, .flow__value', el).forEach((n, i) => {
      const t = n.classList.contains('flow__value') ? n.firstChild : n;
      if (t && t.nodeType === 3) { const span = document.createElement('span'); span.textContent = t.textContent; t.replaceWith(span); countUp(span, .15 + i * .08); }
      else if (t) countUp(t, .15 + i * .08);
    });
    // Graphique : les barres poussent depuis l'axe, l'une après l'autre
    const bars = $$('.ch-bar', el);
    if (bars.length) g.from(bars, { scaleY: 0, transformOrigin: '50% 100%', duration: .7, ease: 'power3.out', stagger: { amount: .45 }, delay: .2, clearProps: 'transform' });
    // Courbes : le trait se dessine de gauche à droite, puis la teinte apparaît
    const lines = $$('.ch-line', el);
    if (lines.length) {
      g.fromTo(lines, { strokeDasharray: '1 1', strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: 1.1, ease: 'power2.inOut', delay: .2, clearProps: 'strokeDasharray,strokeDashoffset' });
      g.from($$('.ch-area, .ch-peak, .ch-top', el), { opacity: 0, duration: .5, delay: 1, clearProps: 'opacity' });
    }
    // Jauges et lignes des tableaux
    const gauges = $$('.stat-bar > span', el);
    if (gauges.length) g.from(gauges, { width: 0, duration: .8, ease: 'power3.out', stagger: .04, delay: .25 });
    const rows = $$('tbody tr', el).filter(visible).slice(0, 14);
    if (rows.length) g.from(rows, { opacity: 0, y: 10, duration: .4, stagger: .035, delay: .15, clearProps: 'transform,opacity' });
  };
  // Menu du centre de contrôle sur téléphone : les rubriques tombent en cascade
  M.ccMenu = (side, open) => {
    if (!side || !open) return;
    const items = $$('.cc-nav a, .cc-side__foot > *', side).filter(visible);
    g.fromTo(items, { opacity: 0, y: -12 }, { opacity: 1, y: 0, duration: .4, ease: 'power3.out', stagger: .035, clearProps: 'transform,opacity' });
    const btn = $('#ccBurger');
    if (btn) g.fromTo(btn, { rotation: -90, scale: .8 }, { rotation: 0, scale: 1, duration: .5, ease: 'back.out(2)', clearProps: 'transform' });
  };
  // Arrivée dans le centre de contrôle : barre latérale et en-tête
  function ccIntro() {
    const side = $('.cc-side');
    if (!side) return;
    const desktop = matchMedia('(min-width: 861px)').matches;
    if (desktop) {
      g.from(side, { x: -24, opacity: 0, duration: .6, ease: 'power3.out', clearProps: 'transform,opacity' });
      g.from($$('.cc-side__logo, .cc-nav > *, .cc-side__foot > *', side).filter(visible), { opacity: 0, x: -14, duration: .45, stagger: .03, delay: .15, clearProps: 'transform,opacity' });
    } else {
      g.from(side, { y: -16, opacity: 0, duration: .5, clearProps: 'transform,opacity' });
    }
    g.from($$('.cc-top__text > *, .cc-top__stats > *, .cc-tools > *').filter(visible), { opacity: 0, y: -10, duration: .5, stagger: .06, delay: .1, clearProps: 'transform,opacity' });
  }

  /* ---------- Page : entrée de l'en-tête, puis apparition des blocs au défilement ---------- */
  function intro() {
    const hero = $('.hero__wrap');
    if (hero) g.from([...hero.children].filter(visible), { opacity: 0, y: 22, duration: .7, stagger: .09, delay: .05, clearProps: 'transform,opacity' });
    const page = $('main.legal, main.gd, .nf');
    if (page) g.from([...page.children].filter(visible).slice(0, 5), { opacity: 0, y: 18, duration: .6, stagger: .07, clearProps: 'transform,opacity' });
    const reveal = $$('main > section:not(.hero), .foot, .gd__sec, main.legal > section').filter(el => el.getBoundingClientRect().top > innerHeight);
    if (!reveal.length || !('IntersectionObserver' in window)) return;
    g.set(reveal, { opacity: 0, y: 30 });
    const io = new IntersectionObserver(entries => entries.forEach(en => {
      if (!en.isIntersecting) return;
      io.unobserve(en.target);
      g.to(en.target, { opacity: 1, y: 0, duration: .75, ease: 'power3.out', clearProps: 'transform,opacity' });
    }), { rootMargin: '0px 0px -8% 0px' });
    reveal.forEach(el => io.observe(el));
  }

  window.MOTION = M;
  const start = () => { intro(); ccIntro(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
