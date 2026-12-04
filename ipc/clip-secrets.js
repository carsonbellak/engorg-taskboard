// Clip Finder secrets (YouTube API key, OAuth client secret, refresh token), readable by BOTH
// EngOrg and the standalone EngOrg Clipper (ipc/clipper-app.js).
//
// Electron's safeStorage can't be shared: its key lives in each app profile's `Local State`, and
// the clipper has its own profile (a second process on EngOrg's profile would fight it over Local
// Storage). So on Windows the secrets are sealed with DPAPI for the current Windows user
// directly (the same protection safeStorage builds on), through Windows PowerShell's
// ProtectedData. The secret goes in on stdin, never on a command line. Stored as "dpapi:<base64>".
// A call costs ~1.5 s, so everything is async and decrypted values are cached in memory.
//
// Values saved before this ("<base64>", safeStorage) still decrypt inside EngOrg, which
// re-seals them as dpapi on startup (migrate), so the clipper can read them from then on.
// Off Windows (no clipper there) it stays on safeStorage.
const { spawn } = require('child_process');
let safeStorage = null;
try { ({ safeStorage } = require('electron')); } catch (_) {}

const PREFIX = 'dpapi:';
const WIN = process.platform === 'win32';
const cache = new Map();      // stored value → plain text

const PROTECT = "Add-Type -AssemblyName System.Security; $s=[Console]::In.ReadToEnd(); [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($s), $null, 'CurrentUser'))";
const UNPROTECT = "Add-Type -AssemblyName System.Security; $s=[Console]::In.ReadToEnd().Trim(); [Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($s), $null, 'CurrentUser'))";

function ps(script, input) {
  return new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { try { child.kill(); } catch (_) {} }, 30000);
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { err += d; });
    child.on('error', e => { clearTimeout(timer); reject(e); });
    child.on('close', code => {
      clearTimeout(timer);
      if (code === 0) resolve(out.replace(/\r?\n$/, ''));
      else reject(new Error((err.trim().split(/\r?\n/).pop()) || 'Windows couldn’t encrypt/decrypt the secret.'));
    });
    child.stdin.end(input, 'utf8');
  });
}

/** Seal [plain] for storage. */
async function protect(plain) {
  if (plain == null || plain === '') return null;
  let stored;
  if (WIN) stored = PREFIX + (await ps(PROTECT, String(plain))).trim();
  else {
    if (!safeStorage || !safeStorage.isEncryptionAvailable()) throw new Error('OS encryption is unavailable, so the secret cannot be stored securely.');
    stored = safeStorage.encryptString(String(plain)).toString('base64');
  }
  cache.set(stored, String(plain));
  return stored;
}

/** The plain text of a stored value, or null if missing / unreadable here. */
async function unprotect(stored) {
  if (!stored) return null;
  if (cache.has(stored)) return cache.get(stored);
  let plain = null;
  if (stored.startsWith(PREFIX)) {
    try { plain = await ps(UNPROTECT, stored.slice(PREFIX.length)); } catch (_) {}
  } else if (safeStorage) {
    try { plain = safeStorage.decryptString(Buffer.from(stored, 'base64')); } catch (_) {}
  }
  if (plain != null) cache.set(stored, plain);
  return plain;
}

/** Saved by safeStorage (only EngOrg's own profile can read it). */
const isLegacy = (stored) => WIN && !!stored && !stored.startsWith(PREFIX);

/** Re-seal a legacy value as dpapi: the new stored value, or null if it can't be read here. */
async function reseal(stored) {
  if (!isLegacy(stored)) return stored;
  const plain = await unprotect(stored);
  return plain == null ? null : protect(plain);
}

module.exports = { protect, unprotect, isLegacy, reseal };
