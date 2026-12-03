// Builds the "ready-made" YouTube player for the app (run by .github/workflows/player-cache.yml).
//
// youtubei.js has to analyse YouTube's ~2 MB player script before it can play music. On Android phones
// that blocks the JS thread for 10-15 s the first time (Sentry REACT-NATIVE-10, 1,055 users, 30/11/2026).
// The result is a small file (~70 KB) tagged with the library version, so it is built here once and the app
// downloads it instead (src/music/ytCache.ts → FileCache.fetchRemote).
//
// Besides YouTube's current player, it also builds the players that phones asked for and did not find (404). Their
// ids come from the Supabase table player_wanted (filled from the device logs by pg_cron), read with the public key.
//
// Usage: node player-cache.mjs <out dir>   (run from a folder where youtubei.js is installed)
// Env:   SUPABASE_URL, SUPABASE_KEY (public publishable key) - optional; without them only the current player is built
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
const cache = new DirCache();
await Innertube.create({ cache });

// Players that phones are asking for right now (older ones are still served by YouTube for a while)
async function wantedIds() {
  const { SUPABASE_URL, SUPABASE_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_KEY) return [];
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/player_wanted?select=player_id&order=devices.desc`, {
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rows = await res.json();
    return rows.map((r) => String(r.player_id)).filter((id) => /^[0-9a-f]{8}$/.test(id));
  } catch (e) {
    console.warn(`Could not read player_wanted (${e}); building only the current player.`);
    return [];
  }
}

const { Player } = await import(require.resolve('youtubei.js'));
for (const id of await wantedIds()) {
  if (written.some((w) => w.startsWith(id))) continue; // the current player was just built
  // 60 s per player: a broken one must not hold up the others. The timer is cleared so it cannot keep Node running.
  let timer;
  try {
    await Promise.race([
      Player.create(cache, fetch, undefined, id),
      new Promise((_, rej) => {
        timer = setTimeout(() => rej(new Error('timeout after 60 s')), 60000);
      }),
    ]);
  } catch (e) {
    console.warn(`Player ${id} skipped: ${e?.message ?? e}`);
  } finally {
    clearTimeout(timer);
  }
}
if (!written.length) {
  console.error('No player was written: youtubei.js did not analyse a player.');
  process.exit(1);
}
console.log(`youtubei.js ${version}: wrote ${written.join(', ')} in ${Date.now() - t0} ms`);
if (!existsSync(dir)) process.exit(1);
