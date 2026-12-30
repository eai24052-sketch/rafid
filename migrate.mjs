import { readFileSync, readdirSync } from 'node:fs';
import { environment } from './src/environment.ts';
if (!process.env.TURSO_DATABASE_URL) throw new Error('TURSO_DATABASE_URL is not set');
await environment().DB.migrate(readdirSync('migrations').sort().map(name => ({ name, sql: readFileSync(`migrations/${name}`, 'utf8') })));
console.log('migrated');
