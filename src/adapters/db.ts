import { closeSync, mkdirSync, openSync, readFileSync, rmSync, statSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { ootdHome } from '../core/paths.ts';
import type { Db } from '../types.ts';

/**
 * Neon over HTTP when OOTD_DATABASE_URL is set, otherwise PGlite persisted under $OOTD_HOME/db.
 * The variable is namespaced on purpose: a generic DATABASE_URL in the shell or a project's .env
 * must never point ootd at someone else's database.
 */
export async function openDb(env: NodeJS.ProcessEnv = process.env): Promise<Db> {
  const url = env.OOTD_DATABASE_URL;
  if (url) {
    // Imported lazily so each mode only loads its own driver.
    const { neon } = await import('@neondatabase/serverless');
    const sql = neon(url);
    return {
      kind: 'neon',
      query: async <T>(text: string, params: unknown[] = []) => (await sql.query(text, params)) as T[],
      close: async () => {},
    };
  }
  const dir = join(ootdHome(env), 'db');
  mkdirSync(dir, { recursive: true });
  const release = await acquireLock(join(ootdHome(env), 'db.lock'));
  try {
    const { PGlite } = await import('@electric-sql/pglite');
    const pg = await PGlite.create(dir);
    return wrap(pg, release);
  } catch (err) {
    release();
    throw err;
  }
}

/** In-memory PGlite, for tests. */
export async function openMemoryDb(): Promise<Db> {
  const { PGlite } = await import('@electric-sql/pglite');
  return wrap(await PGlite.create(), () => {});
}

function wrap(pg: PGlite, release: () => void): Db {
  return {
    kind: 'pglite',
    query: async <T>(text: string, params: unknown[] = []) => (await pg.query<T>(text, params)).rows,
    close: async () => {
      try {
        await pg.close();
      } finally {
        release();
      }
    },
  };
}

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
};

/**
 * PGlite is single-process: two processes writing the same folder silently lose data.
 * An exclusive lock file holding our PID serializes them; a lock left by a dead process is cleared.
 */
async function acquireLock(path: string, waitMs = 15_000): Promise<() => void> {
  const deadline = Date.now() + waitMs;
  for (;;) {
    try {
      const fd = openSync(path, 'wx');
      writeSync(fd, String(process.pid));
      closeSync(fd);
      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        rmSync(path, { force: true });
        process.off('exit', release);
      };
      process.on('exit', release); // best effort if close() is never reached
      return release;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
    }
    let holder = 0;
    let stale = false;
    try {
      holder = Number(readFileSync(path, 'utf8').trim() || 0);
      // An empty file is a lock being written right now, unless it's been empty for a while (crash mid-write).
      stale = holder ? !alive(holder) : Date.now() - statSync(path).mtimeMs > 5_000;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') continue; // released meanwhile: retry now
      throw err;
    }
    if (stale) {
      // shortcut: two processes clearing the same dead lock at the same instant can race; needs a crash plus a simultaneous double start.
      rmSync(path, { force: true });
      continue;
    }
    if (Date.now() > deadline) {
      throw new Error(`the local ootd database is in use by another process${holder ? ` (pid ${holder})` : ''}; run ootd commands one at a time`);
    }
    await new Promise((r) => setTimeout(r, 100));
  }
}
