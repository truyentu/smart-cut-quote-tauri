import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(scriptDir, '..');
const tauriRoot = path.resolve(appRoot, 'src-tauri');
const repoRoot = path.resolve(appRoot, '..');
const workspaceRoot = path.dirname(repoRoot);
const userHome = os.homedir();
const cargoHome = process.env.CARGO_HOME || path.join(userHome, '.cargo');
const rustupHome = process.env.RUSTUP_HOME || path.join(userHome, '.rustup');

function expandWindowsPathVariants(rawPath) {
  if (!rawPath) return [];
  const cleaned = path.resolve(rawPath).replace(/[\\/]+$/, '');
  const variants = new Set([cleaned, cleaned.replace(/\\/g, '/')]);
  const driveMatch = /^([A-Za-z]):(.*)$/.exec(cleaned);
  if (driveMatch) {
    const upper = `${driveMatch[1].toUpperCase()}:${driveMatch[2]}`;
    const lower = `${driveMatch[1].toLowerCase()}:${driveMatch[2]}`;
    variants.add(upper);
    variants.add(lower);
    variants.add(upper.replace(/\\/g, '/'));
    variants.add(lower.replace(/\\/g, '/'));
    variants.add(`\\\\?\\${upper}`);
    variants.add(`\\\\?\\${lower}`);
  }
  return [...variants];
}

// HARD-05: Strip all developer workspace, Cargo, Rustup, and user-profile prefixes from release binaries.
// Uses Cargo's `\x1f`-delimited `CARGO_ENCODED_RUSTFLAGS` so Windows paths containing spaces never break!
const prefixTargets = [
  [repoRoot, '/smartcut'],
  [cargoHome, '/cargo'],
  [rustupHome, '/rustup'],
  [workspaceRoot, '/workspace'],
  [userHome, '/builder'],
];

const seenPrefixes = new Set();
const expandedMappings = [];
for (const [src, dst] of prefixTargets) {
  for (const variant of expandWindowsPathVariants(src)) {
    if (!seenPrefixes.has(variant)) {
      seenPrefixes.add(variant);
      expandedMappings.push([variant, dst]);
    }
  }
}
// Longest prefix first so specific subdirectories (/smartcut, /cargo, /rustup) match before /builder
expandedMappings.sort((a, b) => b[0].length - a[0].length);

const existingEncoded = (process.env.CARGO_ENCODED_RUSTFLAGS || '')
  .split('\x1f')
  .map((s) => s.trim())
  .filter(Boolean);
const existingPlain = !existingEncoded.length && process.env.RUSTFLAGS
  ? process.env.RUSTFLAGS.trim().split(/\s+/).filter(Boolean)
  : [];

const remapFlags = expandedMappings.map(([from, to]) => `--remap-path-prefix=${from}=${to}`);
const encodedRustFlags = [...existingEncoded, ...existingPlain, ...remapFlags].join('\x1f');

const childEnv = {
  ...process.env,
  CARGO_ENCODED_RUSTFLAGS: encodedRustFlags,
  SMARTCUT_RELEASE_CHANNEL: 'production',
};
delete childEnv.RUSTFLAGS;

const rawArgs = process.argv.slice(2);
const cargoOnly = rawArgs.includes('--cargo-only');
const extraArgs = rawArgs.filter((a) => a !== '--cargo-only');

const result = cargoOnly
  ? spawnSync('cargo', ['build', '--release', ...extraArgs], {
      cwd: tauriRoot,
      stdio: 'inherit',
      env: childEnv,
    })
  : spawnSync('npx', ['tauri', 'build', ...extraArgs], {
      cwd: appRoot,
      stdio: 'inherit',
      shell: true,
      env: childEnv,
    });

process.exit(result.status ?? 1);
