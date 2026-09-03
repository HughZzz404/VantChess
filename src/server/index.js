import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPlatform } from './app.js';

const root = fileURLToPath(new URL('../..', import.meta.url));
const invitationCodes = (process.env.XCHESS_INVITE_CODES ?? process.env.CHESS_PLATFORM_INVITE_CODES ?? '').split(',').map((code) => code.trim()).filter(Boolean);
const platform = await createPlatform({
  dataFile: process.env.CHESS_PLATFORM_DATA_FILE ?? join(root, 'data', 'platform.json'),
  publicDirectory: join(root, 'public'),
  invitationCodes,
});
const url = await platform.listen(Number(process.env.PORT ?? 3000), process.env.HOST ?? '127.0.0.1');
console.log(`XCHESS listening at ${url}`);
console.log(invitationCodes.length ? `${invitationCodes.length} invitation code(s) loaded.` : 'No invitation codes loaded; registration is unavailable until CHESS_PLATFORM_INVITE_CODES is configured.');

async function stop(signal) {
  console.log(`Received ${signal}; stopping server.`);
  await platform.close();
  process.exit(0);
}
process.once('SIGINT', () => void stop('SIGINT'));
process.once('SIGTERM', () => void stop('SIGTERM'));