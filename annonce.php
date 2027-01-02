<?php
// Cohabitt — page publique d'une annonce, servie toute prête (référencement Google et aperçus WhatsApp).
// Adresse : /annonce/<id>/<titre-de-l-annonce>  (voir .htaccess)
// Lit l'annonce dans Supabase avec la clé publique du site (la même que script.js) : seules les annonces
// publiées et encore valables sont lisibles. Aucune donnée privée (numéro, contact) n'est affichée :
// pour contacter l'annonceur, la personne passe par le site, comme d'habitude.
declare(strict_types=1);

const SB_URL = 'https://nwavbauqfmgliknjowwa.supabase.co';
const SB_KEY = 'sb_publishable_1e2GYZmpcWHUfJ6iBwFpUg_jjosKYhF';   // clé publique (lecture seule, déjà dans script.js)
const SITE = 'https://cohabitt.com';

function h(?string $s): string { return htmlspecialchars((string) $s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8'); }
function fcfa($n): string { return number_format((float) $n, 0, ',', ' ') . ' F'; }
function slug(string $s): string {
  $s = strtr(mb_strtolower($s, 'UTF-8'), ['à'=>'a','â'=>'a','ä'=>'a','á'=>'a','ç'=>'c','é'=>'e','è'=>'e','ê'=>'e','ë'=>'e','î'=>'i','ï'=>'i','í'=>'i','ô'=>'o','ö'=>'o','ó'=>'o','ù'=>'u','û'=>'u','ü'=>'u','ú'=>'u','ÿ'=>'y','œ'=>'oe','æ'=>'ae','’'=>'-',"'"=>'-']);
  $s = trim((string) preg_replace('/[^a-z0-9]+/', '-', $s), '-');
  return rtrim(substr($s, 0, 70), '-') ?: 'annonce';
}
// Lieu sans répétition (quartier identique à la commune)
function lieu_txt(array $p): string {
  $out = [];
  foreach ($p as $x) { $x = trim((string) $x); if ($x !== '') $out[mb_strtolower($x, 'UTF-8')] ??= $x; }
  return implode(', ', $out);
}
// Recherche de colocataires : titre automatique (même règle que seekTitle dans script.js)
function titre(string $kind, string $title, ?string $prenom, $besoin, string $lieu): string {
  if ($kind !== 'recherche') return $title;
  $p = preg_split('/\s+/u', trim((string) $prenom))[0] ?: 'Quelqu’un';
  $n = max(1, (int) $besoin);
  return "$p cherche $n colocataire" . ($n > 1 ? 's' : '') . " à $lieu";
}
function not_found(): void {
  http_response_code(404);
  header('Cache-Control: no-cache');
  readfile(__DIR__ . '/404.html');
  exit;
}

$id = (string) ($_GET['id'] ?? '');
if (!preg_match('/^[A-Za-z0-9_-]{1,60}$/', $id)) not_found();

$q = http_build_query([
  'select' => 'id,kind,role,title,ville,commune,quartier,data,created_at,until,trust',
  'id' => 'eq.' . $id, 'status' => 'eq.published', 'demo' => 'eq.false', 'limit' => '1',
]);
$ch = curl_init(SB_URL . '/rest/v1/listings?' . $q);
curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 8, CURLOPT_HTTPHEADER => ['apikey: ' . SB_KEY, 'Accept: application/json']]);
$raw = curl_exec($ch);
$code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
curl_close($ch);
if ($raw === false || $code >= 500) { http_response_code(503); header('Retry-After: 60'); readfile(__DIR__ . '/404.html'); exit; }
$rows = json_decode((string) $raw, true);
$l = is_array($rows) && isset($rows[0]) ? $rows[0] : null;
if (!$l || (!empty($l['until']) && strtotime($l['until']) < time())) not_found();

$l['title'] = titre($l['kind'], (string) $l['title'], $l['data']['prenom'] ?? '', $l['data']['besoin'] ?? 1, (string) ($l['commune'] ?: $l['ville']));
// Adresse canonique : /annonce/<id>/<titre>
$canon = '/annonce/' . rawurlencode($l['id']) . '/' . slug((string) $l['title']);
$path = parse_url($_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH);
if ($path !== $canon) { header('Location: ' . SITE . $canon, true, 301); exit; }

$d = is_array($l['data']) ? $l['data'] : [];
$kind = $l['kind'];
$seek = $kind === 'recherche';
$rent = $kind === 'location';
$commune = trim((string) ($l['commune'] ?? ''));
$ville = trim((string) $l['ville']);
$lieu = lieu_txt([$l['quartier'] ?? '', $commune, $ville]);
$lieuCourt = $commune !== '' ? "$commune, $ville" : $ville;
$pieces = fn($n) => (int) $n . ' pièce' . ((int) $n > 1 ? 's' : '');
$type = (string) ($d['type'] ?? '');
$typeTxt = in_array($type, ['Studio', 'Chambre'], true) ? $type : trim($type . ' ' . (!empty($d['pieces']) ? $pieces($d['pieces']) : ''));
$dispo = ['Disponible maintenant', 'Disponible ce mois-ci', 'Disponible le mois prochain'][(int) ($d['dispo'] ?? 0)] ?? '';
$when = ['Dès maintenant', 'Ce mois-ci', 'Le mois prochain'][(int) ($d['dispo'] ?? 0)] ?? '';
$certified = !empty($l['trust']['identity']);

if ($seek) {
  $besoin = max(1, (int) ($d['besoin'] ?? 1));
  $label = 'Cherche ' . $besoin . ' colocataire' . ($besoin > 1 ? 's' : '');
  $price = fcfa($d['budget'] ?? 0); $priceNote = 'budget max par personne et par mois'; $priceN = (int) ($d['budget'] ?? 0);
  $facts = array_filter([
    'Recherche' => !empty($d['wantType']) ? trim($d['wantType'] . (!empty($d['wantPieces']) ? ' · ' . $pieces($d['wantPieces']) : '')) : 'Tout type de logement',
    'Colocataires recherchés' => (string) $besoin,
    'Emménagement' => $when,
    'Profil' => trim(($d['prenom'] ?? '') . (!empty($d['years']) ? ', ' . (int) $d['years'] . ' ans' : '') . (!empty($d['activite']) && $d['activite'] !== 'Autre' ? ' · ' . $d['activite'] : '')),
  ]);
  $hab = ['nonfumeur' => 'Non-fumeur', 'calme' => 'Calme', 'ordonne' => 'Ordonné(e)', 'cuisine' => 'Aime cuisiner', 'sport' => 'Sportif(ve)'];
  $chips = array_values(array_filter(array_map(fn($k) => $hab[$k] ?? null, (array) ($d['habits'] ?? []))));
  $photos = [];   // la photo d'une personne n'est jamais publiée hors du site
} else {
  $occ = max(1, (int) ($d['occupants'] ?? 1));
  $per = $rent ? (!empty($d['coloc']) ? ($d['loyer'] ?? 0) / $occ : ($d['loyer'] ?? 0)) : (($d['part'] ?? 0) ?: (($d['loyer'] ?? 0) / max(1, (int) ($d['chambres'] ?? 1))));
  $label = $rent ? (!empty($d['coloc']) ? 'À louer · colocation possible' : 'À louer') : 'Chambre en colocation';
  $price = fcfa($rent ? ($d['loyer'] ?? 0) : $per); $priceN = (int) round($rent ? ($d['loyer'] ?? 0) : $per);
  $priceNote = $rent ? (!empty($d['coloc']) ? 'par mois · soit ≈ ' . fcfa($per) . ' par personne à ' . $occ : 'par mois') : 'par personne et par mois';
  $places = (int) ($d['places'] ?? 0);
  $facts = array_filter([
    'Logement' => $typeTxt,
    'Places' => $places ? $places . ' place' . ($places > 1 ? 's' : '') . ' disponible' . ($places > 1 ? 's' : '') : '',
    'Disponibilité' => $dispo,
    'Caution' => isset($d['caution']) && $d['caution'] !== '' ? (int) $d['caution'] . ' mois' : '',
    'Avance' => !empty($d['avance']) ? (int) $d['avance'] . ' mois' : '',
    'Charges' => !empty($d['charges']) ? fcfa($d['charges']) . ' / mois' : '',
  ]);
  $chips = array_values(array_filter(array_map('strval', (array) ($d['tags'] ?? []))));
  $photos = array_values(array_filter((array) ($d['photos'] ?? []), fn($p) => is_array($p) && str_starts_with((string) ($p['src'] ?? ''), SB_URL . '/storage/v1/object/public/')));
}

$desc = trim((string) ($d['desc'] ?? ''));
if ($desc === 'Pas encore de description.') $desc = '';
$titreLieu = $seek ? $l['title'] : $l['title'] . ' · ' . $lieuCourt;
$title = $titreLieu . ' — Cohabitt';
$metaDesc = ($seek ? $label . ' à ' . $lieuCourt . ', budget ' . $price . ' / mois. ' : $label . ' à ' . $lieuCourt . ', ' . $price . ' ' . $priceNote . '. ')
  . ($desc !== '' ? mb_substr(preg_replace('/\s+/', ' ', $desc), 0, 110, 'UTF-8') . '… ' : '') . 'Annonce sur Cohabitt, colocation en Côte d’Ivoire.';
$ogImage = $photos ? $photos[0]['src'] : SITE . '/assets/og-cohabitt.png?v=4';
$url = SITE . $canon;
$app = '/#' . rawurlencode($l['id']);

$ld = [
  '@context' => 'https://schema.org',
  '@graph' => [
    ['@type' => 'BreadcrumbList', 'itemListElement' => [
      ['@type' => 'ListItem', 'position' => 1, 'name' => 'Cohabitt', 'item' => SITE . '/'],
      ['@type' => 'ListItem', 'position' => 2, 'name' => $ville, 'item' => SITE . '/'],
      ['@type' => 'ListItem', 'position' => 3, 'name' => $l['title'], 'item' => $url],
    ]],
    array_filter([
      '@type' => 'Offer', 'name' => $l['title'], 'url' => $url, 'description' => $metaDesc,
      'price' => $priceN, 'priceCurrency' => 'XOF', 'availability' => 'https://schema.org/InStock',
      'image' => $photos ? array_map(fn($p) => $p['src'], array_slice($photos, 0, 4)) : null,
      'validThrough' => !empty($l['until']) ? date('c', strtotime($l['until'])) : null,
      'areaServed' => ['@type' => 'Place', 'address' => ['@type' => 'PostalAddress', 'addressLocality' => $commune ?: $ville, 'addressRegion' => $ville, 'addressCountry' => 'CI']],
      'seller' => ['@type' => 'Organization', 'name' => 'Cohabitt', 'url' => SITE . '/'],
    ]),
  ],
];

header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: public, max-age=300');
?><!DOCTYPE html>
<html lang="fr-CI">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title><?= h($title) ?></title>
  <meta name="description" content="<?= h($metaDesc) ?>">
  <link rel="canonical" href="<?= h($url) ?>">
  <meta name="theme-color" content="#1F3D2B">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Cohabitt">
  <meta property="og:locale" content="fr_CI">
  <meta property="og:title" content="<?= h($titreLieu) ?>">
  <meta property="og:description" content="<?= h($metaDesc) ?>">
  <meta property="og:url" content="<?= h($url) ?>">
  <meta property="og:image" content="<?= h($ogImage) ?>">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:image" content="<?= h($ogImage) ?>">
  <link rel="icon" href="/assets/favicon.ico" sizes="any">
  <link rel="apple-touch-icon" href="/assets/apple-touch-icon.png">
  <link rel="manifest" href="/manifest.webmanifest">
  <link rel="preconnect" href="https://api.fontshare.com" crossorigin>
  <link href="https://api.fontshare.com/v2/css?f[]=plus-jakarta-sans@400,500,600,700,800&display=swap" rel="stylesheet">
  <script type="application/ld+json"><?= json_encode($ld, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_HEX_TAG | JSON_HEX_AMP) ?></script>
  <style>
    :root { --forest: #1F3D2B; --lime: #C9E07A; --paper: #FFFFFF; --line: rgba(31,61,43,.12); --muted: rgba(31,61,43,.68); --coral: #FF7A45; }
    * { box-sizing: border-box; }
    * { word-spacing: .07em; }
    body { margin: 0; font-family: "Plus Jakarta Sans", system-ui, sans-serif; background: var(--paper); color: var(--forest); line-height: 1.55; -webkit-font-smoothing: antialiased; }
    a { color: inherit; }
    .wrap { width: min(760px, 100% - 32px); margin: 0 auto; }
    .top { display: flex; align-items: center; justify-content: space-between; gap: 1rem; padding: 18px 0; }
    .top img { height: 26px; width: auto; display: block; }
    .btn { display: inline-flex; align-items: center; justify-content: center; gap: .4rem; padding: .8rem 1.25rem; border-radius: 999px; font-weight: 700; text-decoration: none; border: 1.5px solid var(--forest); }
    .btn--dark { background: var(--forest); color: var(--paper); }
    .btn--ghost { background: transparent; color: var(--forest); }
    .btn--sm { padding: .5rem .95rem; font-size: .875rem; border-color: var(--line); }
    .media { display: grid; gap: 6px; grid-template-columns: repeat(4, 1fr); margin-top: 4px; }
    .media img { width: 100%; aspect-ratio: 4 / 3; object-fit: cover; border-radius: 12px; display: block; background: #eee; }
    .media img:first-child { grid-column: 1 / -1; aspect-ratio: 16 / 10; border-radius: 20px; }
    .seek { display: grid; place-items: center; text-align: center; gap: .4rem; padding: 2.2rem 1rem; border-radius: 20px; background: #EFF4DA; }
    .seek b { width: 72px; height: 72px; border-radius: 50%; display: grid; place-items: center; font-size: 1.9rem; background: var(--forest); color: var(--paper); }
    .kind { display: inline-block; margin-top: 1.4rem; font-size: .8125rem; font-weight: 700; padding: .3rem .7rem; border-radius: 999px; background: rgba(201,224,122,.5); }
    h1 { font-size: clamp(1.6rem, 1.1rem + 2.2vw, 2.4rem); line-height: 1.15; letter-spacing: -.02em; margin: .6rem 0 .4rem; }
    .place { color: var(--muted); margin: 0; }
    .cert { display: inline-flex; align-items: center; gap: .3rem; margin-left: .4rem; font-size: .75rem; font-weight: 700; color: #C2501F; background: rgba(255,122,69,.12); padding: .2rem .55rem; border-radius: 999px; vertical-align: middle; }
    .price { margin: 1.4rem 0; padding: 1.1rem 1.25rem; border-radius: 18px; background: #fff; border: 1px solid var(--line); }
    .price strong { font-size: 1.75rem; letter-spacing: -.02em; }
    .price span { display: block; color: var(--muted); font-size: .875rem; }
    dl { display: grid; grid-template-columns: max-content 1fr; gap: .55rem 1.25rem; margin: 0 0 1.4rem; }
    dt { color: var(--muted); } dd { margin: 0; font-weight: 600; }
    .chips { display: flex; flex-wrap: wrap; gap: .4rem; padding: 0; margin: 0 0 1.4rem; list-style: none; }
    .chips li { font-size: .8125rem; padding: .3rem .7rem; border-radius: 999px; border: 1px solid var(--line); background: #fff; }
    .desc { white-space: pre-line; margin: 0 0 1.6rem; }
    .cta { position: sticky; bottom: 0; padding: 14px 0 calc(14px + env(safe-area-inset-bottom)); background: linear-gradient(transparent, var(--paper) 30%); display: grid; gap: .5rem; }
    .note { font-size: .8125rem; color: var(--muted); text-align: center; margin: 0; }
    footer { padding: 2rem 0 3rem; font-size: .8125rem; color: var(--muted); display: flex; flex-wrap: wrap; gap: .4rem 1rem; }
  </style>
</head>
<body>
  <header class="wrap top">
    <a href="/" aria-label="Cohabitt, accueil"><img src="/assets/cohabitt-logo.webp?v=2" alt="Cohabitt" width="148" height="25"></a>
    <a class="btn btn--sm" href="/#annonces">Toutes les annonces</a>
  </header>
  <main class="wrap">
    <?php if ($seek): ?>
      <div class="seek" aria-hidden="true"><b><?= h(mb_strtoupper(mb_substr((string) ($d['prenom'] ?? '?'), 0, 1, 'UTF-8'), 'UTF-8')) ?></b><strong><?= h($label) ?></strong></div>
    <?php elseif ($photos): ?>
      <div class="media">
        <?php foreach (array_slice($photos, 0, 5) as $i => $p): ?>
          <img src="<?= h($p['src']) ?>" alt="<?= h(($p['room'] ?? 'Photo') . ' · ' . $l['title']) ?>" <?= $i ? 'loading="lazy"' : 'fetchpriority="high"' ?> decoding="async" width="800" height="600">
        <?php endforeach; ?>
      </div>
    <?php endif; ?>
    <span class="kind"><?= h($label) ?></span>
    <h1><?= h($l['title']) ?></h1>
    <p class="place"><?= h($lieu) ?><?= $certified ? '<span class="cert" title="Compte vérifié et certifié par Cohabitt">✓ Compte certifié</span>' : '' ?></p>
    <div class="price"><strong><?= h($price) ?></strong><span><?= h($priceNote) ?></span></div>
    <?php if ($facts): ?><dl><?php foreach ($facts as $k => $v): ?><dt><?= h($k) ?></dt><dd><?= h((string) $v) ?></dd><?php endforeach; ?></dl><?php endif; ?>
    <?php if ($chips): ?><ul class="chips"><?php foreach ($chips as $c): ?><li><?= h($c) ?></li><?php endforeach; ?></ul><?php endif; ?>
    <?php if ($desc !== ''): ?><p class="desc"><?= h($desc) ?></p><?php endif; ?>
    <div class="cta">
      <a class="btn btn--dark" href="<?= h($app) ?>"><?= $seek ? 'Voir le profil et contacter' : 'Voir l’annonce et contacter' ?></a>
      <p class="note">Contact direct sur WhatsApp · annonceurs et photos vérifiés par Cohabitt</p>
    </div>
  </main>
  <footer class="wrap">
    <span>© Cohabitt · colocation et logement en Côte d’Ivoire</span>
    <a href="/guide.html">Comment ça marche</a><a href="/conditions.html">Conditions</a><a href="/confidentialite.html">Confidentialité</a>
  </footer>
<script src="/assets/visites.js?v=1" defer></script>
</body>
</html>
