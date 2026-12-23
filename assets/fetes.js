/* Ambiance de fêtes 2026 : guirlande, neige légère et petit mot.
   S'éteint tout seul le 6 janvier 2027. Pour l'enlever avant : changer FIN. */
(() => {
  const FIN = new Date('2027-01-06T00:00:00Z');
  const NOUVEL_AN = new Date('2027-01-01T00:00:00Z');
  const now = new Date();
  if (now >= FIN) return;
  const header = document.querySelector('header');
  if (!header) return;

  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = '/assets/fetes.css?v=1';
  css.onload = () => {
    /* Guirlande : un feston de 240 px répété sur la largeur de l'écran */
    const bulbs = [[24, 'gold'], [72, 'lime'], [120, 'gold'], [168, 'lime'], [216, 'gold']];
    const wireY = x => 2 + 100 * (x / 240) * (1 - x / 240);
    const tile = n => '<svg viewBox="0 0 240 62"><path class="fx-wire" d="M0 2Q120 52 240 2"/>' + bulbs.map(([x, c], i) => {
      const y = wireY(x), d = `--d:-${((i * 1.3 + n * .9) % 3.2).toFixed(1)}s`;
      return `<circle class="fx-halo fx-${c}" style="${d}" cx="${x}" cy="${y + 13}" r="13"/><rect class="fx-cap" x="${x - 2.5}" y="${y - 1}" width="5" height="5" rx="1.2"/><path class="fx-bulb fx-${c}" style="${d}" d="M${x} ${y + 21}c-4-4-6-7-6-10.5a6 6 0 0 1 12 0c0 3.5-2 6.5-6 10.5Z"/>`;
    }).join('') + '</svg>';
    const count = Math.ceil(Math.max(innerWidth, screen.width) / 190) + 1;
    const line = document.createElement('div');
    line.className = 'fx-line';
    line.setAttribute('aria-hidden', 'true');
    line.innerHTML = '<div class="fx-garland">' + Array.from({ length: count }, (_, n) => tile(n)).join('') + '</div>';
    header.after(line);

    const hero = document.querySelector('.hero');
    if (hero) {
      const snow = document.createElement('div');
      snow.className = 'fx-snow';
      snow.setAttribute('aria-hidden', 'true');
      const total = innerWidth < 700 ? 16 : 30;
      snow.innerHTML = Array.from({ length: total }, (_, i) => {
        const star = i % 5 === 0, r = Math.random;
        const t = 11 + r() * 9;
        return `<i${star ? ' class="fx-star"' : ''} style="--x:${((i + r()) / total * 100).toFixed(1)}%;--s:${(star ? 11 + r() * 5 : 4 + r() * 5).toFixed(1)}px;--t:${t.toFixed(1)}s;--d:-${(r() * t).toFixed(1)}s;--w:${(r() * 50 - 25).toFixed(0)}px"></i>`;
      }).join('');
      hero.prepend(snow);

      const star = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1l2.6 8.4L23 12l-8.4 2.6L12 23l-2.6-8.4L1 12l8.4-2.6Z"/></svg>';
      const wish = document.createElement('p');
      wish.className = 'fx-wish';
      wish.innerHTML = star + '<span>' + (now >= NOUVEL_AN ? 'Bonne année 2027 avec Cohabitt' : 'Joyeuses fêtes de la part de Cohabitt') + '</span>' + star;
      hero.append(wish);
    }

    /* Tout se met en pause hors de l'écran, pour économiser la batterie */
    const zone = hero || line;
    if ('IntersectionObserver' in window) new IntersectionObserver(([e]) =>
      document.documentElement.classList.toggle('fx-off', !e.isIntersecting)).observe(zone);
  };
  document.head.append(css);
})();
