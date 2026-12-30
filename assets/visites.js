/* Cohabitt — mesure de fréquentation anonyme (onglet « Visiteurs » du centre de contrôle)
   Envoyé : page ou annonce ouverte, provenance, type d'appareil, numéro tiré au hasard (renouvelé tous les 30 jours).
   Jamais envoyé : compte, nom, téléphone, e-mail, paramètres de l'adresse. L'adresse IP n'est pas enregistrée dans la mesure.
   Non comptés : robots, équipe connectée au centre de contrôle, personnes ayant refusé (page Confidentialité). */
(() => {
  const URL_RPC = 'https://nwavbauqfmgliknjowwa.supabase.co/rest/v1/rpc/visit_hit', KEY = 'sb_publishable_1e2GYZmpcWHUfJ6iBwFpUg_jjosKYhF';
  const OFF = 'cohabitt.sansmesure', WHO = 'cohabitt.mesure', NOW = 'cohabitt.visite', DAY = 864e5;
  window.VISITE = () => {};
  const get = (s, k) => { try { return JSON.parse(s.getItem(k)); } catch { return null; } };
  const ua = navigator.userAgent;
  let refused;
  try { refused = localStorage.getItem(OFF) === '1'; } catch { return; }   // stockage bloqué : on ne mesure pas

  // Page Confidentialité : bouton pour refuser ou réactiver la mesure
  document.querySelectorAll('[data-mesure]').forEach(b => {
    const show = () => { b.textContent = refused ? 'Accepter à nouveau la mesure' : 'Refuser la mesure de fréquentation'; b.nextElementSibling.textContent = refused ? 'Vos visites ne sont pas comptées sur cet appareil.' : ''; };
    b.hidden = false; show();
    b.addEventListener('click', () => {
      refused = !refused;
      try { if (refused) { localStorage.setItem(OFF, '1'); localStorage.removeItem(WHO); sessionStorage.removeItem(NOW); } else localStorage.removeItem(OFF); } catch {}
      show();
    });
  });

  const team = () => { try { return !!(localStorage.getItem('coloc_admin_session') || sessionStorage.getItem('coloc_admin_session')); } catch { return true; } };
  if (refused || team() || navigator.globalPrivacyControl || navigator.doNotTrack === '1' || navigator.webdriver || !crypto.randomUUID
    || /bot|crawl|spider|slurp|preview|lighthouse|headless|facebookexternalhit/i.test(ua) || (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && !window.VISITE_TEST)) return;

  const source = (() => {
    const q = new URLSearchParams(location.search), utm = (q.get('utm_source') || '').toLowerCase();
    let h = ''; try { h = new URL(document.referrer).hostname.replace(/^(www|m|l|lm)\./, ''); } catch {}
    if (h === location.hostname) h = '';
    const t = `${utm} ${h}`;
    const known = [['whatsapp', /whatsapp|wa\.me/], ['tiktok', /tiktok/], ['instagram', /instagram/], ['facebook', /facebook|fb\.com|messenger/], ['google', /google/], ['bing', /bing\.com/],
      ['ia', /chatgpt|openai|perplexity|claude\.ai|gemini|copilot/]].find(([, r]) => r.test(t));
    if (known) return known[0];
    if (/Instagram/.test(ua)) return 'instagram';
    if (/musical_ly|Bytedance|TikTok/i.test(ua)) return 'tiktok';
    if (/FBAN|FBAV/.test(ua) || q.has('fbclid')) return 'facebook';
    if (h) return h.slice(0, 60);
    return matchMedia('(display-mode: standalone)').matches ? 'application' : 'direct';
  })();
  const device = /iPad|Tablet/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua)) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ? 'tablette'
    : /Mobi|iPhone|Android/i.test(ua) ? 'telephone' : 'ordinateur';

  let active = Date.now();
  const ids = () => {
    const t = Date.now();
    let w = get(localStorage, WHO), v = get(sessionStorage, NOW);
    if (!w || !w.id || w.end < t) { w = { id: crypto.randomUUID(), end: t + 30 * DAY }; localStorage.setItem(WHO, JSON.stringify(w)); }
    if (!v || !v.id || t - v.at > 30 * 6e4) v = { id: crypto.randomUUID() };   // 30 minutes sans activité : nouvelle visite
    v.at = t; sessionStorage.setItem(NOW, JSON.stringify(v));
    return { p_visitor: w.id, p_visit: v.id };
  };
  const send = extra => {
    if (refused) return;
    try { fetch(URL_RPC, { method: 'POST', keepalive: true, headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ ...ids(), ...extra }) }).catch(() => {}); } catch {}
  };
  window.VISITE = listing => { active = Date.now(); send({ p_path: location.pathname, p_listing: listing || null, p_source: source, p_device: device }); };
  VISITE((location.pathname.match(/^\/annonce\/([A-Za-z0-9_-]{1,60})/) || [])[1]);

  // « En ce moment sur le site » : un signal par minute, seulement si la page est regardée
  ['pointerdown', 'keydown', 'scroll', 'touchstart'].forEach(e => addEventListener(e, () => { active = Date.now(); }, { passive: true, capture: true }));
  setInterval(() => { if (!document.hidden && Date.now() - active < 5 * 6e4) send({}); }, 6e4);
})();
