import { webcrypto } from 'node:crypto';
const { subtle } = webcrypto;

type NodeEd25519KeyPair = {
  publicKey: CryptoKey;
  privateKey: CryptoKey;
};

function isNodeEd25519KeyPair(value: CryptoKey | NodeEd25519KeyPair): value is NodeEd25519KeyPair {
  return 'publicKey' in value && 'privateKey' in value;
}

(async () => {
  const kp = await subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);

  if (!isNodeEd25519KeyPair(kp)) {
    throw new Error('Expected Ed25519 key pair from subtle.generateKey');
  }

  const pub = await subtle.exportKey('raw', kp.publicKey);
  const pk = await subtle.exportKey('pkcs8', kp.privateKey);
  console.log('PUBLIC (base64) :', Buffer.from(pub).toString('base64'));
  console.log('PRIVATE(base64) :', Buffer.from(pk).toString('base64'));
})();
