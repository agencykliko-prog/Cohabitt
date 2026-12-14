import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { config, assertConfig } from './config.js';
import * as store from './store.js';
import { normalize, buildCaption } from './format.js';
import { wa, connect, publish, resolveChannel, requestPairingCode, logout } from './whatsapp.js';

assertConfig();
store.load();

const app = express();
app.disable('x-powered-by');
// On garde le corps brut pour vérifier la signature HMAC
app.use(express.json({ limit: '1mb', verify: (req, _res, buf) => (req.rawBody = buf) }));

const safeEqual = (a, b) => {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
};

// ---------- Authentification du webhook ----------
// Deux méthodes acceptées :
//  1. X-Signature: sha256=<hmac_sha256_hex(corps_brut, WEBHOOK_SECRET)>   (recommandé)
//  2. Authorization: Bearer <WEBHOOK_SECRET>                              (plus simple)
function verifyWebhook(req, res, next) {
  const sig = req.get('x-signature');
  if (sig) {
    const expected = 'sha256=' + crypto.createHmac('sha256', config.webhookSecret).update(req.rawBody || '').digest('hex');
    if (safeEqual(sig, expected)) return next();
  }
  const auth = req.get('authorization');
  if (auth && safeEqual(auth, `Bearer ${config.webhookSecret}`)) return next();
  return res.status(401).json({ error: 'signature invalide' });
}

// ---------- Authentification admin (Basic auth, utilisateur « admin ») ----------
function adminAuth(req, res, next) {
  const [scheme, encoded] = (req.get('authorization') || '').split(' ');
  if (scheme === 'Basic' && encoded) {
    const [user, ...rest] = Buffer.from(encoded, 'base64').toString().split(':');
    if (user === 'admin' && safeEqual(rest.join(':'), config.adminPassword)) return next();
  }
  res.set('WWW-Authenticate', 'Basic realm="WhatsApp bridge"').status(401).send('Authentification requise');
}

// ---------- Webhook appelé par le SaaS ----------
app.post('/webhook/annonce', verifyWebhook, (req, res) => {
  const annonce = normalize(req.body || {});
  if (!annonce.id || !annonce.titre) {
    return res.status(400).json({ error: 'champs requis : id et titre' });
  }
  const added = store.enqueue(annonce.id, annonce);
  console.log(`[webhook] annonce ${annonce.id} ${added ? 'mise en file' : 'ignorée (déjà traitée)'}`);
  res.status(202).json({ ok: true, queued: added, duplicate: !added });
});

// ---------- Code de vérification (appelé par la fonction Supabase « send-otp ») ----------
// Corps : { tel: "22507XXXXXXXX", code: "123456", minutes: 10 }. Envoi immédiat, sans file d'attente.
app.post('/webhook/otp', verifyWebhook, async (req, res) => {
  const tel = String(req.body?.tel || '').replace(/\D/g, '');
  const code = String(req.body?.code || '');
  const minutes = Math.min(60, Math.max(1, Number(req.body?.minutes) || 10));
  if (!/^225\d{10}$/.test(tel) || !/^\d{6}$/.test(code)) return res.status(400).json({ error: 'tel ou code invalide' });
  if (wa.status !== 'open') return res.status(503).json({ error: 'WhatsApp non connecté' });
  try {
    await publish(`${tel}@s.whatsapp.net`, {
      caption: `*${code}* est votre code de vérification Cohabitt.\nIl expire dans ${minutes} minutes. Ne le communiquez à personne : Cohabitt ne vous le demandera jamais.`,
    });
    console.log(`[otp] code envoyé à +${tel.slice(0, 5)}…${tel.slice(-2)}`);
    res.json({ ok: true });
  } catch (err) {
    console.error(`[otp] envoi impossible : ${err.message}`);
    res.status(502).json({ error: 'envoi impossible' });
  }
});

app.get('/health', (_req, res) => {
  const s = store.getState();
  res.json({ ok: true, whatsapp: wa.status, channel: !!s.channel, queue: s.queue.length, failed: s.failed.length });
});

// ---------- Administration ----------
const adminHtml = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'admin.html'), 'utf8');
app.get('/admin', adminAuth, (_req, res) => res.type('html').send(adminHtml));

app.get('/admin/api/status', adminAuth, (_req, res) => {
  const s = store.getState();
  const recent = Object.entries(s.sent)
    .sort((a, b) => b[1].at - a[1].at)
    .slice(0, 10)
    .map(([id, v]) => ({ id, at: v.at }));
  res.json({
    whatsapp: { status: wa.status, qr: wa.qrDataUrl, me: wa.me, lastError: wa.lastError },
    channel: s.channel,
    queue: s.queue.map(({ annonceId, attempts, lastError }) => ({ annonceId, attempts, lastError })),
    failed: s.failed.map(({ annonceId, attempts, lastError }) => ({ annonceId, attempts, lastError })),
    recent,
  });
});

const wrap = (fn) => async (req, res) => {
  try {
    res.json(await fn(req));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
};

app.post('/admin/api/channel', adminAuth, wrap(async (req) => {
  const channel = await resolveChannel(req.body?.invite || '');
  store.setChannel(channel);
  return { ok: true, channel };
}));

app.post('/admin/api/pairing-code', adminAuth, wrap(async (req) => ({ code: await requestPairingCode(req.body?.phone || '') })));

app.post('/admin/api/test', adminAuth, wrap(async () => {
  const s = store.getState();
  if (!s.channel) throw new Error('Aucune chaîne configurée');
  await publish(s.channel.jid, { caption: '✅ Test de connexion : les nouvelles annonces seront publiées ici automatiquement.' });
  return { ok: true };
}));

app.post('/admin/api/retry-failed', adminAuth, wrap(async () => ({ requeued: store.retryFailed() })));

app.post('/admin/api/logout', adminAuth, wrap(async () => {
  await logout();
  return { ok: true };
}));

// ---------- Worker : publie la file une annonce à la fois ----------
let lastSentAt = 0;
let busy = false;
setInterval(async () => {
  if (busy || wa.status !== 'open') return;
  const s = store.getState();
  if (!s.channel || Date.now() - lastSentAt < config.minIntervalMs) return;
  const job = store.nextJob();
  if (!job) return;
  busy = true;
  try {
    const messageId = await publish(s.channel.jid, { caption: buildCaption(job.payload), image: job.payload.image });
    store.markSent(job, messageId);
    console.log(`[worker] annonce ${job.annonceId} publiée dans « ${s.channel.name} »`);
  } catch (err) {
    store.markFailed(job, err);
    console.error(`[worker] échec annonce ${job.annonceId} : ${err.message}`);
  } finally {
    lastSentAt = Date.now();
    busy = false;
  }
}, 1000);

app.listen(config.port, (err) => {
  if (err) {
    // Port déjà pris : sans cet arrêt, deux instances se disputeraient la même session WhatsApp
    console.error(`Impossible d'écouter sur le port ${config.port} (${err.code || err.message}). Une autre instance tourne-t-elle déjà ?`);
    process.exit(1);
  }
  console.log(`Bridge démarré : http://localhost:${config.port}/admin`);
  connect().catch((err) => console.error('[whatsapp] démarrage impossible :', err));
});
