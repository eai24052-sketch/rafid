import type { Env } from './core.ts';
import { Database } from './db.ts';

export const environment = (): Env => ({
  DB: new Database(process.env.TURSO_DATABASE_URL ?? 'file:.data/local.db', process.env.TURSO_AUTH_TOKEN),
  DEMO_MODE: process.env.DEMO_MODE ?? '1',
  STAFF_KEY: process.env.STAFF_KEY,
  SIGNING_KEY: process.env.SIGNING_KEY,
});
