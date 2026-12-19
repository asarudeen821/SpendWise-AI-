import crypto from 'crypto';
import {
  buildAad, decryptData, encryptData, generateEncryptionKey, generateIV, validateEncryptedPayload,
} from '../security/encryption.service';
import { EncryptionError } from '../security/encryption.types';
import { deriveSessionKeys, isValidClientPublicKey, publicKeys, resetKeyring } from '../security/key-management.service';

const SESSION = '11111111-1111-4111-8111-111111111111';
const key = generateEncryptionKey();
const aad = buildAad({ version: 1, keyId: 'k1', sessionId: SESSION, direction: 'req', method: 'post', path: '/api/x', requestId: '', merchantId: '' });
const seal = (data: unknown, k = key, a = aad) => encryptData(data, k, a);
const mutate = (blob: string, at: number) => { const b = Buffer.from(blob, 'base64'); b[at] ^= 1; return b.toString('base64'); };

describe('AES-256-GCM service', () => {
  it('round-trips JSON values', () => {
    for (const v of [{ a: 1, b: ['x', null] }, 'text', 42, null, [1, 2]]) {
      expect(decryptData(seal(v), key, aad)).toEqual(v);
    }
  });

  it('uses a new 12-byte IV every time', () => {
    expect(generateIV()).toHaveLength(12);
    expect(seal({ a: 1 }).slice(0, 16)).not.toBe(seal({ a: 1 }).slice(0, 16)); // the IV is the first 12 bytes
  });

  it('is one base64 string: IV (12 bytes) + AUTH_TAG (16 bytes) + ENCRYPTED_DATA', () => {
    const blob = seal({ a: 1 });
    expect(typeof blob).toBe('string');
    const raw = Buffer.from(blob, 'base64');
    expect(raw.length).toBeGreaterThan(12 + 16);
    // open it by hand with that layout
    const d = crypto.createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12), { authTagLength: 16 });
    d.setAAD(Buffer.from(aad));
    d.setAuthTag(raw.subarray(12, 28));
    expect(JSON.parse(Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString())).toEqual({ a: 1 });
  });

  it('rejects a wrong key, a changed IV / tag / data, and different AAD, all with the same generic error', () => {
    const blob = seal({ secret: true });
    expect(() => decryptData(blob, generateEncryptionKey(), aad)).toThrow(EncryptionError);
    expect(() => decryptData(mutate(blob, 0), key, aad)).toThrow(EncryptionError); // IV
    expect(() => decryptData(mutate(blob, 12), key, aad)).toThrow(EncryptionError); // tag
    expect(() => decryptData(mutate(blob, 28), key, aad)).toThrow(EncryptionError); // data
    expect(() => decryptData(blob, key, aad.replace('/api/x', '/api/y'))).toThrow(EncryptionError);
    expect(() => decryptData('not base64!', key, aad)).toThrow(EncryptionError);
  });

  it('rejects decrypted data that is not JSON', () => {
    const iv = generateIV();
    const c = crypto.createCipheriv('aes-256-gcm', key, iv, { authTagLength: 16 });
    c.setAAD(Buffer.from(aad));
    const data = Buffer.concat([c.update('not json {'), c.final()]);
    const blob = Buffer.concat([iv, c.getAuthTag(), data]).toString('base64');
    expect(() => decryptData(blob, key, aad)).toThrow(EncryptionError);
  });

  it('validates the string before anything is decrypted', () => {
    expect(validateEncryptedPayload(seal(1))).toBe(true);
    expect(validateEncryptedPayload(null)).toBe(false);
    expect(validateEncryptedPayload({ req: 'x' })).toBe(false);
    expect(validateEncryptedPayload('')).toBe(false);
    expect(validateEncryptedPayload('abcd')).toBe(false); // too short for IV + tag + data
    expect(validateEncryptedPayload('!!!!'.repeat(20))).toBe(false);
    expect(validateEncryptedPayload('A'.repeat(41))).toBe(false); // not a multiple of 4
  });
});

describe('key agreement', () => {
  beforeAll(() => {
    process.env.ENC_KEYS = JSON.stringify({ a: crypto.randomBytes(32).toString('base64'), b: crypto.randomBytes(32).toString('base64') });
    resetKeyring();
  });
  afterAll(() => { delete process.env.ENC_KEYS; resetKeyring(); });

  it('client and server derive the same keys, one per direction', () => {
    // Skipped when env was parsed before ENC_KEYS was set (env is read once): then the dev key is used instead
    const ring = publicKeys();
    const server = ring[0];
    const client = crypto.createECDH('prime256v1');
    client.generateKeys();
    expect(isValidClientPublicKey(client.getPublicKey())).toBe(true);
    const keys = deriveSessionKeys(server.keyId, client.getPublicKey(), SESSION);

    const shared = client.computeSecret(Buffer.from(server.publicKey, 'base64'));
    const hk = (info: string) => Buffer.from(crypto.hkdfSync('sha256', shared, Buffer.from(SESSION), Buffer.from(info), 32));
    expect(keys.request.equals(hk('spendwise-enc-v1|request'))).toBe(true);
    expect(keys.response.equals(hk('spendwise-enc-v1|response'))).toBe(true);
    expect(keys.request.equals(keys.response)).toBe(false);
  });

  it('refuses points that are not on the curve', () => {
    const bad = Buffer.alloc(65, 1);
    bad[0] = 4;
    expect(isValidClientPublicKey(bad)).toBe(false);
    expect(isValidClientPublicKey(Buffer.alloc(10))).toBe(false);
  });
});
