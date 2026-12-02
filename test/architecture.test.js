'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

/**
 * Penjaga aturan dependensi: `require` hanya boleh menunjuk ke lapisan yang
 * sama atau lebih ke dalam. main/ adalah composition root, jadi boleh menyebut
 * semuanya, dan tidak boleh disebut lapisan mana pun.
 */

const SRC = path.resolve(__dirname, '../src');

const ALLOWED_LAYERS = {
  domain: ['domain'],
  application: ['application', 'domain'],
  infrastructure: ['infrastructure', 'application', 'domain'],
  interfaces: ['interfaces', 'application', 'domain'],
  main: ['main', 'interfaces', 'infrastructure', 'application', 'domain'],
};

// Lapisan dalam tidak boleh memakai paket npm sama sekali.
const PURE_LAYERS = ['domain', 'application'];

function listFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return listFiles(full);
    return full.endsWith('.js') ? [full] : [];
  });
}

const layerOf = (file) => path.relative(SRC, file).split(path.sep)[0];

// Komentar dibuang supaya JSDoc import('...') tidak ikut diperiksa.
function requiresOf(file) {
  const code = fs
    .readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
  return [...code.matchAll(/require\(\s*'([^']+)'\s*\)/g)].map((match) => match[1]);
}

const files = listFiles(SRC);

test('setiap berkas di src/ berada di salah satu lapisan', () => {
  const stray = files.filter((file) => !Object.hasOwn(ALLOWED_LAYERS, layerOf(file)));
  assert.deepEqual(stray.map((file) => path.relative(SRC, file)), []);
});

test('require hanya menunjuk ke lapisan yang sama atau lebih ke dalam', () => {
  const violations = [];

  for (const file of files) {
    const layer = layerOf(file);
    for (const spec of requiresOf(file)) {
      if (!spec.startsWith('.')) continue;
      const target = layerOf(path.resolve(path.dirname(file), spec));
      if (!ALLOWED_LAYERS[layer]?.includes(target)) {
        violations.push(`${path.relative(SRC, file)} -> ${spec}`);
      }
    }
  }

  assert.deepEqual(violations, []);
});

test('domain dan application tidak memakai paket npm', () => {
  const violations = [];

  for (const file of files.filter((f) => PURE_LAYERS.includes(layerOf(f)))) {
    for (const spec of requiresOf(file)) {
      if (!spec.startsWith('.') && !spec.startsWith('node:')) {
        violations.push(`${path.relative(SRC, file)} -> ${spec}`);
      }
    }
  }

  assert.deepEqual(violations, []);
});

// Menangkap path require yang salah ketik tanpa perlu database menyala.
test('semua require relatif menunjuk ke berkas yang ada', () => {
  const broken = [];

  for (const file of files) {
    for (const spec of requiresOf(file)) {
      if (!spec.startsWith('.')) continue;
      try {
        require.resolve(path.resolve(path.dirname(file), spec));
      } catch {
        broken.push(`${path.relative(SRC, file)} -> ${spec}`);
      }
    }
  }

  assert.deepEqual(broken, []);
});
