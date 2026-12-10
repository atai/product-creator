import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCli, CLI_COMMANDS } from '../../../apps/desktop/src/main/cli';

/**
 * Entry of the npm package @atai-ecooz/product-creator (PRODUCTCREATOR-68, release.npm.publish): the command line of
 * the desktop app (apps/desktop/src/main/cli.ts) without Electron. The output and the exit codes are those of
 * the desktop CLI; two things differ because there is no app: `spec` never captures screenshots, and without
 * a command the usage is printed (the window needs the desktop app).
 */
export const NO_WINDOW = 'The window needs the Product Creator desktop app (https://github.com/atai/product-creator/releases/latest).';
export const NO_SCREENS = 'screenshots are skipped: capturing them needs the Product Creator desktop app (the images there are stay as they are)';

export function usage(): string[] {
  return [
    `Usage: product-creator ${CLI_COMMANDS.join(' | ')} [folder...] [options]`,
    '  init [folder]        connect a repository (writes product-creator.yml and the catalogs)',
    '  migrate [folder...]  move functions/ to features/',
    '  lint [folder...]     validate the catalogs (--warnings, --info, --json, --tracker)',
    '  spec [folder...]     write the spec; spec --check compares it with the repository',
    '  skill [--out <file>] write the agent skill as SKILL.md',
    NO_WINDOW,
  ];
}

/** package.json of the package: dist/product-creator.mjs → ../package.json */
function readVersion(): string | undefined {
  try {
    const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../package.json');
    return (JSON.parse(fs.readFileSync(file, 'utf8')) as { version?: string }).version;
  } catch {
    return undefined;
  }
}

export async function main(argv: string[], io: { log(l: string): void; error(l: string): void; cwd: string; version?: string }): Promise<number> {
  const [command] = argv;
  if (!command || command === '--help' || command === '-h' || command === 'help') {
    for (const line of usage()) (command ? io.log : io.error)(line);
    return command ? 0 : 2;
  }
  if (!(CLI_COMMANDS as readonly string[]).includes(command)) {
    io.error(`Unknown command "${command}".`);
    for (const line of usage()) io.error(line);
    return 2;
  }
  let args = argv;
  if (command === 'spec' && !argv.includes('--check') && !argv.includes('--no-screens')) {
    args = [...argv, '--no-screens'];
    io.error(`product-creator: ${NO_SCREENS}`);
  }
  return runCli(args, io);
}

if (process.env.PC_CLI_NO_RUN !== '1') {
  void main(process.argv.slice(2), { log: (l) => console.log(l), error: (l) => console.error(l), cwd: process.env.INIT_CWD || process.cwd(), version: readVersion() }).then(
    // exit once stdout is flushed: a pipe cuts the output at 64 KB when the process exits at once (lint --json)
    (code) => process.stdout.write('', () => process.exit(code))
  );
}
