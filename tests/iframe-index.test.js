'use strict';
// iframe/index.html が参照する Bootstrap の CSS / JS がリポジトリ内に存在することを確認する。
const { it } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const dir = path.join(__dirname, '..', 'iframe');
const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');

for (const file of ['bootstrap.css', 'bootstrap.bundle.js']) {
  it(`iframe/index.html の ${file} の参照先が存在する`, () => {
    const ref = html.match(new RegExp(`(?:src|href)="([^"]*/${file.replaceAll('.', '\\.')})"`));
    assert.ok(ref, `${file} への参照がない`);
    assert.ok(fs.existsSync(path.resolve(dir, ref[1])), `参照先がない: ${ref[1]}`);
  });
}
