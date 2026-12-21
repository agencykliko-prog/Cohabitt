// Connexion WhatsApp (compte lié comme un « appareil connecté », comme WhatsApp Web).
import fs from 'node:fs';
import path from 'node:path';
import QRCode from 'qrcode';
import pino from 'pino';
import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  useMultiFileAuthState,
} from 'baileys';
import { config } from './config.js';

const logger = pino({ level: process.env.WA_LOG_LEVEL || 'warn' });
const authDir = path.join(config.dataDir, 'auth');

let sock = null;
let reconnectTimer = null;
export const wa = {
  status: 'starting', // starting | qr | open | closed
  qrDataUrl: null,
  me: null,
  lastError: null,
};

export const getSocket = () => (wa.status === 'open' ? sock : null);

export async function connect() {
  clearTimeout(reconnectTimer);
  fs.mkdirSync(authDir, { recursive: true });
  const { state, saveCreds } = await useMultiFileAuthState(authDir);

  let version;
  try {
    ({ version } = await fetchLatestBaileysVersion());
  } catch {
    /* on garde la version embarquée */
  }

  sock = makeWASocket({
    ...(version ? { version } : {}),
    auth: { creds: state.creds, keys: makeCacheableSignalKeyStore(state.keys, logger) },
    logger,
    browser: Browsers.ubuntu('Chrome'),
    markOnlineOnConnect: false,
    syncFullHistory: false,
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
    if (qr) {
      wa.status = 'qr';
      wa.qrDataUrl = await QRCode.toDataURL(qr, { margin: 1, width: 300 });
      console.log('[whatsapp] QR code prêt : ouvrez /admin pour le scanner');
    }
    if (connection === 'open') {
      wa.status = 'open';
      wa.qrDataUrl = null;
      wa.me = sock.user?.id || null;
      wa.lastError = null;
      console.log(`[whatsapp] connecté en tant que ${wa.me}`);
    }
    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode;
      wa.status = 'closed';
      wa.lastError = lastDisconnect?.error?.message || null;
      if (code === DisconnectReason.loggedOut) {
        console.warn('[whatsapp] session déconnectée depuis le téléphone : nouveau QR code nécessaire');
        fs.rmSync(authDir, { recursive: true, force: true });
        wa.me = null;
        reconnectTimer = setTimeout(connect, 1000);
      } else {
        console.warn(`[whatsapp] connexion fermée (code ${code}), reconnexion dans 5 s`);
        reconnectTimer = setTimeout(connect, 5000);
      }
    }
  });
}

/** Code d'appairage à 8 caractères (alternative au QR : WhatsApp > Appareils connectés > Lier avec un numéro). */
export async function requestPairingCode(phone) {
  if (!sock || wa.status === 'open') throw new Error('Déjà connecté ou socket non prêt');
  return sock.requestPairingCode(String(phone).replace(/\D/g, ''));
}

/** Transforme un lien d'invitation (https://whatsapp.com/channel/XXXX) en identifiant de chaîne. */
export async function resolveChannel(inviteOrJid) {
  const s = getSocket();
  if (!s) throw new Error('WhatsApp non connecté');
  const input = String(inviteOrJid).trim();
  const meta = input.endsWith('@newsletter')
    ? await s.newsletterMetadata('jid', input)
    : await s.newsletterMetadata('invite', input.split('/').filter(Boolean).pop().split('?')[0]);
  if (!meta?.id) throw new Error('Chaîne introuvable : vérifiez le lien');
  // Selon la réponse de WhatsApp, les infos sont à plat ou dans thread_metadata
  const thread = meta.thread_metadata || {};
  const name = meta.name || thread.name?.text || 'Chaîne WhatsApp';
  return { jid: meta.id, name, invite: meta.invite || thread.invite || null };
}

/** Publie dans la chaîne : image + légende si possible, sinon texte seul. */
export async function publish(jid, { caption, image }) {
  const s = getSocket();
  if (!s) throw new Error('WhatsApp non connecté');
  if (image) {
    try {
      const res = await s.sendMessage(jid, { image: { url: image }, caption });
      return res?.key?.id;
    } catch (err) {
      console.warn(`[whatsapp] envoi image échoué (${err.message}), envoi en texte seul`);
    }
  }
  const res = await s.sendMessage(jid, { text: caption });
  return res?.key?.id;
}

export async function logout() {
  try {
    await sock?.logout();
  } catch {
    /* déjà déconnecté */
  }
}
