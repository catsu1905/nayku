// Builds the "ready-made" YouTube player for the app (run by .github/workflows/player-cache.yml).
//
// youtubei.js has to analyse YouTube's ~2 MB player script before it can play music. On Android phones
// that blocks the JS thread for 10-15 s the first time (Sentry REACT-NATIVE-10, 1,055 users, 30/11/2026).
// The result is a small file (~70 KB) tagged with the library version, so it is built here once and the app
// downloads it instead (src/music/ytCache.ts → FileCache.fetchRemote).
//
// Usage: node player-cache.mjs <out dir>   (run from a folder where youtubei.js is installed)
// Output: <out dir>/v<youtubei.js version>/<player id>
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const out = process.argv[2];
if (!out) {
  console.error('usage: node player-cache.mjs <out dir>');
  process.exit(1);
}

const require = createRequire(join(process.cwd(), 'package.json'));
const version = require('youtubei.js/package.json').version;
const { Innertube } = await import(require.resolve('youtubei.js'));

const dir = join(out, `v${version}`);
mkdirSync(dir, { recursive: true });

const written = [];
// Same shape as youtubei.js' ICache; only the player (8 hex digits) is kept
class DirCache {
  cache_dir = 'youtubei';
  async get(key) {
    return undefined; // always analyse fresh
  }
  async set(key, value) {
    if (!/^[0-9a-f]{8}$/i.test(key)) return;
    writeFileSync(join(dir, key), new Uint8Array(value));
    written.push(`${key} (${Math.round(value.byteLength / 1024)} KB)`);
  }
  async remove() {}
}

const t0 = Date.now();
await Innertube.create({ cache: new DirCache() });
if (!written.length) {
  console.error('No player was written: youtubei.js did not analyse a player.');
  process.exit(1);
}
console.log(`youtubei.js ${version}: wrote ${written.join(', ')} in ${Date.now() - t0} ms`);
if (!existsSync(dir)) process.exit(1);
