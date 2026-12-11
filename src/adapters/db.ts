import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { ootdHome } from '../core/paths.ts';
import type { Db } from '../types.ts';

/** Neon over HTTP when DATABASE_URL is set, otherwise PGlite persisted under $OOTD_HOME/db. */
export async function openDb(env: NodeJS.ProcessEnv = process.env): Promise<Db> {
  if (env.DATABASE_URL) {
    // Imported lazily so each mode only loads its own driver.
    const { neon } = await import('@neondatabase/serverless');
    const sql = neon(env.DATABASE_URL);
    return {
      kind: 'neon',
      query: async <T>(text: string, params: unknown[] = []) => (await sql.query(text, params)) as T[],
      close: async () => {},
    };
  }
  const dir = join(ootdHome(env), 'db');
  mkdirSync(dir, { recursive: true });
  const { PGlite } = await import('@electric-sql/pglite');
  return wrap(await PGlite.create(dir));
}

/** In-memory PGlite, for tests. */
export async function openMemoryDb(): Promise<Db> {
  const { PGlite } = await import('@electric-sql/pglite');
  return wrap(await PGlite.create());
}

function wrap(pg: PGlite): Db {
  return {
    kind: 'pglite',
    query: async <T>(text: string, params: unknown[] = []) => (await pg.query<T>(text, params)).rows,
    close: () => pg.close(),
  };
}
