import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

// Skapar en service worker efter bygget med en lista över alla filer,
// så att appen kan installeras och fungerar utan nät.
function serviceWorker(): Plugin {
  return {
    name: 'schack-service-worker',
    apply: 'build',
    closeBundle() {
      const dist = join(process.cwd(), 'dist');
      const files: string[] = [];
      const walk = (dir: string) => {
        for (const name of readdirSync(dir)) {
          const path = join(dir, name);
          if (statSync(path).isDirectory()) walk(path);
          else files.push(relative(dist, path).split('\\').join('/'));
        }
      };
      walk(dist);
      const assets = files.filter((f) => f !== 'sw.js').sort();
      const hash = createHash('sha256');
      for (const f of assets) hash.update(f).update(readFileSync(join(dist, f)));
      const version = hash.digest('hex').slice(0, 12);
      const template = readFileSync(join(process.cwd(), 'src', 'sw.template.js'), 'utf8');
      writeFileSync(
        join(dist, 'sw.js'),
        template
          .replace('__VERSION__', version)
          .replace('"__ASSETS__"', JSON.stringify(['./', ...assets.filter((f) => f !== 'index.html')])),
      );
    },
  };
}

export default defineConfig({
  // Relativa sökvägar gör att appen fungerar oavsett var den ligger
  // (GitHub Pages i undermapp, egen domän eller paketerad som TWA).
  base: './',
  plugins: [serviceWorker()],
});
