/**
 * Copies the official SQLite WASM binary into the shell's public
 * directory so both the dev server and the production build serve it
 * (Phase 3 persistence layer, browser driver; SQLite WASM bundler docs).
 */
import { copyFileSync, mkdirSync, existsSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
// The wasm engine is a dependency of @titan/infrastructure-database, so
// resolve it with that package's resolution paths (pnpm strict node_modules).
const infrastructureDatabase = join(here, '..', '..', '..', 'infrastructure', 'database');
const requireFromInfrastructure = createRequire(join(infrastructureDatabase, 'package.json'));
const packageJson = requireFromInfrastructure.resolve('@sqlite.org/sqlite-wasm/package.json');
const source = join(dirname(packageJson), 'dist', 'sqlite3.wasm');
const target = join(here, '..', 'public', 'sqlite3.wasm');

if (!existsSync(source)) {
  throw new Error(`sqlite3.wasm not found at ${source}`);
}
mkdirSync(dirname(target), { recursive: true });
copyFileSync(source, target);
console.log(`copied sqlite3.wasm (${statSync(target).size} bytes) -> ${target}`);
