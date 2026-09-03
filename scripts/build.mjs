import { cp, mkdir, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const source = new URL('../public', import.meta.url);
const output = new URL('../dist', import.meta.url);
const outputPath = fileURLToPath(output);
await mkdir(output, { recursive: true });
await cp(source, output, { recursive: true, force: true });
const files = await readdir(output);
for (const required of ['index.html', 'app.js', 'styles.css']) {
  if (!files.includes(required) || !(await stat(join(outputPath, required))).isFile()) {
    throw new Error(`Build did not produce ${required}.`);
  }
}
console.log(`Built static client to ${outputPath}`);