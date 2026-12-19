import 'dotenv/config';
import fs from 'fs';
import os from 'os';
import path from 'path';
import mongoose, { type ConnectOptions } from 'mongoose';

export interface MongoTlsOptions {
  tls?: boolean;
  tlsAllowInvalidCertificates?: boolean;
  tlsCAFile?: string;
}

/**
 * TLS options for MongoDB. When DB_SSL=true, certificate verification is enabled by default.
 * DB_SSL_CA may be a path to a PEM file or inline PEM text (which is written to a temp CA file only if needed,
 * or passed via tlsCAFile when it's a file path). DB_SSL_VERIFY=false turns verification off in development only
 * (refused when NODE_ENV=production).
 */
export function buildMongoTlsOptions(
  on: boolean,
  caSetting: string | undefined,
  nodeEnv = process.env.NODE_ENV,
  sslVerify = process.env.DB_SSL_VERIFY,
): MongoTlsOptions {
  if (!on) return {};
  if (sslVerify === 'false') {
    if (nodeEnv === 'production') {
      throw new Error('DB_SSL_VERIFY=false is not allowed in production: provide the CA with DB_SSL_CA instead.');
    }
    return { tls: true, tlsAllowInvalidCertificates: true };
  }
  if (caSetting) {
    if (caSetting.includes('BEGIN CERTIFICATE')) {
      return { tls: true };
    }
    const resolved = path.resolve(caSetting);
    if (!fs.existsSync(resolved)) {
      throw new Error(`Database TLS CA not found (${resolved}). Set DB_SSL_CA to a valid PEM file, or DB_SSL_VERIFY=false for development.`);
    }
    return { tls: true, tlsCAFile: resolved };
  }
  return { tls: true };
}

export function getMongoUri(nodeEnv = process.env.NODE_ENV || 'development'): {
  uri: string;
  options: ConnectOptions;
} {
  const isTest = nodeEnv === 'test';
  const dbNameBase = process.env.DB_NAME || 'spendwise';
  const dbName = isTest ? process.env.TEST_DB_NAME || `${dbNameBase}_test` : dbNameBase;

  const explicitUri = isTest ? process.env.TEST_MONGODB_URI : process.env.MONGODB_URI;
  const host = (isTest ? process.env.TEST_DB_HOST : undefined) || process.env.DB_HOST || '127.0.0.1';
  const port = Number((isTest ? process.env.TEST_DB_PORT : undefined) || process.env.DB_PORT || 27017);
  const user = (isTest ? process.env.TEST_DB_USER : undefined) || process.env.DB_USER;
  const pass = (isTest ? process.env.TEST_DB_USER ? process.env.TEST_DB_PASSWORD : undefined : undefined) ?? process.env.DB_PASSWORD;

  let uri = explicitUri;
  if (!uri) {
    const auth = user ? `${encodeURIComponent(user)}:${encodeURIComponent(pass ?? '')}@` : '';
    const authSource = user ? '?authSource=admin' : '';
    uri = `mongodb://${auth}${host}:${port}/${dbName}${authSource}`;
  } else if (isTest && !process.env.TEST_MONGODB_URI) {
    // When only MONGODB_URI is provided, swap its database path to <dbName> so tests never touch dev data
    const u = new URL(uri);
    u.pathname = `/${dbName}`;
    uri = u.toString();
  }

  const sslOn = isTest && process.env.TEST_DB_HOST
    ? process.env.TEST_DB_SSL === 'true'
    : process.env.DB_SSL === 'true';
  const caSetting = isTest && process.env.TEST_DB_HOST
    ? (process.env.TEST_DB_SSL_CA ?? process.env.DB_SSL_CA)
    : process.env.DB_SSL_CA;

  const tls = buildMongoTlsOptions(sslOn, caSetting, nodeEnv, process.env.DB_SSL_VERIFY);
  const options: ConnectOptions = {
    maxPoolSize: 10,
    minPoolSize: 0,
    serverSelectionTimeoutMS: 5000,
    // Pre-supply the Node `os` adapter so environments without VM dynamic `import('os')` (like Jest)
    // still send valid client metadata on the MongoDB handshake.
    runtimeAdapters: { os },
    ...tls,
  };

  if (sslOn && caSetting && caSetting.includes('BEGIN CERTIFICATE')) {
    (options as ConnectOptions & { secureContext?: unknown }).tls = true;
  }

  return { uri, options };
}

let connecting: Promise<typeof mongoose> | null = null;

export async function connectDb(nodeEnv = process.env.NODE_ENV || 'development'): Promise<typeof mongoose> {
  if (mongoose.connection.readyState === 1) return mongoose;
  if (connecting) return connecting;
  mongoose.set('strictQuery', true);
  const { uri, options } = getMongoUri(nodeEnv);
  connecting = mongoose.connect(uri, options).finally(() => {
    connecting = null;
  });
  return connecting;
}

export async function disconnectDb(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

export async function pingDb(): Promise<void> {
  await connectDb();
  if (!mongoose.connection.db) throw new Error('MongoDB not connected');
  await mongoose.connection.db.admin().ping();
}
