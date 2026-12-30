<?php
// Cohabitt — pages par ville et par commune (référencement local), servies toutes prêtes depuis Supabase.
//   /colocation                    sommaire : toutes les villes et communes, avec le nombre d'annonces
//   /colocation/<ville>            ex. /colocation/bouake
//   /colocation/abidjan/<commune>  ex. /colocation/abidjan/cocody
//   /location/<type>[/<ville>[/<commune>]]   type : appartement, studio, maison, chambre
//     ex. /location/appartement/abidjan/cocody « Appartement à louer à Cocody »
// Une page sans annonce reste visible mais demande à Google de ne pas l'indexer (pas de page vide dans
// les résultats) ; elle le devient d'elle-même dès qu'une annonce y est publiée.
declare(strict_types=1);

const SB_URL = 'https://nwavbauqfmgliknjowwa.supabase.co';
const SB_KEY = 'sb_publishable_1e2GYZmpcWHUfJ6iBwFpUg_jjosKYhF';   // clé publique (lecture seule, déjà dans script.js)
const SITE = 'https://cohabitt.com';
// Mêmes lieux que la recherche du site (index.html)
const COMMUNES = ['Abobo', 'Adjamé', 'Anyama', 'Attécoubé', 'Bingerville', 'Cocody', 'Koumassi', 'Marcory', 'Plateau', 'Port-Bouët', 'Songon', 'Treichville', 'Yopougon'];
const VILLES = ['Abidjan', 'Abengourou', 'Aboisso', 'Adzopé', 'Agboville', 'Assinie', 'Bondoukou', 'Bonoua', 'Bouaflé', 'Bouaké', 'Boundiali', 'Dabou', 'Daloa', 'Daoukro', 'Dimbokro', 'Divo', 'Duékoué', 'Ferkessédougou', 'Gagnoa', 'Grand-Bassam', 'Guiglo', 'Issia', 'Jacqueville', 'Katiola', 'Korhogo', 'Man', 'Odienné', 'San-Pédro', 'Sassandra', 'Sinfra', 'Soubré', 'Séguéla', 'Tiassalé', 'Touba', 'Toumodi', 'Yamoussoukro'];

// Recherches de location (mots-clés : appartement, studio, maison, villa, chambre à louer)
const TYPES = [
  'appartement' => ['h' => 'Appartement à louer', 'pl' => 'Appartements à louer', 'menu' => 'Appartements', 'match' => ['Appartement', 'Duplex'],
    'txt' => 'Appartements de 2, 3 ou 4 pièces, duplex, meublés ou vides : louez seul ou à plusieurs. Chaque annonce indique le loyer, la caution, l’avance et la disponibilité, et les annonceurs sont vérifiés.'],
  'studio' => ['h' => 'Studio à louer', 'pl' => 'Studios à louer', 'menu' => 'Studios', 'match' => ['Studio'],
    'txt' => 'Studios et chambres-salons pour étudiants et jeunes actifs : loyer, caution et disponibilité affichés, photos prises sur place et contact direct avec le propriétaire sur WhatsApp.'],
  'maison' => ['h' => 'Maison et villa à louer', 'pl' => 'Maisons et villas à louer', 'menu' => 'Maisons et villas', 'match' => ['Villa', 'Maison'],
    'txt' => 'Maisons, villas basses et duplex pour une famille ou une colocation : comparez les loyers par commune et contactez directement des propriétaires et agences vérifiés.'],
  'chambre' => ['h' => 'Chambre à louer', 'pl' => 'Chambres à louer', 'menu' => 'Chambres', 'match' => ['Chambre'],
    'txt' => 'Chambres dans un appartement ou une maison déjà occupés, en colocation : loyer par personne, règles de la maison et profil des colocataires sont indiqués sur chaque annonce.'],
];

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
function place_url(string $ville, ?string $commune = null): string {
  return '/colocation/' . slug($ville) . ($commune ? '/' . slug($commune) : '');
}
function type_url(string $t, ?string $ville = null, ?string $commune = null): string {
  return '/location/' . $t . ($ville ? '/' . slug($ville) . ($commune ? '/' . slug($commune) : '') : '');
}
// Une annonce correspond-elle au type recherché ? (chambre : aussi les places en colocation)
function is_type(array $l, string $t): bool {
  if ($l['kind'] === 'recherche') return false;
  $type = (string) (((array) $l['data'])['type'] ?? '');
  if ($t === 'chambre' && $l['kind'] === 'coloc') return true;
  return in_array($type, TYPES[$t]['match'], true);
}
function not_found(): void { http_response_code(404); header('Cache-Control: no-cache'); readfile(__DIR__ . '/404.html'); exit; }
// Annonces en ligne (une seule lecture, filtrée ici)
function listings(): array {
  $q = http_build_query([
    'select' => 'id,kind,title,ville,commune,quartier,data,created_at,trust', 'status' => 'eq.published', 'demo' => 'eq.false',
    'until' => 'gt.' . gmdate('Y-m-d\TH:i:s\Z'), 'order' => 'created_at.desc', 'limit' => '2000',
  ]);
  $ch = curl_init(SB_URL . '/rest/v1/listings?' . $q);
  curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 8, CURLOPT_HTTPHEADER => ['apikey: ' . SB_KEY, 'Accept: application/json']]);
  $raw = curl_exec($ch); $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE); curl_close($ch);
  $rows = ($raw !== false && $code < 300) ? json_decode((string) $raw, true) : null;
  if (!is_array($rows)) { http_response_code(503); header('Retry-After: 60'); readfile(__DIR__ . '/404.html'); exit; }
  foreach ($rows as &$r) $r['title'] = titre((string) $r['kind'], (string) $r['title'], $r['data']['prenom'] ?? '', $r['data']['besoin'] ?? 1, (string) ($r['commune'] ?: $r['ville']));
  unset($r);
  return $rows;
}
// Prix comparable : par personne et par mois (comme sur le site)
function per(array $l): float {
  $d = (array) $l['data'];
  if ($l['kind'] === 'recherche') return (float) ($d['budget'] ?? 0);
  if ($l['kind'] === 'location') return !empty($d['coloc']) ? (float) ($d['loyer'] ?? 0) / max(1, (int) ($d['occupants'] ?? 1)) : (float) ($d['loyer'] ?? 0);
  return (float) (($d['part'] ?? 0) ?: (($d['loyer'] ?? 0) / max(1, (int) ($d['chambres'] ?? 1))));
}

$type = (string) ($_GET['type'] ?? '');
if ($type !== '' && !isset(TYPES[$type])) not_found();
$T = $type !== '' ? TYPES[$type] : null;
$villeSlug = (string) ($_GET['ville'] ?? '');
$communeSlug = (string) ($_GET['commune'] ?? '');
$ville = $commune = null;
if ($villeSlug !== '') {
  foreach (VILLES as $v) if (slug($v) === $villeSlug) $ville = $v;
  if (!$ville) not_found();
  if ($communeSlug !== '') {
    if ($ville !== 'Abidjan') not_found();
    foreach (COMMUNES as $c) if (slug($c) === $communeSlug) $commune = $c;
    if (!$commune) not_found();
  }
}

$all = listings();
if ($T) $all = array_values(array_filter($all, fn($l) => is_type($l, $type)));
$here = array_values(array_filter($all, fn($l) => $ville === null || ($l['ville'] === $ville && ($commune === null || ($l['commune'] ?? '') === $commune))));
$count = fn(string $v, ?string $c = null) => count(array_filter($all, fn($l) => $l['ville'] === $v && ($c === null || ($l['commune'] ?? '') === $c)));
$homes = array_values(array_filter($here, fn($l) => $l['kind'] !== 'recherche'));
$seeks = array_values(array_filter($here, fn($l) => $l['kind'] === 'recherche'));
$prices = array_map('per', $homes); sort($prices);

$name = $commune ? "$commune ($ville)" : ($ville ?? 'Côte d’Ivoire');
$at = $commune ? "à $commune, Abidjan" : ($ville ? "à $ville" : 'en Côte d’Ivoire');
$link = fn(string $v, ?string $c = null) => $T ? type_url($type, $v, $c) : place_url($v, $c);
$canon = $T ? type_url($type, $ville, $commune) : ($ville ? place_url($ville, $commune) : '/colocation');
$path = parse_url($_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH);
if (rtrim((string) $path, '/') !== $canon) { header('Location: ' . SITE . $canon, true, 301); exit; }

$n = count($here);
$h1 = $T ? ($ville ? $T['h'] . " $at" : $T['pl'] . ' en Côte d’Ivoire') : ($ville ? "Colocation et chambre à louer $at" : 'Colocation et logement par ville en Côte d’Ivoire');
$title = $T ? ($ville ? $T['h'] . " $at — Cohabitt" : 'Location ' . mb_strtolower($T['menu'], 'UTF-8') . ' en Côte d’Ivoire : Abidjan et toutes les villes — Cohabitt')
  : ($ville ? "Colocation et chambre à louer $at — Cohabitt" : 'Colocation par ville et commune en Côte d’Ivoire — Cohabitt');
$metaDesc = $T
  ? ($n ? "$n annonce" . ($n > 1 ? 's' : '') . ' : ' . mb_strtolower($T['pl'], 'UTF-8') . " $at" . ($prices ? ', dès ' . fcfa($prices[0]) . ' par mois' : '') . '. Propriétaires et agences vérifiés, photos prises sur place, contact direct sur WhatsApp.'
       : $T['pl'] . " $at sur Cohabitt : loyers affichés, propriétaires et agences vérifiés, photos prises sur place, contact direct sur WhatsApp.")
  : ($n
  ? "$n annonce" . ($n > 1 ? 's' : '') . " de colocation et de logement $at" . ($prices ? ', dès ' . fcfa($prices[0]) . ' par personne et par mois' : '') . '. Annonceurs vérifiés, contact direct sur WhatsApp.'
  : "Colocation et chambres à louer $at sur Cohabitt : annonceurs vérifiés, photos prises sur place, contact direct sur WhatsApp.");
$url = SITE . $canon;
$lieuParam = $commune ? 'c:' . $commune : ($ville ? 'v:' . $ville : '');
$appUrl = '/' . ($lieuParam ? '?lieu=' . rawurlencode($lieuParam) : '') . '#annonces';
$indexable = $ville === null || $n > 0 || ($ville === 'Abidjan' && !$commune);

$crumbs = [['Cohabitt', SITE . '/'], $T ? [$T['menu'] . ' à louer', SITE . type_url($type)] : ['Colocation', SITE . '/colocation']];
if ($ville) $crumbs[] = [$ville, SITE . $link($ville)];
if ($commune) $crumbs[] = [$commune, $url];
// Cadeau de Noël : publication offerte jusqu'au 20 janvier 2027 minuit (Abidjan = UTC) ; la mention disparaît ensuite d'elle-même
$gift = time() < gmmktime(0, 0, 0, 1, 21, 2027);
$faq = [];   // réponses en HTML écrit ici ; les noms de lieux viennent des listes ci-dessus
if ($T) $faq[] = ['Comment trouver un' . ($type === 'maison' ? 'e maison' : ($type === 'chambre' ? 'e chambre' : ' ' . $type)) . " à louer $at ?",
  'Filtrez les annonces par commune, budget et date d’arrivée, puis contactez directement l’annonceur sur WhatsApp. Visitez toujours avant de payer, et vérifiez que la caution et l’avance respectent les plafonds légaux (deux mois chacune). <a href="/conseils/caution-avance-frais-agence-cote-divoire.html">Ce que dit la loi</a>.'];
$faq[] = ["Comment trouver une colocation $at ?", 'Parcourez les annonces de logements et de chambres ' . h($at) . ', ou publiez votre recherche de colocataires. Chaque annonce indique le prix par personne, la disponibilité et le niveau de vérification de l’annonceur.'];
$faq[] = ["Combien coûte une annonce $at ?", ($gift ? 'Rien jusqu’au 20 janvier 2027 : publier est gratuit et sans limite, c’est le cadeau de Noël de Cohabitt. Ensuite, comptez' : 'Comptez') . ' 1 000 F pour 3 annonces de propriétaire ou 2 annonces de recherche de colocataires, payés par Wave. Une annonce reste en ligne 30 jours.'];
$faq[] = ['Comment contacter un annonceur ?', 'Ouvrez l’annonce puis touchez « Contacter » : vous obtenez le WhatsApp de l’annonceur dès 1 000 F, payés par Wave. L’inscription est gratuite et sans mot de passe.'];
$faq[] = ['Comment éviter les arnaques ?', 'Privilégiez les comptes certifiés (badge orange) et les photos vérifiées, visitez toujours le logement avant de payer et ne versez jamais de caution ou d’avance avant la visite. <a href="/conseils/eviter-arnaques-logement-abidjan.html">Nos conseils pour éviter les arnaques</a>.'];
$graph = [['@type' => 'BreadcrumbList', 'itemListElement' => array_map(fn($c, $i) => ['@type' => 'ListItem', 'position' => $i + 1, 'name' => $c[0], 'item' => $c[1]], $crumbs, array_keys($crumbs))]];
$graph[] = ['@type' => 'CollectionPage', '@id' => $url . '#page', 'url' => $url, 'name' => $h1, 'description' => $metaDesc, 'inLanguage' => 'fr-CI', 'isPartOf' => ['@id' => SITE . '/#site'], 'publisher' => ['@id' => SITE . '/#org']]
  + ($n && $ville ? ['mainEntity' => ['@type' => 'ItemList', 'numberOfItems' => $n, 'itemListElement' => array_map(fn($l, $i) => ['@type' => 'ListItem', 'position' => $i + 1, 'name' => $l['title'], 'url' => SITE . '/annonce/' . rawurlencode((string) $l['id']) . '/' . slug((string) $l['title'])], array_slice($here, 0, 24), array_keys(array_slice($here, 0, 24)))]] : []);
$graph[] = ['@type' => 'FAQPage', '@id' => $url . '#faq', 'mainEntity' => array_map(fn($f) => ['@type' => 'Question', 'name' => $f[0], 'acceptedAnswer' => ['@type' => 'Answer', 'text' => html_entity_decode(strip_tags($f[1]), ENT_QUOTES | ENT_HTML5, 'UTF-8')]], $faq)];
$ld = ['@context' => 'https://schema.org', '@graph' => $graph];

$card = function (array $l): string {
  $d = (array) $l['data'];
  $seek = $l['kind'] === 'recherche';
  $href = '/annonce/' . rawurlencode($l['id']) . '/' . slug((string) $l['title']);
  $photo = '';
  if (!$seek) foreach ((array) ($d['photos'] ?? []) as $p) {
    $src = (string) ($p['thumb'] ?? $p['src'] ?? '');
    if (str_starts_with($src, SB_URL . '/storage/v1/object/public/')) { $photo = $src; break; }
  }
  $lieu = lieu_txt([$l['quartier'] ?? '', trim((string) ($l['commune'] ?? '')) ?: $l['ville']]);
  $price = fcfa(per($l)) . ($seek ? ' max / pers.' : ' / pers.');
  $kind = $seek ? 'Cherche ' . max(1, (int) ($d['besoin'] ?? 1)) . ' colocataire' . ((int) ($d['besoin'] ?? 1) > 1 ? 's' : '') : ($l['kind'] === 'location' ? 'À louer' : 'Chambre en colocation');
  $media = $photo ? '<img src="' . h($photo) . '" alt="" loading="lazy" decoding="async" width="400" height="300">'
    : '<span class="ph">' . h(mb_strtoupper(mb_substr((string) ($d['prenom'] ?? $l['title']), 0, 1, 'UTF-8'), 'UTF-8')) . '</span>';
  return '<li><a class="card" href="' . h($href) . '">' . $media . '<span class="card__b"><small>' . h($kind) . '</small><strong>' . h($l['title']) . '</strong><span>' . h($lieu) . '</span><b>' . h($price) . '</b></span></a></li>';
};

header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: public, max-age=600');
?><!DOCTYPE html>
<html lang="fr-CI">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title><?= h($title) ?></title>
  <meta name="description" content="<?= h($metaDesc) ?>">
  <?php if (!$indexable): ?><meta name="robots" content="noindex, follow"><?php endif; ?>
  <link rel="canonical" href="<?= h($url) ?>">
  <meta name="theme-color" content="#1F3D2B">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Cohabitt">
  <meta property="og:locale" content="fr_CI">
  <meta property="og:title" content="<?= h($h1) ?>">
  <meta property="og:description" content="<?= h($metaDesc) ?>">
  <meta property="og:url" content="<?= h($url) ?>">
  <meta property="og:image" content="<?= SITE ?>/assets/og-cohabitt.png?v=4">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="icon" href="/assets/favicon.ico" sizes="any">
  <link rel="apple-touch-icon" href="/assets/apple-touch-icon.png">
  <link rel="preconnect" href="https://api.fontshare.com" crossorigin>
  <link href="https://api.fontshare.com/v2/css?f[]=manrope@400,500,600,700,800&display=swap" rel="stylesheet">
  <script type="application/ld+json"><?= json_encode($ld, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_HEX_TAG | JSON_HEX_AMP) ?></script>
  <style>
    :root { --forest: #1F3D2B; --lime: #C9E07A; --paper: #FFFFFF; --line: rgba(31,61,43,.12); --muted: rgba(31,61,43,.68); }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: "Manrope", system-ui, sans-serif; background: var(--paper); color: var(--forest); line-height: 1.55; -webkit-font-smoothing: antialiased; }
    a { color: inherit; }
    .wrap { width: min(980px, 100% - 32px); margin: 0 auto; }
    .top { display: flex; align-items: center; justify-content: space-between; gap: 1rem; padding: 18px 0; }
    .top img { height: 26px; width: auto; display: block; }
    .btn { display: inline-flex; align-items: center; justify-content: center; padding: .8rem 1.25rem; border-radius: 999px; font-weight: 700; text-decoration: none; border: 1.5px solid var(--forest); }
    .btn--dark { background: var(--forest); color: var(--paper); }
    .btn--sm { padding: .5rem .95rem; font-size: .875rem; border-color: var(--line); }
    .crumbs { font-size: .8125rem; color: var(--muted); margin: .5rem 0 0; }
    .crumbs a { text-decoration: none; } .crumbs a:hover { text-decoration: underline; }
    h1 { font-size: clamp(1.7rem, 1.1rem + 2.6vw, 2.75rem); line-height: 1.12; letter-spacing: -.025em; margin: .5rem 0 .6rem; max-width: 22ch; }
    .lead { font-size: 1.0625rem; color: var(--muted); max-width: 60ch; margin: 0 0 1.25rem; }
    .stats { display: flex; flex-wrap: wrap; gap: .5rem; margin: 0 0 1.5rem; padding: 0; list-style: none; }
    .stats li { padding: .55rem .9rem; border-radius: 14px; background: #fff; border: 1px solid var(--line); font-size: .875rem; }
    .stats b { font-size: 1.05rem; }
    h2 { font-size: 1.25rem; letter-spacing: -.01em; margin: 2rem 0 .8rem; }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: .75rem; padding: 0; margin: 0; list-style: none; }
    .card { display: grid; height: 100%; text-decoration: none; background: #fff; border: 1px solid var(--line); border-radius: 18px; overflow: hidden; }
    .card img, .card .ph { width: 100%; aspect-ratio: 4 / 3; object-fit: cover; display: grid; place-items: center; background: #EFF4DA; font-size: 2rem; font-weight: 800; }
    .card__b { display: grid; gap: .2rem; padding: .8rem .9rem 1rem; }
    .card__b small { font-size: .75rem; font-weight: 700; color: var(--muted); }
    .card__b strong { font-size: .95rem; line-height: 1.3; }
    .card__b span { font-size: .8125rem; color: var(--muted); }
    .card__b b { margin-top: .2rem; }
    .empty { padding: 1.4rem; border-radius: 18px; background: #fff; border: 1px dashed var(--line); }
    .empty p { margin: 0 0 1rem; }
    .places { display: flex; flex-wrap: wrap; gap: .4rem; padding: 0; margin: 0; list-style: none; }
    .places a { display: inline-block; padding: .45rem .8rem; border-radius: 999px; border: 1px solid var(--line); background: #fff; text-decoration: none; font-size: .875rem; }
    .places a[aria-current] { background: var(--forest); color: var(--paper); border-color: var(--forest); }
    .places small { color: var(--muted); }
    .faq details { border-bottom: 1px solid var(--line); padding: .8rem 0; }
    .faq summary { cursor: pointer; font-weight: 700; }
    .faq p { margin: .5rem 0 0; color: var(--muted); }
    .cta { margin: 1.5rem 0 0; display: flex; flex-wrap: wrap; gap: .5rem; }
    footer { padding: 2.5rem 0 3rem; font-size: .8125rem; color: var(--muted); display: flex; flex-wrap: wrap; gap: .4rem 1rem; }
  </style>
</head>
<body>
  <header class="wrap top">
    <a href="/" aria-label="Cohabitt, accueil"><img src="/assets/cohabitt-logo.webp?v=2" alt="Cohabitt" width="148" height="25"></a>
    <a class="btn btn--sm" href="/#annonces">Toutes les annonces</a>
  </header>
  <main class="wrap">
    <nav class="crumbs" aria-label="Fil d’Ariane"><?php foreach ($crumbs as $i => $c): ?><?= $i ? ' › ' : '' ?><a href="<?= h(str_replace(SITE, '', $c[1]) ?: '/') ?>"><?= h($c[0]) ?></a><?php endforeach; ?></nav>
    <h1><?= h($h1) ?></h1>
    <p class="lead"><?= $T ? h($T['txt']) : ($ville
      ? h("Trouvez une chambre, une colocation ou des colocataires $at. Sur Cohabitt, les annonceurs et les photos sont vérifiés, et vous contactez directement la personne sur WhatsApp.")
      : h('Choisissez une ville ou une commune pour voir les annonces de colocation, de chambres et de logements, et les personnes qui cherchent des colocataires.')) ?></p>
    <?php if ($T && !$ville): ?><div class="cta" style="margin:0 0 1rem"><a class="btn btn--dark" href="/#annonces">Voir les annonces</a><a class="btn" href="/#publier">Publier une annonce</a></div><?php endif; ?>

    <?php if ($ville): ?>
      <?php if ($n): ?>
        <ul class="stats">
          <li><b><?= $n ?></b> annonce<?= $n > 1 ? 's' : '' ?> en ligne</li>
          <?php if ($prices): ?><li>dès <b><?= h(fcfa($prices[0])) ?></b> / pers. / mois</li><?php endif; ?>
          <?php if (count($prices) > 1): ?><li>prix médian <b><?= h(fcfa($prices[intdiv(count($prices), 2)])) ?></b></li><?php endif; ?>
        </ul>
      <?php endif; ?>
      <?php if ($homes): ?><h2><?= h(($T ? $T['pl'] : 'Logements et chambres') . " $at") ?></h2><ul class="grid"><?= implode('', array_map($card, array_slice($homes, 0, 24))) ?></ul><?php endif; ?>
      <?php if ($seeks): ?><h2>Ils cherchent des colocataires <?= h($at) ?></h2><ul class="grid"><?= implode('', array_map($card, array_slice($seeks, 0, 24))) ?></ul><?php endif; ?>
      <?php if (!$n): ?>
        <div class="empty">
          <p><strong>Pas encore d’annonce <?= h(($T ? 'dans cette catégorie ' : '') . $at) ?>.</strong> <?= $T ? 'Propriétaire ou agence ? Publiez votre logement : il sera visible ici et diffusé sur la chaîne WhatsApp Cohabitt.' : 'Publiez votre logement ou votre recherche de colocataires : elle sera visible ici et diffusée sur la chaîne WhatsApp Cohabitt.' ?></p>
          <a class="btn btn--dark" href="/#publier">Publier une annonce</a>
        </div>
      <?php endif; ?>
      <div class="cta"><a class="btn btn--dark" href="<?= h($appUrl) ?>">Chercher <?= h($at) ?></a><a class="btn" href="/#publier">Publier une annonce</a></div>
    <?php endif; ?>

    <h2><?= h('Louer ' . $at) ?></h2>
    <ul class="places">
      <?php foreach (TYPES as $k => $t2): ?><li><a href="<?= h(type_url($k, $ville, $commune)) ?>"<?= $k === $type ? ' aria-current="page"' : '' ?>><?= h($t2['menu']) ?></a></li><?php endforeach; ?>
      <li><a href="<?= h($ville ? place_url($ville, $commune) : '/colocation') ?>"<?= !$T ? ' aria-current="page"' : '' ?>>Colocation</a></li>
    </ul>

    <?php if ($ville === 'Abidjan' || $commune): ?>
      <h2>Communes d’Abidjan</h2>
      <ul class="places">
        <?php foreach (COMMUNES as $c): $k = $count('Abidjan', $c); ?>
          <li><a href="<?= h($link('Abidjan', $c)) ?>"<?= $c === $commune ? ' aria-current="page"' : '' ?>><?= h($c) ?><?= $k ? ' <small>' . $k . '</small>' : '' ?></a></li>
        <?php endforeach; ?>
      </ul>
    <?php endif; ?>
    <?php if (!$ville): ?>
      <h2>Abidjan</h2>
      <ul class="places">
        <li><a href="<?= h($link('Abidjan')) ?>">Tout Abidjan <small><?= $count('Abidjan') ?></small></a></li>
        <?php foreach (COMMUNES as $c): $k = $count('Abidjan', $c); ?><li><a href="<?= h($link('Abidjan', $c)) ?>"><?= h($c) ?><?= $k ? ' <small>' . $k . '</small>' : '' ?></a></li><?php endforeach; ?>
      </ul>
    <?php endif; ?>
    <h2><?= $ville ? 'Autres villes' : 'Autres villes de Côte d’Ivoire' ?></h2>
    <ul class="places">
      <?php foreach (VILLES as $v): if ($v === 'Abidjan' && $ville !== null) continue; if ($v === 'Abidjan') continue; $k = $count($v); ?>
        <li><a href="<?= h($link($v)) ?>"<?= $v === $ville && !$commune ? ' aria-current="page"' : '' ?>><?= h($v) ?><?= $k ? ' <small>' . $k . '</small>' : '' ?></a></li>
      <?php endforeach; ?>
      <?php if ($ville !== null && $ville !== 'Abidjan'): ?><li><a href="<?= h($link('Abidjan')) ?>">Abidjan</a></li><?php endif; ?>
    </ul>

    <section class="faq">
      <h2>Questions fréquentes</h2>
      <?php foreach ($faq as [$q, $a]): ?><details><summary><?= h($q) ?></summary><p><?= $a ?></p></details>
      <?php endforeach; ?>
    </section>
  </main>
  <footer class="wrap">
    <span>© Cohabitt · colocation et logement en Côte d’Ivoire</span>
    <a href="/colocation">Colocation par ville</a><a href="/location/appartement">Appartements à louer</a><a href="/location/studio">Studios à louer</a><a href="/location/maison">Maisons à louer</a><a href="/conseils/">Conseils</a><a href="/guide.html">Comment ça marche</a><a href="/conditions.html">Conditions</a><a href="/confidentialite.html">Confidentialité</a>
  </footer>
<script src="/assets/visites.js?v=1" defer></script>
<script src="/assets/fetes.js?v=2" defer></script>
</body>
</html>
