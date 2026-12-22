'use strict';
// webtracking の tracking.js の「現在の挙動」を固定するテスト。
// vm 上のスタブ環境で実行するため、実際の通信は発生しない。
const { describe, it } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const TARGETS = [
  { name: 'ssk', cid: 'c12579546', endpoint: 'https://secure-link.jp/wt/tracking_v2.cgi' },
  { name: 'test', cid: 'c00102027', endpoint: 'https://test.secure-link.jp/wt/tracking_v2.cgi' },
];

const NOW = 1700000000000;

function run(name, { url = 'https://example.com/page', userAgent = 'Mozilla/5.0', stored, swt, swtData } = {}) {
  const source = fs.readFileSync(path.join(__dirname, '..', 'webtracking', name, 'tracking.js'), 'utf8');
  const storage = new Map();
  if (stored) storage.set('_wtdata', JSON.stringify(stored));
  const requests = [];

  class FakeXHR {
    constructor() { this.headers = {}; }
    open(method, target, async) { Object.assign(this, { method, target, async }); }
    setRequestHeader(key, value) { this.headers[key] = value; }
    send(body) { this.body = JSON.parse(body); requests.push(this); }
  }
  class FakeDate extends Date {
    constructor(...args) { super(...(args.length ? args : [NOW])); }
    static now() { return NOW; }
  }

  const parsed = new URL(url);
  const navigator = { userAgent };
  const context = {
    URL,
    Date: FakeDate,
    navigator,
    location: { href: url, origin: parsed.origin },
    document: { characterSet: 'UTF-8', title: 'タイトル', referrer: 'https://ref.example.com/' },
    screen: { width: 1920, height: 1080, colorDepth: 24 },
    localStorage: {
      getItem: (key) => (storage.has(key) ? storage.get(key) : null),
      setItem: (key, value) => storage.set(key, String(value)),
    },
    XMLHttpRequest: FakeXHR,
  };
  context.window = { navigator, XMLHttpRequest: FakeXHR, swt, swt_data: swtData };
  vm.runInNewContext(source, context);

  return {
    requests,
    body: requests[0]?.body,
    saved: storage.has('_wtdata') ? JSON.parse(storage.get('_wtdata')) : undefined,
  };
}

for (const { name, cid, endpoint } of TARGETS) {
  describe(`webtracking/${name}/tracking.js`, () => {
    it('初回訪問: 送信内容と保存内容', () => {
      const { requests, body, saved } = run(name);
      assert.strictEqual(requests.length, 1);
      const [req] = requests;
      assert.strictEqual(req.method, 'POST');
      assert.strictEqual(req.target, endpoint);
      assert.strictEqual(req.async, true);
      assert.strictEqual(req.withCredentials, true);
      assert.deepStrictEqual(req.headers, { 'Content-Type': 'application/json' });
      assert.match(body.uid, new RegExp(`^${NOW.toString(36)}[0-9a-z]{1,5}$`));
      assert.deepStrictEqual(body, {
        cid,
        uid: body.uid,
        char: 'utf-8',
        whc: '1920-1080-24',
        title: 'タイトル',
        page: 'https://example.com/page',
        ref: 'https://ref.example.com/',
        num: 1,
        cvs: '',
        lpo: '',
        lc: '',
        ctime: 0,
      });
      assert.deepStrictEqual(saved, { uid: body.uid, count: 1, time: NOW });
    });

    it('再訪問: uid を維持し、num を加算し、ctime は前回時刻(秒)', () => {
      const { body, saved } = run(name, { stored: { uid: 'abc', count: 4, time: 1600000000999 } });
      assert.strictEqual(body.uid, 'abc');
      assert.strictEqual(body.num, 5);
      assert.strictEqual(body.ctime, 1600000000);
      assert.strictEqual(saved.time, NOW);
    });

    it('cvsg が w で始まる: num を 1 に戻し cvs を設定。cvsg と lpo は page から除去', () => {
      const { body, saved } = run(name, {
        url: 'https://example.com/page?cvsg=w123&lpo=x&a=1#top',
        stored: { uid: 'abc', count: 4, lpo: 'old' },
      });
      assert.strictEqual(body.num, 1);
      assert.strictEqual(body.cvs, 'w123-1');
      // 現状の挙動: URL の lpo=x は読み取らず、保存済みの値を送る
      assert.strictEqual(body.lpo, 'old');
      assert.strictEqual(body.page, 'https://example.com/page?a=1#top');
      assert.strictEqual(saved.cvs, 'w123-1');
    });

    it('cvsg が w 以外: cvs と lpo を消去', () => {
      const { body } = run(name, {
        url: 'https://example.com/page?cvsg=z9',
        stored: { uid: 'abc', count: 4, cvs: 'w1-1', lpo: 'old' },
      });
      assert.strictEqual(body.num, 5);
      assert.strictEqual(body.cvs, '');
      assert.strictEqual(body.lpo, '');
      assert.strictEqual(body.page, 'https://example.com/page');
    });

    it('lpo のみ: 保存して送る。page の URL には残る', () => {
      const { body, saved } = run(name, { url: 'https://example.com/page?lpo=abc' });
      assert.strictEqual(body.lpo, 'abc');
      assert.strictEqual(saved.lpo, 'abc');
      assert.strictEqual(body.page, 'https://example.com/page?lpo=abc');
    });

    it('_ssklc: lc に入れて page から除去し、他のクエリと hash は残す', () => {
      const { body } = run(name, { url: 'https://example.com/page?a=1&_ssklc=k1#h' });
      assert.strictEqual(body.lc, 'k1');
      assert.strictEqual(body.page, 'https://example.com/page?a=1#h');
    });

    it('swt / swt_data: money のカンマを除去し、page_key と data を送る', () => {
      const { body } = run(name, { swt: { money: '1,234,567', page_key: 'pk' }, swtData: { k: 'v' } });
      assert.strictEqual(body.money, '1234567');
      assert.strictEqual(body.page_key, 'pk');
      assert.deepStrictEqual(body.data, { k: 'v' });
    });

    it('swt.money に数字以外が含まれる場合は空文字', () => {
      assert.strictEqual(run(name, { swt: { money: '12.5' } }).body.money, '');
    });

    it('User-Agent に http を含む場合は送信も保存もしない', () => {
      const { requests, saved } = run(name, { userAgent: 'Googlebot/2.1 (+http://www.google.com/bot.html)' });
      assert.strictEqual(requests.length, 0);
      assert.strictEqual(saved, undefined);
    });

    it('現状の挙動(不具合の可能性): http を含まない bot の User-Agent は送信される', () => {
      // botPattern の判定が go() の呼び出しより後にあるため、送信を止められない
      assert.strictEqual(run(name, { userAgent: 'AhrefsBot' }).requests.length, 1);
    });
  });
}
