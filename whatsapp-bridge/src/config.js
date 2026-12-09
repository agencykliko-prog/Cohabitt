import path from 'node:path';

const num = (v, d) => (v === undefined || v === '' ? d : Number(v));

export const config = {
  port: num(process.env.PORT, 3000),
  // Secret partagé avec le SaaS (signature HMAC ou Bearer)
  webhookSecret: process.env.WEBHOOK_SECRET || '',
  // Mot de passe de la page /admin (utilisateur : admin)
  adminPassword: process.env.ADMIN_PASSWORD || '',
  dataDir: path.resolve(process.env.DATA_DIR || './data'),
  // Délai minimum entre deux publications (limite le risque de blocage)
  minIntervalMs: num(process.env.MIN_INTERVAL_MS, 8000),
  maxAttempts: num(process.env.MAX_ATTEMPTS, 5),
  currency: process.env.CURRENCY || 'FCFA',
  siteName: process.env.SITE_NAME || '',
};

export function assertConfig() {
  const missing = [];
  if (!config.webhookSecret || config.webhookSecret.length < 16) missing.push('WEBHOOK_SECRET (16 caractères min.)');
  if (!config.adminPassword || config.adminPassword.length < 8) missing.push('ADMIN_PASSWORD (8 caractères min.)');
  if (missing.length) {
    console.error(`Configuration manquante : ${missing.join(', ')}. Copiez .env.example vers .env et remplissez-le.`);
    process.exit(1);
  }
}
