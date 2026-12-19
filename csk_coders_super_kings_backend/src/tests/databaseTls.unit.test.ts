import fs from 'fs';
import os from 'os';
import path from 'path';
import { buildMongoTlsOptions } from '../config/database';

describe('database TLS', () => {
  it('enables TLS when DB_SSL is true', () => {
    const o = buildMongoTlsOptions(true, undefined, 'development', undefined);
    expect(o.tls).toBe(true);
    expect(o.tlsAllowInvalidCertificates).toBeUndefined();
  });

  it('uses DB_SSL_CA when it points to an existing PEM file', () => {
    const tmpFile = path.join(os.tmpdir(), `test-ca-${Date.now()}.pem`);
    fs.writeFileSync(tmpFile, '-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----');
    try {
      const o = buildMongoTlsOptions(true, tmpFile, 'development', undefined);
      expect(o.tls).toBe(true);
      expect(o.tlsCAFile).toBe(path.resolve(tmpFile));
    } finally {
      fs.unlinkSync(tmpFile);
    }
  });

  it('stays off when DB_SSL is false', () => {
    expect(buildMongoTlsOptions(false, undefined, 'development', undefined)).toEqual({});
  });

  it('DB_SSL_VERIFY=false switches checking off in development only', () => {
    const dev = buildMongoTlsOptions(true, undefined, 'development', 'false');
    expect(dev.tls).toBe(true);
    expect(dev.tlsAllowInvalidCertificates).toBe(true);
    expect(() => buildMongoTlsOptions(true, undefined, 'production', 'false')).toThrow(/not allowed in production/);
  });

  it('a CA file that does not exist is an error, not a silent downgrade', () => {
    expect(() => buildMongoTlsOptions(true, 'C:/no/such/ca.pem', 'development', undefined)).toThrow(/CA not found/);
  });
});
