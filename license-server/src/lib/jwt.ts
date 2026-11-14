export type LeasePayload = {
  sub: string;
  fp: string;
  iat: number;
  exp: number;
  plan: string;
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

export async function signLease(p: LeasePayload, privB64: string): Promise<string> {
  const header = { alg: 'EdDSA', typ: 'JWT' };
  const h = b64urlEnc(new TextEncoder().encode(JSON.stringify(header)));
  const b = b64urlEnc(new TextEncoder().encode(JSON.stringify(p)));
  const msg = new TextEncoder().encode(`${h}.${b}`);
  const key = await importPriv(privB64);
  const sig = await crypto.subtle.sign({ name: 'Ed25519' }, key, msg);
  return `${h}.${b}.${b64urlEnc(sig)}`;
}

export async function verifyLease(token: string, pubB64: string): Promise<LeasePayload> {
  const [h, b, s] = token.split('.');
  const key = await importPub(pubB64);
  const ok = await crypto.subtle.verify(
    { name: 'Ed25519' },
    key,
    b64urlDec(s),
    new TextEncoder().encode(`${h}.${b}`)
  );
  if (!ok) throw new Error('bad signature');
  return JSON.parse(new TextDecoder().decode(b64urlDec(b)));
}
