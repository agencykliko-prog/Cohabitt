// Cohabitt — envoi du code de confirmation (e-mail ou WhatsApp) (Supabase Edge Function « send-otp »)
//
// Le code (6 caractères alphanumériques, valable 5 minutes, 10 par e-mail) est généré ici, côté serveur.
// La base n'en garde qu'une empreinte HMAC-SHA256 salée (fonction otp_issue), liée à l'identifiant
// de l'inscription en cours (flow), renvoyé au site. Vérification dans la base (otp_check) :
// 3 essais au plus, puis code invalidé ; code supprimé dès qu'il est validé (usage unique).
//
// Fournisseur d'envoi, choisi automatiquement selon les secrets définis
// (Supabase → Edge Functions → Secrets) :
//   E-mail (prioritaire) : boîte du domaine, en SMTP sécurisé (port 465)
//        SMTP_USER (adresse d'envoi), SMTP_PASS (mot de passe de la boîte),
//        SMTP_HOST (défaut smtp.hostinger.com), SMTP_REPLY_TO (défaut support@cohabitt.com)
//        Le code part uniquement à l'e-mail du compte, jamais à une autre adresse. Voir CODE-EMAIL.md
//   A. API officielle WhatsApp Cloud (Meta) :
//        WHATSAPP_TOKEN, WHATSAPP_PHONE_ID, WHATSAPP_TEMPLATE (modèle « Authentification »),
//        WHATSAPP_LANG (défaut fr)
//   B. Pont WhatsApp auto-hébergé (dossier whatsapp-bridge/) :
//        WA_BRIDGE_URL, WA_BRIDGE_SECRET
//   Aucun des trois : le code (6 caractères) est généré ici et renvoyé au site,
//        qui l'affiche à l'écran pour que la personne le saisisse. Pour l'interdire : OTP_DEMO=off
//
// Inscription / connexion : le site envoie aussi l'e-mail et le mode (« new » ou « login »).
//   new   : refusé si le numéro a déjà un compte (exists) ou si l'e-mail est pris (email_taken)
//   login : refusé si aucun compte (no_account) ou si l'e-mail ne correspond pas (email_mismatch)
// Code par e-mail : sans mode, il part à l'e-mail enregistré du compte (sinon email_needed) ;
//   un ancien compte sans e-mail passe par le support (no_email), pour que personne ne puisse y rattacher le sien.
import { createClient } from 'npm:@supabase/supabase-js@2';
import nodemailer from 'npm:nodemailer@7';

const env = (k: string) => Deno.env.get(k) || '';
const CORS = {
  'Access-Control-Allow-Origin': env('SITE_ORIGIN') || '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'apikey, content-type, authorization, x-client-info',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const RESEND_S = 60;        // délai entre deux envois pour un même numéro
const PER_TEL_HOUR = 5;     // envois max par numéro et par heure
const PER_IP_HOUR = 15;     // envois max par adresse IP et par heure
const CODE_MINUTES = 5;     // validité du code
const EMAIL_MINUTES = 10;   // un e-mail peut mettre un peu plus de temps à arriver
// Une seule adresse, sans caractère qui permettrait d'en glisser une autre (virgule, chevrons…)
const EMAIL_RE = /^[^\s@<>,;:"()[\]\\]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/;

// Alphabet sans caractères ambigus (pas de 0/O, 1/I) : 32 symboles, tirage uniforme
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function randomCode(len = 6) {
  const b = new Uint8Array(len);
  crypto.getRandomValues(b);
  return [...b].map(x => ALPHABET[x & 31]).join('');
}

function provider() {
  if (env('SMTP_USER') && env('SMTP_PASS')) return 'email';
  if (env('WHATSAPP_TOKEN') && env('WHATSAPP_PHONE_ID') && env('WHATSAPP_TEMPLATE')) return 'meta';
  if (env('WA_BRIDGE_URL') && env('WA_BRIDGE_SECRET')) return 'bridge';
  return env('OTP_DEMO') === 'off' ? 'none' : 'screen';
}

async function sendEmail(to: string, code: string) {
  const from = env('SMTP_USER');
  const mail = nodemailer.createTransport({
    host: env('SMTP_HOST') || 'smtp.hostinger.com', port: 465, secure: true,
    auth: { user: from, pass: env('SMTP_PASS') },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000,
  });
  try {
    await mail.sendMail({
      from: { name: 'Cohabitt', address: from },
      to: { name: '', address: to },
      replyTo: env('SMTP_REPLY_TO') || 'support@cohabitt.com',
      subject: `${code} est votre code Cohabitt`,
      text: `Votre code de confirmation Cohabitt : ${code}\n\nIl est valable ${EMAIL_MINUTES} minutes et ne sert qu'une fois.\nNe le donnez à personne : l'équipe Cohabitt ne vous le demandera jamais.\n\nVous n'avez rien demandé ? Ignorez cet e-mail.\n\nCohabitt · cohabitt.com`,
      html: `<!doctype html><html lang="fr"><body style="margin:0;background:#FAF9F3;padding:32px 16px;font-family:Arial,Helvetica,sans-serif;color:#1F3D2B">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:440px;background:#ffffff;border-radius:16px"><tr><td style="padding:32px">
<img src="https://cohabitt.com/assets/cohabitt-icon-512.png" width="44" height="44" alt="Cohabitt" style="display:block;border-radius:10px">
<h1 style="font-size:22px;line-height:1.3;margin:24px 0 8px">Votre code de confirmation</h1>
<p style="font-size:16px;line-height:1.5;margin:0 0 20px">Saisissez-le sur Cohabitt pour continuer.</p>
<p style="font-size:32px;font-weight:bold;letter-spacing:8px;text-align:center;background:#C9E07A;border-radius:12px;padding:18px 8px;margin:0 0 20px">${code}</p>
<p style="font-size:14px;line-height:1.5;margin:0 0 12px">Il est valable ${EMAIL_MINUTES} minutes et ne sert qu’une fois. Ne le donnez à personne : l’équipe Cohabitt ne vous le demandera jamais.</p>
<p style="font-size:14px;line-height:1.5;margin:0">Vous n’avez rien demandé ? Ignorez cet e-mail.</p>
</td></tr></table></td></tr></table></body></html>`,
    });
  } finally { mail.close(); }
}

async function sendMeta(tel: string, code: string) {
  const body: Record<string, unknown> = {
    messaging_product: 'whatsapp',
    to: '225' + tel,
    type: 'template',
    template: {
      name: env('WHATSAPP_TEMPLATE'),
      language: { code: env('WHATSAPP_LANG') || 'fr' },
      components: [
        { type: 'body', parameters: [{ type: 'text', text: code }] },
        // Les modèles « Authentification » de Meta ont un bouton « Copier le code »
        ...(env('WHATSAPP_COPY_BUTTON') === 'off' ? [] : [{ type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: code }] }]),
      ],
    },
  };
  const r = await fetch(`https://graph.facebook.com/v21.0/${env('WHATSAPP_PHONE_ID')}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env('WHATSAPP_TOKEN')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`meta ${r.status} ${(await r.text()).slice(0, 200)}`);
}

async function sendBridge(tel: string, code: string) {
  const r = await fetch(env('WA_BRIDGE_URL').replace(/\/+$/, '') + '/webhook/otp', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env('WA_BRIDGE_SECRET')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ tel: '225' + tel, code, minutes: CODE_MINUTES }),
  });
  if (!r.ok) throw new Error(`bridge ${r.status} ${(await r.text()).slice(0, 200)}`);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method === 'GET') return json({ mode: provider() });   // état du service (centre de contrôle), sans secret
  if (req.method !== 'POST') return json({ error: 'method' }, 405);

  const { tel, email: rawEmail, mode: flow } = await req.json().catch(() => ({ tel: '' }));
  if (!/^0[0-9]{9}$/.test(String(tel || ''))) return json({ error: 'bad_tel' }, 400);
  const email = String(rawEmail || '').trim().toLowerCase();
  if ((flow === 'new' || flow === 'login') && (email.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))) return json({ error: 'bad_email' }, 400);

  const mode = provider();
  if (mode === 'none') return json({ error: 'not_configured' }, 503);

  const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
  const now = Date.now();
  let dest = email;   // destinataire du code par e-mail

  // Inscription : numéro libre et e-mail libre · Connexion : compte existant et e-mail correspondant
  if (flow === 'new' || flow === 'login') {
    const { data: acc } = await db.from('accounts').select('tel, email').eq('tel', tel).maybeSingle();
    if (flow === 'new' && acc) return json({ error: 'exists' }, 409);
    if (flow === 'login' && !acc) return json({ error: 'no_account' }, 404);
    if (flow === 'login' && !acc.email && mode === 'email') return json({ error: 'no_email' }, 403);
    if (flow === 'login' && acc.email && acc.email.toLowerCase() !== email) return json({ error: 'email_mismatch' }, 403);
    const { data: other } = await db.from('accounts').select('tel').eq('email', email).neq('tel', tel).limit(1);
    if (other && other.length) return json({ error: 'email_taken' }, 409);
  } else if (mode === 'email') {
    const { data: acc } = await db.from('accounts').select('email').eq('tel', tel).maybeSingle();
    if (!acc) return json({ error: 'email_needed' }, 409);
    if (!acc.email) return json({ error: 'no_email' }, 403);
    dest = acc.email.toLowerCase();
  }
  if (mode === 'email' && !EMAIL_RE.test(dest)) return json({ error: 'bad_email' }, 400);

  // Limite par adresse IP
  const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'inconnue';
  const { data: ipRow } = await db.from('otp_ips').select('*').eq('ip', ip).maybeSingle();
  const ipFresh = !ipRow || now - Date.parse(ipRow.window_start) > 3600e3;
  if (!ipFresh && ipRow.sent_count >= PER_IP_HOUR) return json({ error: 'too_many', retry_in: 3600 }, 429);

  // Limite par numéro
  const { data: row } = await db.from('otp_codes').select('*').eq('tel', tel).maybeSingle();
  if (row) {
    const since = (now - Date.parse(row.last_sent_at)) / 1000;
    if (since < RESEND_S) return json({ error: 'too_soon', retry_in: Math.ceil(RESEND_S - since) }, 429);
    if (now - Date.parse(row.window_start) < 3600e3 && row.sent_count >= PER_TEL_HOUR) return json({ error: 'too_many', retry_in: 3600 }, 429);
  }

  const code = randomCode();
  const minutes = mode === 'email' ? EMAIL_MINUTES : CODE_MINUTES;
  try {
    if (mode === 'email') await sendEmail(dest, code);
    if (mode === 'meta') await sendMeta(tel, code);
    if (mode === 'bridge') await sendBridge(tel, code);
  } catch (e) {
    console.error('envoi du code impossible', String(e));
    return json({ error: 'send_failed' }, 502);
  }

  const fresh = !row || now - Date.parse(row.window_start) >= 3600e3;
  // Compteurs d'envoi, puis empreinte du code (HMAC salé, côté base) liée à une nouvelle inscription
  await db.from('otp_codes').upsert({
    tel,
    code_hash: '',
    expires_at: new Date(now).toISOString(),
    attempts: 0,
    sent_count: fresh ? 1 : row.sent_count + 1,
    window_start: fresh ? new Date(now).toISOString() : row.window_start,
    last_sent_at: new Date(now).toISOString(),
  });
  const { data: flowId, error: issueErr } = await db.rpc('otp_issue', { p_tel: tel, p_code: code, p_minutes: minutes });
  if (issueErr || !flowId) { console.error('enregistrement du code impossible', issueErr?.message); return json({ error: 'server' }, 500); }
  await db.from('otp_ips').upsert({
    ip,
    window_start: ipFresh ? new Date(now).toISOString() : ipRow.window_start,
    sent_count: ipFresh ? 1 : ipRow.sent_count + 1,
  });

  return json({ ok: true, flow: flowId, retry_in: RESEND_S, minutes, via: mode, ...(mode === 'screen' ? { screen: true, demo: true, code } : {}) });
});
