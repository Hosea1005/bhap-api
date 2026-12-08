import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Penjaga alur lapisan: routes -> controllers -> services -> repositories.
 *
 * Setiap folder di src/ hanya boleh meng-`import` folder yang tercantum di
 * bawah. app.js, server.js, dan container.js adalah perakit, jadi boleh
 * menyebut semuanya.
 */

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src');

const SHARED = ['constants', 'errors', 'utils'];

const ALLOWED_LAYERS = {
  // empat lapisan utama
  routes: ['routes', 'controllers', 'middlewares', 'validators', 'config', ...SHARED],
  controllers: ['controllers', 'presenters', 'config', ...SHARED],
  services: ['services', 'rules', 'models', ...SHARED],
  repositories: ['repositories', 'database', 'models', ...SHARED],
  // pendukung
  database: ['database', ...SHARED],
  integrations: ['integrations', 'models', ...SHARED],
  middlewares: ['middlewares', 'presenters', 'config', ...SHARED],
  validators: ['validators', 'config', ...SHARED],
  presenters: ['presenters', 'config', ...SHARED],
  docs: ['docs', 'validators', 'middlewares', 'config', ...SHARED],
  rules: ['rules', 'models', ...SHARED],
  models: ['models', 'rules', ...SHARED],
  config: ['config', ...SHARED],
  // utils/logger.js butuh config (level log, kredensial Loki). Aman: config
  // adalah daun (tidak meng-import apa pun dari src/), jadi tidak ada siklus.
  // Memindahkan logger ke config/ justru melanggar aturan lain, karena
  // services/ boleh memakai logger (lewat utils) tapi tidak boleh ke config.
  utils: ['utils', 'config'],
  errors: ['errors'],
  constants: ['constants'],
};
const ASSEMBLERS = ['app', 'server', 'container'];

// Logika bisnis tidak boleh memakai paket npm sama sekali.
const PURE_LAYERS = ['services', 'rules', 'models', 'errors', 'constants'];

function listFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return listFiles(full);
    return full.endsWith('.js') ? [full] : [];
  });
}

// 'services/x.js' -> 'services'; 'constants.js' -> 'constants'
const layerOf = (file) => path.relative(SRC, file).split(path.sep)[0].replace(/\.js$/, '');

// import ... from '...', export ... from '...', dan import '...'. Komentar
// dibuang supaya JSDoc import('...') tidak ikut diperiksa.
function importsOf(file) {
  const code = fs
    .readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
  const pattern = /(?:^|\n)\s*(?:import|export)\s[^'";]*?from\s*'([^']+)'|(?:^|\n)\s*import\s*'([^']+)'/g;
  return [...code.matchAll(pattern)].map((match) => match[1] ?? match[2]);
}

const files = listFiles(SRC);

test('setiap berkas di src/ berada di salah satu lapisan', () => {
  const stray = files.filter(
    (file) => !Object.hasOwn(ALLOWED_LAYERS, layerOf(file)) && !ASSEMBLERS.includes(layerOf(file))
  );
  assert.deepEqual(stray.map((file) => path.relative(SRC, file)), []);
});

test('import mengikuti alur routes -> controllers -> services -> repositories', () => {
  const violations = [];

  for (const file of files) {
    const layer = layerOf(file);
    if (ASSEMBLERS.includes(layer)) continue;
    for (const spec of importsOf(file)) {
      if (!spec.startsWith('.')) continue;
      const target = layerOf(path.resolve(path.dirname(file), spec));
      if (!ALLOWED_LAYERS[layer]?.includes(target)) {
        violations.push(`${path.relative(SRC, file)} -> ${spec}`);
      }
    }
  }

  assert.deepEqual(violations, []);
});

test('services dan logika bisnis tidak memakai paket npm', () => {
  const violations = [];

  for (const file of files.filter((f) => PURE_LAYERS.includes(layerOf(f)))) {
    for (const spec of importsOf(file)) {
      if (!spec.startsWith('.') && !spec.startsWith('node:')) {
        violations.push(`${path.relative(SRC, file)} -> ${spec}`);
      }
    }
  }

  assert.deepEqual(violations, []);
});

// ES Modules tidak menebak ekstensi atau index.js: spesifier harus menunjuk
// berkas yang benar-benar ada. Menangkap salah ketik tanpa database menyala.
test('semua import relatif menunjuk ke berkas yang ada', () => {
  const broken = [];

  for (const file of files) {
    for (const spec of importsOf(file)) {
      if (!spec.startsWith('.')) continue;
      const target = path.resolve(path.dirname(file), spec);
      if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
        broken.push(`${path.relative(SRC, file)} -> ${spec}`);
      }
    }
  }

  assert.deepEqual(broken, []);
});

test('tidak ada sisa CommonJS di src/', () => {
  const leftovers = files.filter((file) =>
    /\brequire\(|\bmodule\.exports\b/.test(
      fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '')
    )
  );
  assert.deepEqual(leftovers.map((file) => path.relative(SRC, file)), []);
});
