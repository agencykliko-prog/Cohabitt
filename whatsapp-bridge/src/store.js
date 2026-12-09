// Persistance simple sur disque (JSON) : réglages, file d'attente, historique.
// Survit aux redémarrages ; écriture atomique (fichier temporaire + rename).
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

const file = path.join(config.dataDir, 'state.json');

const empty = () => ({
  channel: null, // { jid, name, invite }
  queue: [], // { annonceId, payload, attempts, nextTryAt, createdAt, lastError }
  failed: [], // jobs abandonnés après maxAttempts
  sent: {}, // annonceId -> { at, messageId }
});

let state = empty();

export function load() {
  fs.mkdirSync(config.dataDir, { recursive: true });
  if (fs.existsSync(file)) {
    state = { ...empty(), ...JSON.parse(fs.readFileSync(file, 'utf8')) };
  }
  return state;
}

export function save() {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
  fs.renameSync(tmp, file);
}

export const getState = () => state;

export function setChannel(channel) {
  state.channel = channel;
  save();
}

/** Ajoute une annonce à la file. Retourne false si déjà publiée ou déjà en attente. */
export function enqueue(annonceId, payload) {
  const id = String(annonceId);
  if (state.sent[id] || state.queue.some((j) => j.annonceId === id)) return false;
  state.queue.push({ annonceId: id, payload, attempts: 0, nextTryAt: 0, createdAt: Date.now(), lastError: null });
  save();
  return true;
}

export function nextJob(now = Date.now()) {
  return state.queue.find((j) => j.nextTryAt <= now) || null;
}

export function markSent(job, messageId) {
  state.queue = state.queue.filter((j) => j !== job);
  state.sent[job.annonceId] = { at: Date.now(), messageId: messageId || null };
  // On garde les 5000 derniers identifiants pour éviter que le fichier grossisse sans fin
  const ids = Object.keys(state.sent);
  if (ids.length > 5000) {
    ids.sort((a, b) => state.sent[a].at - state.sent[b].at).slice(0, ids.length - 5000).forEach((k) => delete state.sent[k]);
  }
  save();
}

export function markFailed(job, error) {
  job.attempts += 1;
  job.lastError = String(error?.message || error);
  if (job.attempts >= config.maxAttempts) {
    state.queue = state.queue.filter((j) => j !== job);
    state.failed.push({ ...job, failedAt: Date.now() });
    state.failed = state.failed.slice(-200);
  } else {
    // backoff : 30 s, 1 min, 2 min, 4 min...
    job.nextTryAt = Date.now() + 30_000 * 2 ** (job.attempts - 1);
  }
  save();
}

export function retryFailed() {
  const n = state.failed.length;
  for (const j of state.failed) state.queue.push({ ...j, attempts: 0, nextTryAt: 0, lastError: null });
  state.failed = [];
  save();
  return n;
}
