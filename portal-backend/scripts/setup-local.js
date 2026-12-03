import { copyFileSync, existsSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const example = new URL('config/.env.local.example', root);
const dest = new URL('config/.env.local', root);

if (existsSync(dest)) {
  console.log('portal: existing config/.env.local kept');
} else {
  copyFileSync(example, dest);
  console.log('portal: created local configuration at config/.env.local');
}
