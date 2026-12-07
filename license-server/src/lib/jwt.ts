export type LeasePayload = {
  sub: string;
  fp: string;
  iat: number;
  exp: number;
  plan: string;
  lic_exp?: number;
};

export type SaasTokenPayload = {
  kind: 'saas_access';
  sub: string; // saas_users.id
  wid: string; // saas_workspaces.id
  ver: number; // saas_users.token_version
  iat: number;
  exp: number;
};

const toUint8Array = (buf: ArrayBuffer | ArrayBufferView) =>
  buf instanceof ArrayBuffer ? new Uint8Array(buf) : new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
const toBase64 = (buf: ArrayBuffer | ArrayBufferView) => btoa(String.fromCharCode(...toUint8Array(buf)));
const fromBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

const b64urlEnc = (buf: ArrayBuffer | ArrayBufferView) =>
  toBase64(buf).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
const b64urlDec = (s: string) => {
  const normalized = s.replace(/-/g, '+').replace(/_/g, '/');
  return fromBase64(normalized + '='.repeat((4 - (normalized.length % 4)) % 4));
};

async function importPriv(b64: string): Promise<CryptoKey> {
  const raw = fromBase64(b64);
  return crypto.subtle.importKey('pkcs8', raw, { name: 'Ed25519' }, false, ['sign']);
}
async function importPub(b64: string): Promise<CryptoKey> {
  const raw = fromBase64(b64);
  return crypto.subtle.importKey('raw', raw, { name: 'Ed25519' }, false, ['verify']);
}

async function signJwtPayload(payload: Record<string, unknown>, privB64: string): Promise<string> {
  const header = { alg: 'EdDSA', typ: 'JWT' };
  const h = b64urlEnc(new TextEncoder().encode(JSON.stringify(header)));
  const b = b64urlEnc(new TextEncoder().encode(JSON.stringify(payload)));
  const msg = new TextEncoder().encode(`${h}.${b}`);
  const key = await importPriv(privB64);
  const sig = await crypto.subtle.sign({ name: 'Ed25519' }, key, msg);
  return `${h}.${b}.${b64urlEnc(sig)}`;
}

async function verifyJwtPayload<T>(token: string, pubB64: string): Promise<T> {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('malformed token');
  const [h, b, s] = parts;
  const header = JSON.parse(new TextDecoder().decode(b64urlDec(h))) as { alg?: string };
  if (header?.alg !== 'EdDSA') throw new Error('unsupported alg');
  const key = await importPub(pubB64);
  const ok = await crypto.subtle.verify(
    { name: 'Ed25519' },
    key,
    b64urlDec(s),
    new TextEncoder().encode(`${h}.${b}`),
  );
  if (!ok) throw new Error('bad signature');
  return JSON.parse(new TextDecoder().decode(b64urlDec(b))) as T;
}

export async function signLease(p: LeasePayload, privB64: string): Promise<string> {
  return signJwtPayload(p, privB64);
}

export async function verifyLease(token: string, pubB64: string): Promise<LeasePayload> {
  const payload = await verifyJwtPayload<LeasePayload & { kind?: string }>(token, pubB64);
  if (payload.kind === 'saas_access' || typeof payload.fp !== 'string') {
    throw new Error('invalid lease token kind');
  }
  return payload;
}

export async function signSaasToken(p: SaasTokenPayload, privB64: string): Promise<string> {
  return signJwtPayload(p, privB64);
}

export async function verifySaasToken(
  token: string,
  pubB64: string,
  nowSec: number = Math.floor(Date.now() / 1000),
): Promise<SaasTokenPayload> {
  const payload = await verifyJwtPayload<Partial<SaasTokenPayload>>(token, pubB64);
  if (
    payload.kind !== 'saas_access' ||
    typeof payload.sub !== 'string' ||
    !payload.sub ||
    typeof payload.wid !== 'string' ||
    !payload.wid ||
    typeof payload.ver !== 'number' ||
    !Number.isInteger(payload.ver) ||
    typeof payload.iat !== 'number' ||
    typeof payload.exp !== 'number'
  ) {
    throw new Error('invalid saas token claims');
  }
  if (payload.exp <= nowSec) {
    throw new Error('token expired');
  }
  return payload as SaasTokenPayload;
}

export async function derivePublicKeyB64FromPriv(privB64: string): Promise<string> {
  const privKey = await crypto.subtle.importKey(
    'pkcs8',
    fromBase64(privB64),
    { name: 'Ed25519' },
    true,
    ['sign'],
  );
  const jwk = (await crypto.subtle.exportKey('jwk', privKey)) as JsonWebKey;
  if (!jwk.x) throw new Error('missing Ed25519 public component');
  return toBase64(b64urlDec(jwk.x));
}
