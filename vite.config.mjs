import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { defineConfig } from 'vite';

const workerTemplate = new URL('./scripts/sw.template.js', import.meta.url);
function offlineVoyage() {
  let directory;
  return {
    name: 'offline-voyage',
    apply: 'build',
    configResolved(config) { directory = resolve(config.root, config.build.outDir); },
    async closeBundle() {
      const template = await readFile(workerTemplate, 'utf8');
      const files = (await readdir(directory, { recursive: true, withFileTypes: true }))
        .filter((entry) => entry.isFile())
        .map((entry) => join(entry.parentPath, entry.name).slice(directory.length + 1))
        .filter((file) => file !== 'sw.js')
        .sort();
      const hash = createHash('sha256').update(template);
      for (const file of files) hash.update(file).update('\0').update(await readFile(join(directory, file)));
      const list = files.map((file) => file.split('/').map(encodeURIComponent).join('/'));
      await writeFile(join(directory, 'sw.js'), template
        .replace('__BUILD_ID__', JSON.stringify(hash.digest('hex').slice(0, 16)))
        .replace('__BUILD_FILES__', JSON.stringify(list)));
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [offlineVoyage()],
  test: { include: ['src/**/*.test.ts'] },
});
