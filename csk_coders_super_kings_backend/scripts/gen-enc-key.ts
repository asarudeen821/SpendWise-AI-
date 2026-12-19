import crypto from 'crypto';

/** Prints an ENC_KEYS value holding a new P-256 key pair. Put it in the server environment / secrets manager; never commit it. */
const id = process.argv[2] ?? `key-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`;
const ecdh = crypto.createECDH('prime256v1');
ecdh.generateKeys();
const keys = { [id]: ecdh.getPrivateKey().toString('base64') };
console.log(`ENC_KEYS='${JSON.stringify(keys)}'`);
console.log(`ENC_ACTIVE_KEY_ID=${id}`);
console.log(`# public key (safe to share): ${ecdh.getPublicKey().toString('base64')}`);
console.error('To rotate: add a second entry to ENC_KEYS, point ENC_ACTIVE_KEY_ID at it, and drop the old one after ENC_SESSION_TTL_SECONDS.');
