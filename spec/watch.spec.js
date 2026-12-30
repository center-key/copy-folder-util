// copy-folder-util
// Function watch() Specification Suite

// Imports
import assert from 'node:assert/strict';
import fs     from 'node:fs';
import os     from 'node:os';
import path   from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { copyFolder } from '../dist/copy-folder.js';

////////////////////////////////////////////////////////////////////////////////
describe('Calling copyFolder.watch()', () => {
   let folder, handle;
   const write = (name, content) => fs.writeFileSync(path.join(folder, 'src', name), content);
   const read = (name) => fs.readFileSync(path.join(folder, name), 'utf8');
   const waitFor = async (ready) => {
      for (let attempt = 0; attempt < 75; attempt++) {
         if (ready())
            return;
         await delay(20);
         }
      assert.fail('Timed out waiting for a copy.');
      };

   beforeEach(() => {
      folder = fs.mkdtempSync(path.join(os.tmpdir(), 'copy-folder-watch-'));
      fs.mkdirSync(path.join(folder, 'src', 'sub'), { recursive: true });
      });

   afterEach(() => {
      if (handle)
         handle.close();
      handle = null;
      fs.rmSync(folder, { recursive: true, force: true });
      });

   it('copies immediately and combines a burst of nested changes into one copy', async () => {
      const copies = [];
      write('app.js', 'first');
      write('other.js', '');
      write('app.css', '');
      handle = copyFolder.watch('src', 'out', {
         cd:             folder,
         basename:       'app',
         fileExtensions: ['.js'],
         debounceMs:     40,
         onCopy:         results => copies.push(results),
         });
      assert.equal(handle.initial.count, 1);
      assert.equal(copies[0], handle.initial);
      assert.equal(read('out/app.js'), 'first');
      write('app.css', 'ignored');
      write('other.js', 'ignored');
      write('Thumbs.db', '');
      await delay(150);
      assert.equal(copies.length, 1);
      write('app.js', 'second');
      write('sub/app.js', 'added');
      await waitFor(() => copies.length >= 2);
      assert.equal(read('out/app.js'), 'second');
      assert.equal(read('out/sub/app.js'), 'added');
      write('sub/app.js', 'changed');
      await waitFor(() => copies.length >= 3);
      assert.equal(read('out/sub/app.js'), 'changed');
      await delay(150);
      assert.deepEqual(copies.map(result => result.count), [1, 2, 2]);
      });

   it('ignores the destination inside the source and extraneous folders', async () => {
      let copies = 0;
      fs.mkdirSync(path.join(folder, 'src', 'node_modules'));
      write('file.txt', 'initial');
      handle = copyFolder.watch('src', 'src/out', {
         cd:         folder,
         debounceMs: 30,
         onCopy:     () => copies++,
         });
      assert.equal(read('src/out/file.txt'), 'initial');
      write('file.txt', 'updated');
      await waitFor(() => copies >= 2);
      assert.equal(read('src/out/file.txt'), 'updated');
      write('out/other.txt', '');
      write('node_modules/ignored.txt', '');
      await delay(180);
      assert.equal(copies, 2);
      assert.equal(fs.existsSync(path.join(folder, 'src/out/out')), false);
      });

   it('cancels a pending copy and stops watching when closed', async () => {
      write('file.txt', 'initial');
      handle = copyFolder.watch('src', 'out', { cd: folder, debounceMs: 150 });
      write('file.txt', 'pending');
      await delay(50);
      handle.close();
      write('file.txt', 'closed');
      await delay(250);
      assert.equal(read('out/file.txt'), 'initial');
      });

   });
