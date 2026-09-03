import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { spawn } from 'node:child_process';

const directories = ['src', 'public', 'test', 'scripts'];
/** @type {string[]} */
const files = [];
async function collect(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) await collect(path);
    else if (entry.isFile() && (path.endsWith('.js') || path.endsWith('.mjs'))) files.push(path);
  }
}
for (const directory of directories) await collect(directory);
for (const file of files) {
  await new Promise((resolveCheck, rejectCheck) => {
    const child = spawn(process.execPath, ['--check', file], { stdio: 'inherit' });
    child.once('error', rejectCheck);
    child.once('exit', (code) => code === 0 ? resolveCheck(undefined) : rejectCheck(new Error(`Source check failed: ${file}`)));
  });
}
console.log(`Checked ${files.length} JavaScript modules for valid module and JSDoc-backed contract syntax.`);