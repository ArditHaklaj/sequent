import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const settings = readFileSync('.env.example', 'utf8')
  .replace('ADMIN_PASSWORD=', 'ADMIN_PASSWORD=' + randomBytes(24).toString('base64url'))
  .replace('REGISTRY_MODE=local', 'REGISTRY_MODE=compellio');
try {
  writeFileSync('.env', settings, { flag: 'wx', mode: 0o600 });
  console.log('Created private .env for Compellio. Use admin and ADMIN_PASSWORD from .env.');
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
  console.log('Kept existing .env.');
}
