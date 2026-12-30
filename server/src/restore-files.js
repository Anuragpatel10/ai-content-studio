/**
 * Put back pictures, recordings, voices and films that are gone, from a backup. Files that exist are never changed.
 *   npm run restore-files -w server                         what the newest backup would put back
 *   npm run restore-files -w server -- --yes                do it
 *   npm run restore-files -w server -- <backup> [--yes]     from another backup in server/backups
 */
import fs from 'node:fs';
import path from 'node:path';

const env = path.join(import.meta.dirname, '..', '.env');
if (fs.existsSync(env)) process.loadEnvFile(env);
const { BACKUPS } = await import('./core/lib.js'); const { listOf, restoreFiles } = await import('./features/system/files.js');
const args = process.argv.slice(2); const yes = args.includes('--yes'); const wanted = args.find((a) => !a.startsWith('--'));
try {
  const name = wanted ?? fs.readdirSync(BACKUPS).filter((f) => f.endsWith('.archive.gz') && fs.existsSync(listOf(f))).sort().at(-1);
  if (!name) throw new Error('There is no backup with files yet. Make one under System > Storage & backups.');
  const r = await restoreFiles(name, { dryRun: !yes });
  console.log(`${path.basename(name)}: ${r.restored.length} ${yes ? 'put back' : 'can be put back'}, ${r.same} are there already, ${r.different.length} are there with another content, ${r.damaged.length} damaged in the backup`);
  for (const [k, sign] of [['restored', '+'], ['different', '≠'], ['damaged', '!']]) for (const f of r[k].slice(0, 200)) console.log(`${sign} ${f}`);
  if (!yes && r.restored.length) console.log('Nothing was changed. Add --yes to put them back.');
  process.exitCode = r.damaged.length ? 1 : 0;
} catch (e) { console.error(e.message); process.exitCode = 1; }
