import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const srcDir = path.join(rootDir, 'src');
const publicDir = path.join(rootDir, 'public');
const distDir = path.join(rootDir, 'dist');

function walkFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) {
    return out;
  }
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full));
    } else if (/\.(js|mjs|html|css)$/i.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

test('WCAG 2.1 AA landmarks, combobox ARIA, skip link, aria-live, labels, high-contrast & reduced-motion exist', () => {
  const html = fs.readFileSync(path.join(publicDir, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(publicDir, 'styles.css'), 'utf8');

  assert.match(html, /href="#main-content"[^>]*class="skip-link"/);
  assert.match(html, /<header\b/);
  assert.match(html, /<nav\b[^>]*aria-label=/);
  assert.match(html, /<main\s+id="main-content"/);
  assert.match(html, /<footer\b/);
  assert.match(html, /<h1\b/);
  assert.match(html, /role="combobox"/);
  assert.match(html, /aria-expanded="false"/);
  assert.match(html, /aria-controls="citySearchDropdown"/);
  assert.match(html, /aria-live="polite"/);
  assert.match(html, /role="alert"/);
  assert.match(html, /<label\s+for="citySearchInput"/);
  assert.match(html, /<label\s+for="aiQuestionInput"/);
  assert.match(html, /<table\b[\s\S]*<caption>[\s\S]*<th\s+scope="col"/);

  assert.match(css, /:focus-visible/);
  assert.match(css, /\[data-theme="high-contrast"\]/);
  assert.match(css, /@media\s*\(\s*prefers-reduced-motion:\s*reduce\s*\)/);
});

test('Security headers, ESLint config, MIT license & zero unsafe JS patterns in src/ & public/', () => {
  assert.ok(fs.existsSync(path.join(rootDir, 'eslint.config.mjs')), 'Missing eslint.config.mjs');
  assert.ok(fs.existsSync(path.join(rootDir, 'LICENSE')), 'Missing LICENSE');

  const toml = fs.readFileSync(path.join(rootDir, 'netlify.toml'), 'utf8');
  assert.match(toml, /Strict-Transport-Security/i);
  assert.match(toml, /X-Frame-Options\s*=\s*"DENY"/i);
  assert.match(toml, /Content-Security-Policy\s*=\s*"[^"]*object-src 'none'/i);
  assert.match(toml, /Content-Security-Policy\s*=\s*"[^"]*frame-ancestors 'none'/i);

  const files = [...walkFiles(srcDir), ...walkFiles(publicDir)];
  assert.ok(files.length >= 6);
  for (const f of files) {
    const text = fs.readFileSync(f, 'utf8');
    assert.ok(!/\beval\s*\(/.test(text), `eval() found in ${f}`);
    assert.ok(!/\bnew\s+Function\s*\(/.test(text), `new Function() found in ${f}`);
    assert.ok(!/\bdocument\.write\s*\(/.test(text), `document.write() found in ${f}`);
    assert.ok(!/javascript:/i.test(text), `javascript: URI found in ${f}`);
  }
});

test('Built dist/ contains hashed JS bundle, valid syntax, and zero placeholders', () => {
  assert.ok(fs.existsSync(distDir), 'dist/ missing — run npm run build first');
  for (const rel of ['index.html', 'styles.css', 'favicon.svg']) {
    assert.ok(fs.existsSync(path.join(distDir, rel)), `Missing dist/${rel}`);
  }

  const distHtml = fs.readFileSync(path.join(distDir, 'index.html'), 'utf8');
  assert.ok(!/__AP_SCRIPT__/.test(distHtml), 'Unreplaced __AP_SCRIPT__ in dist/index.html');

  const assetsDir = path.join(distDir, 'assets');
  const bundles = fs.readdirSync(assetsDir).filter(f => /^app\.[a-f0-9]+\.js$/.test(f));
  assert.equal(bundles.length, 1);

  execFileSync(process.execPath, ['--check', path.join(assetsDir, bundles[0])], { stdio: 'pipe' });
});
