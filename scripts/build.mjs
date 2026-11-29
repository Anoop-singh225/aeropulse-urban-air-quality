import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const publicDir = path.join(rootDir, 'public');
const distDir = path.join(rootDir, 'dist');
const assetsDir = path.join(distDir, 'assets');

/**
 * Bundles frontend modules and emits cache-busted production assets into dist/.
 */
async function build() {
  fs.mkdirSync(distDir, { recursive: true });
  fs.mkdirSync(assetsDir, { recursive: true });

  for (const file of fs.readdirSync(assetsDir)) {
    if (/^app\.[a-f0-9]+\.js(\.map)?$/.test(file)) {
      fs.unlinkSync(path.join(assetsDir, file));
    }
  }

  const result = await esbuild.build({
    entryPoints: [path.join(rootDir, 'src', 'main.js')],
    bundle: true,
    format: 'esm',
    minify: true,
    sourcemap: true,
    target: ['es2022'],
    write: false,
    outdir: assetsDir
  });

  const jsFile = result.outputFiles.find(f => f.path.endsWith('.js'));
  const mapFile = result.outputFiles.find(f => f.path.endsWith('.js.map'));
  if (!jsFile) {
    throw new Error('esbuild failed to produce JS bundle');
  }

  const hash = crypto.createHash('sha256').update(jsFile.contents).digest('hex').slice(0, 8);
  const bundleName = `app.${hash}.js`;
  const bundlePublicPath = `/assets/${bundleName}`;

  let jsText = jsFile.text;
  if (mapFile) {
    jsText = jsText.replace(/\/\/# sourceMappingURL=.*$/m, `//# sourceMappingURL=${bundleName}.map`);
    fs.writeFileSync(path.join(assetsDir, `${bundleName}.map`), mapFile.contents);
  }
  fs.writeFileSync(path.join(assetsDir, bundleName), jsText, 'utf8');

  const indexSrc = fs.readFileSync(path.join(publicDir, 'index.html'), 'utf8');
  fs.writeFileSync(path.join(distDir, 'index.html'), indexSrc.replaceAll('__AP_SCRIPT__', bundlePublicPath), 'utf8');
  fs.copyFileSync(path.join(publicDir, 'styles.css'), path.join(distDir, 'styles.css'));
  fs.copyFileSync(path.join(publicDir, 'favicon.svg'), path.join(distDir, 'favicon.svg'));

  console.log(`Built AeroPulse -> ${distDir} (${bundlePublicPath}, ${(jsFile.contents.length / 1024).toFixed(1)} KB)`);
}

build().catch(err => {
  console.error(err);
  process.exit(1);
});
