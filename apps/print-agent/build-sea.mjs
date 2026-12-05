/**
 * Builds one self-contained executable: Node itself plus agent.mjs, so the till
 * needs nothing installed. Node 20+/22 supports SEA natively; postject writes
 * the blob into a copy of the node binary.
 *
 *   node build-sea.mjs           (adds .exe on Windows)
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';

const win = process.platform === 'win32';
const out = win ? 'hamama-print.exe' : 'hamama-print';
execFileSync(process.execPath, ['--experimental-sea-config', 'sea-config.json'], { stdio: 'inherit' });
fs.copyFileSync(process.execPath, out);
if (!win) fs.chmodSync(out, 0o755);
execFileSync('npx', ['--yes', 'postject', out, 'NODE_SEA_BLOB', 'hamama-print.blob',
  '--sentinel-fuse', 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2',
  ...(process.platform === 'darwin' ? ['--macho-segment-name', 'NODE_SEA'] : [])], { stdio: 'inherit' });
fs.rmSync('hamama-print.blob');
console.log(`built ${out} for ${os.platform()}-${os.arch()}`);
