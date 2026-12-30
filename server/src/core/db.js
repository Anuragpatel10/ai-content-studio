import path from 'node:path';
import fs from 'node:fs';
import mongoose from 'mongoose';
import { ROOT } from './lib.js';

let local;

export async function connect() {
  let uri = process.env.MONGODB_URI;
  if (!uri) {
    if (process.env.NODE_ENV === 'production') throw new Error('MONGODB_URI is required in production');
    // No MongoDB configured: run a private mongod whose data persists in server/.data
    const { MongoMemoryServer } = await import('mongodb-memory-server-core');
    const base = path.join(ROOT, '.data');
    const dbPath = path.join(base, process.env.LOCAL_DB_NAME || 'db');
    fs.mkdirSync(dbPath, { recursive: true });
    local = await MongoMemoryServer.create({
      instance: { dbPath, storageEngine: 'wiredTiger', port: Number(process.env.LOCAL_DB_PORT) || 27027, dbName: 'content_studio' },
      binary: { downloadDir: path.join(base, 'bin') },
    });
    uri = local.getUri('content_studio');
    console.log(`Using local MongoDB (${dbPath})`);
  }
  await mongoose.connect(uri);
}

export async function disconnect() {
  await mongoose.disconnect();
  await local?.stop({ doCleanup: false });
}
