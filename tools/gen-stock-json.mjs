#!/usr/bin/env node
// Generate stock.json (the board -> stock-OpenWrt image map the Settings
// "Back to stock OpenWrt" button reads) from the `stock` release assets.
// Requires the `gh` CLI, authenticated.
//
//   node tools/gen-stock-json.mjs [owner/repo] > stock.json
//
// Every stock image is uploaded to one fixed release tag, `stock`. Each asset is
// named CVFi-Stock-<board>-<openwrt>-<revision>.bin, so the board slug and the
// OpenWrt version are both recoverable from the filename (same shape as the OTA
// assets, so the device matches its board + current OpenWrt version exactly).
// The SHA-256 is computed here from the downloaded asset and is what the device
// verifies against before flashing.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const repo = process.argv[2] || 'z1on3/CVFi-RE-openwrt-releases';
const TAG = 'stock';
const gh = (args) => execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

// CVFi-Stock-<board>-<openwrt>-<revision>.bin ; board slugs contain dashes, the
// OpenWrt version is the N.N.N token just before the revision.
const IMG_RE = /^CVFi-Stock-(.+)-(\d+\.\d+\.\d+)-(.+)\.bin$/;

let assets;
try {
  assets = JSON.parse(gh(['release', 'view', TAG, '--repo', repo, '--json', 'assets'])).assets;
} catch (e) {
  // No stock tag yet: emit an empty but valid manifest so the device reads
  // "unavailable" rather than erroring.
  process.stderr.write(`warn: could not read the '${TAG}' release (${e.message}); emitting empty manifest\n`);
  process.stdout.write(JSON.stringify({ tag: TAG, boards: {} }, null, 2) + '\n');
  process.exit(0);
}

const boards = {};
for (const a of assets) {
  const m = IMG_RE.exec(a.name);
  if (!m) continue;
  const [, board, openwrt] = m;
  const tmp = join(tmpdir(), `cvfi-stock-${a.name}`);
  try {
    execFileSync('gh', ['release', 'download', TAG, '--repo', repo, '--pattern', a.name, '--output', tmp, '--clobber'], { stdio: 'ignore' });
    const sha256 = createHash('sha256').update(readFileSync(tmp)).digest('hex');
    // One stock image per board; if several revisions exist, the newest filename
    // wins lexically only as a tiebreak — the device checks board+openwrt anyway.
    boards[board] = { openwrt, file: a.name, sha256 };
  } catch (e) {
    process.stderr.write(`warn: could not hash ${a.name} (${e.message}); skipped\n`);
  } finally {
    rmSync(tmp, { force: true });
  }
}

process.stdout.write(JSON.stringify({ tag: TAG, boards }, null, 2) + '\n');