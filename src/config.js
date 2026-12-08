import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { networkInterfaces } from 'node:os';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const envFile = join(ROOT, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

export const config = {
  port: Number(process.env.PORT || 3000),
  host: process.env.HOST || '0.0.0.0',
  dbFile: process.env.DB_FILE ? resolve(ROOT, process.env.DB_FILE) : join(ROOT, 'data', 'randevu.db'),
  backupDir: process.env.BACKUP_DIR ? resolve(ROOT, process.env.BACKUP_DIR) : join(ROOT, 'yedek'),
  publicUrl: (process.env.PUBLIC_URL || '').replace(/\/+$/, ''),
  // Cloudflare Tunnel aynı bilgisayarda çalışır; yalnız ondan gelen X-Forwarded-* başlıklarına güven
  trustProxy: process.env.TRUST_PROXY === '1' ? ['127.0.0.1', '::1'] : false,
};

export function lanAddress() {
  for (const list of Object.values(networkInterfaces())) {
    for (const i of list ?? []) {
      if (i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.')) return i.address;
    }
  }
  return 'localhost';
}
