// copy-folder-util
// CLI Specification Suite

// Imports
import { assertDeepStrictEqual } from 'assert-deep-strict-equal';
import { cliArgvUtil } from 'cli-argv-util';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs       from 'node:fs';
import os       from 'node:os';
import path     from 'node:path';
import readline from 'node:readline';

// Setup
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf-8'));

////////////////////////////////////////////////////////////////////////////////
describe('Executing the CLI', () => {
   const run = (posix) => cliArgvUtil.run(pkg, posix);

   it('with basic parameters creates the expected new menu file', () => {
      run('copy-folder --cd=spec/fixtures subfolder --ext=.css ../target/cli');
      const actual =   fs.readdirSync('spec/target/cli').sort();
      const expected = ['mock2.min.css'];
      assertDeepStrictEqual(actual, expected);
      });

   it('on a folder with a subfolder copies the nested files', () => {
      run('copy-folder spec/fixtures --ext=.js spec/target/cli-nested');
      const actual = cliArgvUtil.readFolder('spec/target/cli-nested');
      const expected = [
         'mock1.js',
         'subfolder',
         'subfolder/mock2.js',
         ];
      assertDeepStrictEqual(actual, expected);
      });

   it('with --watch copies changes until SIGTERM', async function() {
      this.timeout(10000);
      const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'copy-folder-cli-'));
      const source = path.join(folder, 'source');
      const target = path.join(folder, 'target');
      // Windows child.kill() forcibly terminates the process, so relay the signal over IPC.
      const windows = process.platform === 'win32';
      const relay =   'process.once("message", signal => { process.disconnect(); process.emit(signal); });';
      const preload = windows ? ['--import', 'data:text/javascript,' + encodeURIComponent(relay)] : [];
      const args =    ['--watch', '--summary', '--ext=.js', '--basename=app', 'source', 'target'];
      try {
         fs.mkdirSync(source);
         fs.writeFileSync(path.join(source, 'app.js'), 'initial');
         fs.writeFileSync(path.join(source, 'app.css'), '');
         fs.writeFileSync(path.join(source, 'other.js'), '');
         const child = spawn(process.execPath, [...preload, path.resolve('bin/cli.js'), ...args], {
            cwd:   folder,
            stdio: windows ? ['ignore', 'pipe', 'inherit', 'ipc'] : ['ignore', 'pipe', 'inherit'],
            });
         const timeout = setTimeout(() => child.kill('SIGKILL'), 8000);
         const lines =   readline.createInterface({ input: child.stdout });
         const copies =  [];
         try {
            lines.on('line', line => {
               if (line.includes('files: 1,')) {
                  copies.push(fs.readFileSync(path.join(target, 'app.js'), 'utf-8'));
                  if (copies.length === 1)
                     fs.writeFileSync(path.join(source, 'app.js'), 'changed');
                  if (copies.length === 2) {
                     if (windows)
                        child.send('SIGTERM');
                     else
                        child.kill('SIGTERM');
                     }
                  }
               });
            const exit = await once(child, 'close');
            assertDeepStrictEqual(exit, [0, null]);
            assertDeepStrictEqual(copies, ['initial', 'changed']);
            assertDeepStrictEqual(fs.readdirSync(target), ['app.js']);
            }
         finally {
            clearTimeout(timeout);
            lines.close();
            }
         }
      finally {
         fs.rmSync(folder, { recursive: true, force: true });
         }
      });

   });
