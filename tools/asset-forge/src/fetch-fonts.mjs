// Downloads the two OFL fonts used by MOBOP into tools/asset-forge/fonts.
import { mkdir, writeFile, access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'fonts');
const fonts = {
  'LilitaOne-Regular.ttf': 'https://raw.githubusercontent.com/google/fonts/main/ofl/lilitaone/LilitaOne-Regular.ttf',
  'Nunito-700.ttf': 'https://cdn.jsdelivr.net/fontsource/fonts/nunito@latest/latin-700-normal.ttf',
  'Nunito-800.ttf': 'https://cdn.jsdelivr.net/fontsource/fonts/nunito@latest/latin-800-normal.ttf',
  'Nunito-900.ttf': 'https://cdn.jsdelivr.net/fontsource/fonts/nunito@latest/latin-900-normal.ttf',
  'OFL-LilitaOne.txt': 'https://raw.githubusercontent.com/google/fonts/main/ofl/lilitaone/OFL.txt',
  'OFL-Nunito.txt': 'https://raw.githubusercontent.com/google/fonts/main/ofl/nunito/OFL.txt',
};

await mkdir(dir, { recursive: true });
for (const [name, url] of Object.entries(fonts)) {
  const file = path.join(dir, name);
  try { await access(file); continue; } catch { /* download */ }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  await writeFile(file, Buffer.from(await res.arrayBuffer()));
  console.log('fetched', name);
}
