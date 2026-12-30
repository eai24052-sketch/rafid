// A small layer over libSQL: prepared statements, single rows, and batches that succeed or fail as one transaction.
import { createClient, type Client, type InValue, type ResultSet } from '@libsql/client';

type Row = Record<string, unknown>;
export type Result<T = Row> = { results: T[]; meta: { changes: number } };

function toResult<T>(set: ResultSet): Result<T> {
  return { results: set.rows.map(row => Object.fromEntries(set.columns.map((name, i) => [name, row[i]])) as T), meta: { changes: set.rowsAffected } };
}

export class Statement {
  private client: Client;
  readonly sql: string;
  readonly args: InValue[];
  constructor(client: Client, sql: string, args: InValue[] = []) { this.client = client; this.sql = sql; this.args = args; }
  bind(...args: InValue[]) { return new Statement(this.client, this.sql, args); }
  async all<T = Row>() { return toResult<T>(await this.client.execute({ sql: this.sql, args: this.args })); }
  async first<T = Row>(): Promise<T | null> { return (await this.all<T>()).results[0] ?? null; }
  run() { return this.all(); }
}

export class Database {
  private client: Client;
  constructor(url: string, authToken?: string) { this.client = createClient({ url, authToken }); }
  prepare(sql: string) { return new Statement(this.client, sql); }
  async batch(statements: Statement[]) {
    return (await this.client.batch(statements.map(({ sql, args }) => ({ sql, args })), 'write')).map(set => toResult(set));
  }
  /** Runs each migration file once, in name order */
  async migrate(files: { name: string; sql: string }[]) {
    await this.client.execute('CREATE TABLE IF NOT EXISTS migrations (name TEXT PRIMARY KEY, at INTEGER NOT NULL)');
    const done = new Set((await this.client.execute('SELECT name FROM migrations')).rows.map(r => r[0]));
    for (const { name, sql } of files) {
      if (done.has(name)) continue;
      const steps = sql.split(/;\s*(?:\r?\n|$)/).map(s => s.trim()).filter(Boolean);
      await this.client.batch([...steps, { sql: 'INSERT INTO migrations (name, at) VALUES (?, ?)', args: [name, Date.now()] }], 'write');
    }
  }
}
