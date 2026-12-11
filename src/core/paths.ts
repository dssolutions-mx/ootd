import { homedir } from 'node:os';
import { join } from 'node:path';

/** Where local-mode data lives: the PGlite database and photos. */
export function ootdHome(env: NodeJS.ProcessEnv = process.env): string {
  return env.OOTD_HOME || join(homedir(), '.ootd');
}
