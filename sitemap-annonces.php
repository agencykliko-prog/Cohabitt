<?php
// Cohabitt — plan du site des annonces en ligne (servi à l'adresse /sitemap-annonces.xml, voir .htaccess)
// Généré à chaque demande depuis Supabase : une annonce publiée y apparaît aussitôt, une annonce
// expirée, louée ou retirée en disparaît.
declare(strict_types=1);

const SB_URL = 'https://nwavbauqfmgliknjowwa.supabase.co';
const SB_KEY = 'sb_publishable_1e2GYZmpcWHUfJ6iBwFpUg_jjosKYhF';   // clé publique (lecture seule, déjà dans script.js)
const SITE = 'https://cohabitt.com';

function slug(string $s): string {
  $s = strtr(mb_strtolower($s, 'UTF-8'), ['à'=>'a','â'=>'a','ä'=>'a','á'=>'a','ç'=>'c','é'=>'e','è'=>'e','ê'=>'e','ë'=>'e','î'=>'i','ï'=>'i','í'=>'i','ô'=>'o','ö'=>'o','ó'=>'o','ù'=>'u','û'=>'u','ü'=>'u','ú'=>'u','ÿ'=>'y','œ'=>'oe','æ'=>'ae','’'=>'-',"'"=>'-']);
  $s = trim((string) preg_replace('/[^a-z0-9]+/', '-', $s), '-');
  return rtrim(substr($s, 0, 70), '-') ?: 'annonce';
}

// Recherche de colocataires : titre automatique (même règle que seekTitle dans script.js)
function titre(string $kind, string $title, ?string $prenom, $besoin, string $lieu): string {
  if ($kind !== 'recherche') return $title;
  $p = preg_split('/\s+/u', trim((string) $prenom))[0] ?: 'Quelqu’un';
  $n = max(1, (int) $besoin);
  return "$p cherche $n colocataire" . ($n > 1 ? 's' : '') . " à $lieu";
}

$q = http_build_query([
  'select' => 'id,title,created_at,ville,commune,kind,data->>type,data->>prenom,data->>besoin', 'status' => 'eq.published', 'demo' => 'eq.false',
  'until' => 'gt.' . gmdate('Y-m-d\TH:i:s\Z'), 'order' => 'created_at.desc', 'limit' => '5000',
]);
$ch = curl_init(SB_URL . '/rest/v1/listings?' . $q);
curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 8, CURLOPT_HTTPHEADER => ['apikey: ' . SB_KEY, 'Accept: application/json']]);
$raw = curl_exec($ch);
$code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
curl_close($ch);
$rows = ($raw !== false && $code < 300) ? json_decode((string) $raw, true) : null;
if (!is_array($rows)) { http_response_code(503); header('Retry-After: 300'); exit; }

header('Content-Type: application/xml; charset=utf-8');
header('Cache-Control: public, max-age=900');
echo '<?xml version="1.0" encoding="UTF-8"?>' . "\n" . '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' . "\n";
$lieux = ['/colocation' => gmdate('Y-m-d'), '/colocation/abidjan' => gmdate('Y-m-d')];
$TYPEMAP = ['appartement' => ['Appartement', 'Duplex'], 'studio' => ['Studio'], 'maison' => ['Villa', 'Maison'], 'chambre' => ['Chambre']];
foreach (array_keys($TYPEMAP) as $t) { $lieux["/location/$t"] = gmdate('Y-m-d'); $lieux["/location/$t/abidjan"] = gmdate('Y-m-d'); }
foreach ($rows as $r) {
  $day = gmdate('Y-m-d', strtotime((string) $r['created_at']));
  $v = '/colocation/' . slug((string) $r['ville']);
  $lieux[$v] = max($lieux[$v] ?? '', $day);
  if ((string) $r['ville'] === 'Abidjan' && !empty($r['commune'])) { $c = $v . '/' . slug((string) $r['commune']); $lieux[$c] = max($lieux[$c] ?? '', $day); }
  $rt = (string) ($r['type'] ?? '');
  foreach ($TYPEMAP as $t => $m) {
    if (($r['kind'] ?? '') === 'recherche' || !(in_array($rt, $m, true) || ($t === 'chambre' && ($r['kind'] ?? '') === 'coloc'))) continue;
    $tv = "/location/$t/" . slug((string) $r['ville']);
    $lieux[$tv] = max($lieux[$tv] ?? '', $day);
    if ((string) $r['ville'] === 'Abidjan' && !empty($r['commune'])) { $tc = $tv . '/' . slug((string) $r['commune']); $lieux[$tc] = max($lieux[$tc] ?? '', $day); }
  }
}
foreach ($lieux as $p => $day) {
  echo '  <url><loc>' . SITE . htmlspecialchars($p, ENT_XML1) . '</loc><lastmod>' . $day . '</lastmod><changefreq>daily</changefreq><priority>0.8</priority></url>' . "\n";
}
foreach ($rows as $r) {
  $loc = SITE . '/annonce/' . rawurlencode((string) $r['id']) . '/' . slug(titre((string) ($r['kind'] ?? ''), (string) $r['title'], $r['prenom'] ?? '', $r['besoin'] ?? 1, (string) (($r['commune'] ?? '') ?: $r['ville'])));
  echo '  <url><loc>' . htmlspecialchars($loc, ENT_XML1) . '</loc><lastmod>' . gmdate('Y-m-d', strtotime((string) $r['created_at'])) . '</lastmod><changefreq>weekly</changefreq><priority>0.7</priority></url>' . "\n";
}
echo '</urlset>' . "\n";
