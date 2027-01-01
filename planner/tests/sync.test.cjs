// 서버 저장(sync.js)을 실제 저장소 서버(server/travel-store/store.py)와 두 기기로 맞춰 본다.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const crypto = require('node:crypto');
const {spawn} = require('node:child_process');

const KEY = 'sync-test-key-0123456789abcdef';
const source = fs.readFileSync(path.join(__dirname, '..', 'sync.js'), 'utf8');

function device(fetchImpl, extra = {}) {
  class Storage {
    getItem(k) { return Object.prototype.hasOwnProperty.call(this, k) ? this[k] : null; }
    setItem(k, v) { this[k] = String(v); }
    removeItem(k) { delete this[k]; }
    clear() { Object.keys(this).forEach(k => delete this[k]); }
  }
  const localStorage = new Storage(), sessionStorage = new Storage();
  const ctx = {
    Storage, localStorage, sessionStorage, fetch: fetchImpl, AbortController, JSON, Date, setTimeout, clearTimeout, setInterval: () => 0, Promise, Object, String, Error,
    TextEncoder, crypto: globalThis.crypto, Uint8Array, Array,
    CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } },
    document: {querySelector: q => (extra.meta && q.includes('tp-store') ? {content: extra.meta} : null), addEventListener() {}, dispatchEvent() {}, visibilityState: 'visible'},
    location: {reloads: 0, reload() { this.reloads++; }},
  };
  ctx.window = ctx; ctx.addEventListener = () => {};
  vm.createContext(ctx);
  return {ctx, boot() { vm.runInContext(source, ctx); return ctx.TPSync; }};
}

test('two devices share budget and records through the store, keeping both sides safe', async t => {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ts-'));
  const port = 20000 + Math.floor(Math.random() * 20000);
  const srv = spawn('python3', [path.join(__dirname, '..', '..', 'server', 'travel-store', 'store.py'), '--data', dir, '--port', String(port)],
    {env: {...process.env, TRAVEL_KEY_SHA256: crypto.createHash('sha256').update(KEY).digest('hex')}, stdio: 'ignore'});
  t.after(() => srv.kill());
  const url = 'http://127.0.0.1:' + port;
  for (let i = 0; i < 50; i++) { try { await fetch(url + '/api/health'); break; } catch { await new Promise(r => setTimeout(r, 100)); } }
  // 연결 주소는 https 만 받으므로 시험에서는 https 주소를 로컬 서버로 돌린다
  const viaLocal = (u, o) => fetch(u.replace('https://toss-server.test.ts.net:8443', url), o);

  const A = device(viaLocal);
  A.ctx.localStorage.setItem('tp-pool-trip', '{"card":300000,"cash":20000}');
  A.ctx.localStorage.setItem('tp-exp-trip', '[{"id":"e1","amt":1000}]');
  A.ctx.localStorage.setItem('tp-site-key', 'secret');
  const a = A.boot();
  await assert.rejects(a.connect('https://toss-server.test.ts.net:8443', 'wrong-key-0123456789'), /저장 키/);
  await a.connect('https://toss-server.test.ts.net:8443', KEY);
  let state = await (await fetch(url + '/api/state', {headers: {Authorization: 'Bearer ' + KEY}})).json();
  assert.equal(state.items['tp-pool-trip'].v, '{"card":300000,"cash":20000}');
  assert.equal(state.items['tp-site-key'], undefined);
  assert.equal(Object.keys(state.items).some(k => k.startsWith('tp-sync-')), false);

  const B = device(viaLocal);
  B.ctx.localStorage.setItem('tp-pool-trip', '{"card":1}');
  B.ctx.localStorage.setItem('tp-ck-trip', '{"passport":true}');
  const b = B.boot();
  await b.connect('https://toss-server.test.ts.net:8443', KEY);
  assert.equal(B.ctx.localStorage.getItem('tp-pool-trip'), '{"card":300000,"cash":20000}');
  assert.equal(JSON.parse(B.ctx.localStorage.getItem('tp-sync-before')).items['tp-pool-trip'], '{"card":1}');
  assert.equal(B.ctx.localStorage.getItem('tp-exp-trip'), '[{"id":"e1","amt":1000}]');

  await a.now();
  assert.equal(A.ctx.localStorage.getItem('tp-ck-trip'), '{"passport":true}');

  await new Promise(r => setTimeout(r, 5));
  A.ctx.localStorage.setItem('tp-pool-trip', '{"card":500000}');
  A.ctx.localStorage.removeItem('tp-ck-trip');
  await a.now();
  await b.now();
  assert.equal(B.ctx.localStorage.getItem('tp-pool-trip'), '{"card":500000}');
  assert.equal(B.ctx.localStorage.getItem('tp-ck-trip'), null);
  assert.equal(B.ctx.localStorage.getItem('tp-site-key'), null);

  // 서버가 꺼져 있을 때 고친 값은 남아 있다가 다시 닿으면 올라간다
  const C = device(() => Promise.reject(new TypeError('offline')));
  C.ctx.localStorage.setItem('tp-sync-cfg', JSON.stringify({url: 'https://toss-server.test.ts.net:8443', key: KEY, joined: 1}));
  const c = C.boot();
  C.ctx.localStorage.setItem('tp-pool-trip', '{"card":7}');
  await c.now();
  assert.equal(c.status().state, 'error');
  assert.ok(c.status().pending >= 1);
  C.ctx.fetch = viaLocal;
  // fetch 는 부를 때 찾으므로 바꾼 뒤 다시 맞춘다
  await c.now();
  assert.equal(c.status().state, 'ok');
  await b.now();
  assert.equal(B.ctx.localStorage.getItem('tp-pool-trip'), '{"card":7}');
});

test('connects with only the Tailscale account when the store allows it', async t => {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ts-'));
  const port = 20000 + Math.floor(Math.random() * 20000);
  const srv = spawn('python3', [path.join(__dirname, '..', '..', 'server', 'travel-store', 'store.py'), '--data', dir, '--port', String(port)],
    {env: {...process.env, TRAVEL_ALLOWED_LOGIN: 'me@example.com', TRAVEL_LOGIN_ONLY: '1'}, stdio: 'ignore'});
  t.after(() => srv.kill());
  const url = 'http://127.0.0.1:' + port;
  for (let i = 0; i < 50; i++) { try { await fetch(url + '/api/health'); break; } catch { await new Promise(r => setTimeout(r, 100)); } }
  // tailscale serve 가 붙이는 계정 머리를 시험에서 대신 붙인다
  const viaTailscale = (u, o) => fetch(u.replace('https://toss-server.test.ts.net:8443', url), {...o, headers: {...o.headers, 'Tailscale-User-Login': 'me@example.com'}});
  const D = device(viaTailscale);
  D.ctx.localStorage.setItem('tp-pool-trip', '{"card":120000}');
  const d = D.boot();
  await d.connect('https://toss-server.test.ts.net:8443', '');
  assert.equal(d.status().state, 'ok');
  const state = await (await viaTailscale(url + '/api/state', {headers: {}})).json();
  assert.equal(state.items['tp-pool-trip'].v, '{"card":120000}');
});

test('a companion without Tailscale joins with the site password, and edits made at the same time are merged', async t => {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ts-'));
  const port = 20000 + Math.floor(Math.random() * 20000);
  const srv = spawn('python3', [path.join(__dirname, '..', '..', 'server', 'travel-store', 'store.py'), '--data', dir, '--port', String(port)],
    {env: {...process.env, TRAVEL_ALLOWED_LOGIN: 'me@example.com', TRAVEL_LOGIN_ONLY: '1'}, stdio: 'ignore'});
  t.after(() => srv.kill());
  const url = 'http://127.0.0.1:' + port, ADDR = 'https://toss-server.test.ts.net:8443';
  for (let i = 0; i < 50; i++) { try { await fetch(url + '/api/health'); break; } catch { await new Promise(r => setTimeout(r, 100)); } }
  const mine = (u, o) => fetch(u.replace(ADDR, url), {...o, headers: {...o.headers, 'Tailscale-User-Login': 'me@example.com'}});
  const funnel = (u, o) => fetch(u.replace(ADDR, url), {...o, headers: {...o.headers, 'Tailscale-Funnel-Request': '?1'}});

  // 지훈: 사이트 비밀번호로 연 기기, Tailscale 로 연결 → 사이트 토큰 등록
  const J = device(mine, {meta: ADDR});
  J.ctx.localStorage.setItem('tp-site-key', 'c2l0ZS1rZXk=');
  J.ctx.localStorage.setItem('tp-me', '지훈');
  J.ctx.localStorage.setItem('tp-exp-trip', JSON.stringify([{id: 'a', amt: 1000}]));
  const j = J.boot();
  await j.now();
  assert.equal(j.status().state, 'ok');
  assert.equal(j.status().url, ADDR);

  // 지윤: Tailscale 없음, 같은 사이트 비밀번호, 아무것도 안 넣고 처음 열기만 함
  const Y = device(funnel, {meta: ADDR});
  Y.ctx.localStorage.setItem('tp-site-key', 'c2l0ZS1rZXk=');
  Y.ctx.localStorage.setItem('tp-me', '지윤');
  Y.ctx.localStorage.setItem('tp-exp-trip', JSON.stringify([{id: 'b', amt: 2000}]));
  const y = Y.boot();
  await y.now();
  assert.equal(y.status().state, 'ok');
  assert.equal(Y.ctx.localStorage.getItem('tp-me'), '지윤');
  assert.deepEqual(JSON.parse(Y.ctx.localStorage.getItem('tp-exp-trip')).map(x => x.id).sort(), ['a', 'b']);
  await j.now();
  assert.deepEqual(JSON.parse(J.ctx.localStorage.getItem('tp-exp-trip')).map(x => x.id).sort(), ['a', 'b']);
  assert.equal(J.ctx.localStorage.getItem('tp-me'), '지훈');

  // 비밀번호가 다른(옛) 기기는 못 들어온다
  const X = device(funnel, {meta: ADDR});
  X.ctx.localStorage.setItem('tp-site-key', 'b2xkLWtleQ==');
  const x = X.boot();
  await x.now();
  assert.equal(x.status().state, 'error');
  assert.match(x.status().msg, /사이트 비밀번호/);

  // 연결을 끊은 기기는 저절로 다시 붙지 않는다
  y.disconnect();
  assert.equal(y.status().on, false);
});

test('a deleted expense stays deleted when two devices merge, and a device fetches only what changed', async t => {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ts-'));
  const port = 20000 + Math.floor(Math.random() * 20000);
  const srv = spawn('python3', [path.join(__dirname, '..', '..', 'server', 'travel-store', 'store.py'), '--data', dir, '--port', String(port)],
    {env: {...process.env, TRAVEL_ALLOWED_LOGIN: 'me@example.com', TRAVEL_LOGIN_ONLY: '1'}, stdio: 'ignore'});
  t.after(() => srv.kill());
  const url = 'http://127.0.0.1:' + port, ADDR = 'https://toss-server.test.ts.net:8443';
  for (let i = 0; i < 50; i++) { try { await fetch(url + '/api/health'); break; } catch { await new Promise(r => setTimeout(r, 100)); } }
  const seen = [];
  const mine = (u, o) => { seen.push(u); return fetch(u.replace(ADDR, url), {...o, headers: {...o.headers, 'Tailscale-User-Login': 'me@example.com'}}); };
  const A = device(mine, {meta: ADDR});
  A.ctx.localStorage.setItem('tp-exp-trip', JSON.stringify([{id: 'a', amt: 1}, {id: 'b', amt: 2}]));
  const a = A.boot(); await a.now();
  const B = device(mine, {meta: ADDR});
  const b = B.boot(); await b.now();
  // B 가 오프라인에서 b 를 지우는 동안 A 는 c 를 더한다
  const offline = B.ctx.fetch; B.ctx.fetch = () => Promise.reject(new TypeError('offline'));
  B.ctx.localStorage.setItem('tp-exp-trip', JSON.stringify([{id: 'a', amt: 1}]));
  B.ctx.localStorage.setItem('tp-exdel-trip', JSON.stringify(['b']));
  await b.now();
  await new Promise(r => setTimeout(r, 5));
  A.ctx.localStorage.setItem('tp-exp-trip', JSON.stringify([{id: 'a', amt: 1}, {id: 'b', amt: 2}, {id: 'c', amt: 3}]));
  await a.now();
  B.ctx.fetch = offline;
  await b.now();
  assert.deepEqual(JSON.parse(B.ctx.localStorage.getItem('tp-exp-trip')).map(x => x.id).sort(), ['a', 'c']);
  seen.length = 0;
  await a.now();
  assert.ok(seen.some(u => /\/api\/state\?since=\d+$/.test(u)), 'a joined device asks only for newer changes');
  assert.deepEqual(JSON.parse(A.ctx.localStorage.getItem('tp-exp-trip')).map(x => x.id).sort(), ['a', 'c']);
});

test('a new page still syncs with an older store that does not know since', async () => {
  let calls = 0;
  const items = {'tp-pool-trip': {v: '{"card":9}', t: 5}};
  const old = async (u, o) => {
    calls++;
    if (u.includes('?since=')) return new Response('{"error":"not found"}', {status: 404});
    if (o.method === 'POST') return new Response(JSON.stringify({took: 0, items}), {status: 200});
    return new Response(JSON.stringify({items, now: Date.now()}), {status: 200});
  };
  const D = device(old);
  D.ctx.Response = Response;
  D.ctx.localStorage.setItem('tp-sync-cfg', JSON.stringify({url: 'https://x.test.ts.net:8443', joined: 1}));
  D.ctx.localStorage.setItem('tp-sync-meta', JSON.stringify({t: {}, d: {}, seq: 3}));
  const d = D.boot();
  await d.now();
  assert.equal(d.status().state, 'ok');
  assert.equal(D.ctx.localStorage.getItem('tp-pool-trip'), '{"card":9}');
});
