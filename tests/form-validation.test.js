'use strict';
// form-validation.js の「現在の挙動」を固定するテスト。
const { describe, it } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function submit(file, valid) {
  const source = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const listeners = {};
  const calls = [];
  const form = {
    addEventListener: (type, fn) => { listeners[type] = fn; },
    checkValidity: () => valid,
    classList: { add: (name) => calls.push(`class:${name}`) },
  };
  let onLoad;
  vm.runInNewContext(source, {
    window: { addEventListener: (type, fn) => { if (type === 'load') onLoad = fn; } },
    document: { getElementsByClassName: (name) => (name === 'needs-validation' ? [form] : []) },
  });
  onLoad();
  listeners.submit({
    preventDefault: () => calls.push('preventDefault'),
    stopPropagation: () => calls.push('stopPropagation'),
  });
  return calls;
}

for (const file of ['iframe/form-validation.js', 'bootstrap-4.5.0-examples/checkout/form-validation.js']) {
  describe(file, () => {
    it('入力が不正なら送信を止めて was-validated を付ける', () => {
      assert.deepStrictEqual(submit(file, false), ['preventDefault', 'stopPropagation', 'class:was-validated']);
    });

    it('入力が正しければ送信を止めず was-validated を付ける', () => {
      assert.deepStrictEqual(submit(file, true), ['class:was-validated']);
    });
  });
}
