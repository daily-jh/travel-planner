const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');
const path = require('node:path');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');

test('share schema accepts legacy values and timestamped unchecks', () => {
  const source = read('app.js');
  const validators = source.slice(source.indexOf('  function safeRecord('), source.indexOf('  function commitRecords('));
  const scope = {slug: 'test', names: ['A'], isPool: who => who === '공금카드'};
  const validate = vm.runInNewContext(validators + '\nvalidateSync', scope);
  const base = {v: 1, trip: 'test', from: 'A'};
  const exp = {id: 'entry-1', amt: 1000, who: '공금카드', cat: '식사', what: '식사', date: '2/28'};
  assert.equal(validate({...base, ck: {ready: true}, ex: [exp]}), true);
  assert.equal(validate({...base, dl: {ticket: false}, checkTime: {dl: {ticket: 100}}, ex: [{...exp, fx: 9.5}]}), true);
  assert.equal(validate({...base, v: 2}), false);
  assert.equal(validate({...base, trip: 'another'}), false);
  assert.equal(validate({...base, ex: [{...exp, amt: -1}]}), false);
  assert.equal(validate({...base, ex: [{...exp, id: 'invalid id'}]}), false);
  assert.equal(validate({...base, ck: JSON.parse('{"__proto__":true}')}), false);
});

test('cache cleanup preserves other projects and fetch excludes downloads and lock requests', async () => {
  const listeners = {};
  const removed = [];
  const current = 'travel-planner:/travel-planner/:new';
  const previous = 'travel-planner:/travel-planner/:old';
  vm.runInNewContext(read('sw.js').replace('__VER__', 'new').replace('__PRE__', '[]'), {
    URL, location: {origin: 'https://example.test'},
    self: {
      registration: {scope: 'https://example.test/travel-planner/'},
      clients: {claim: () => Promise.resolve()},
      addEventListener: (event, listener) => { listeners[event] = listener; },
    },
    caches: {
      keys: async () => [current, previous, 'different-app', 'travel-planner:/other/:old'],
      delete: async key => { removed.push(key); },
    },
  });
  let cleanup;
  listeners.activate({waitUntil: promise => { cleanup = promise; }});
  await cleanup;
  assert.deepEqual(removed, [previous]);
  for (const route of ['/other/', '/travel-planner/?lock', '/travel-planner/trips/t/d-secret/calendar.ics']) {
    listeners.fetch({
      request: {method: 'GET', url: 'https://example.test' + route},
      respondWith: () => assert.fail('The worker should leave this request alone'),
    });
  }
});

test('password-protected sharing round-trips and rejects an incorrect password', async () => {
  const source = read('app.js');
  const code = source.slice(source.indexOf('  var b64e='), source.indexOf('  function safeRecord('));
  const crypto = require('node:crypto').webcrypto;
  const context = {crypto, window: {crypto}, TextEncoder, TextDecoder, btoa, atob, Blob, Response};
  let password = 'travel test password';
  context.prompt = () => password;
  const functions = vm.runInNewContext(code + '\n({pack, sealShare, openShare})', context);
  const packed = await functions.pack({trip: 'sample'});
  const link = await functions.sealShare(packed, password);
  assert.match(link, /^e[A-Za-z0-9_-]+$/);
  assert.notEqual(link, await functions.sealShare(packed, password));
  assert.equal((await functions.openShare(link)).trip, 'sample');
  assert.equal((await functions.openShare(packed)).trip, 'sample');
  password = 'incorrect password';
  await assert.rejects(functions.openShare(link));
});

test('trip library uses inclusive travel dates and hold overrides historical dates', () => {
  const source = read('app.js');
  const start = source.indexOf('function tpTripStatus(');
  const end = source.indexOf('\n(function(){', start);
  assert.ok(start >= 0 && end > start);
  const status = vm.runInNewContext(source.slice(start,end) + '\n tpTripStatus');
  assert.equal(status('2026-12-04','2026-12-05',false,'2026-12-03'),'upcoming');
  assert.equal(status('2026-12-04','2026-12-05',false,'2026-12-04'),'active');
  assert.equal(status('2026-12-04','2026-12-05',false,'2026-12-05'),'active');
  assert.equal(status('2026-12-04','2026-12-05',false,'2026-12-06'),'past');
  assert.equal(status('2026-12-04','2026-12-04',false,'2026-12-04'),'active');
  assert.equal(status('2026-12-04','2026-12-05',true,'2026-12-06'),'hold');
});

test('route workspace navigation clamps at boundaries and handles a separate place', () => {
  const source = read('app.js');
  const start = source.indexOf('function tpRouteIndex(');
  const end = source.indexOf('\n(function(){', start);
  const {tpRouteIndex: index, tpRouteStep: step} = vm.runInNewContext(source.slice(start,end)+'\n({tpRouteIndex,tpRouteStep})');
  assert.equal(index(['a','b'],'b'),1);
  assert.equal(index(['a','b'],'c'),-1);
  assert.equal(step(0,-1,2),0);
  assert.equal(step(0,1,2),1);
  assert.equal(step(1,1,2),1);
  assert.equal(step(-1,1,2),0);
  assert.equal(step(-1,-1,2),1);
  assert.equal(step(0,1,0),-1);
});

test('nearby sorting uses recorded values and places unknown values last', () => {
  const source=read('live.js');
  const code=source.slice(0,source.indexOf('// ================================================================ 현지 실전 기능'));
  const {tpNearCategory:cat,tpNearRating:rating,tpNearOrder:order}=vm.runInNewContext(code+'\n({tpNearCategory,tpNearRating,tpNearOrder})');
  assert.equal(cat([], 'cafe'),true);
  assert.equal(cat(['eat','cafe'],'shop'),false);
  assert.equal(cat(['eat','cafe'],'cafe'),true);
  assert.equal(rating('4.2(2,873)'),4.2);
  assert.equal(rating('미상'),null);
  assert.equal(rating('5.2'),null);
  const a={id:0,d:null,x:{r:''},score:1}, b={id:1,d:2,x:{r:'4.3'},score:3};
  assert.ok(order(a,b,'distance')>0);
  assert.ok(order(a,b,'rating')>0);
  assert.ok(order(a,b,'recommended')<0);
});
test('adjusted course detects explicit overlaps without inferring missing ranges', () => {
  const source=read('day-adjust.js');
  const code=source.slice(0,source.indexOf('(function () {'));
  const {tpAdjustRange:range,tpAdjustConflicts:check}=vm.runInNewContext(code+'\n({tpAdjustRange,tpAdjustConflicts})');
  const rows=[{time:'10:00-11:00'},{time:'10:30~12:00'},{time:'12:00'},{time:'12:00–13:00'}];
  assert.equal(check(rows,0,0).pairs.length,1);
  assert.equal(check(rows,0,0).unknown,1);
  assert.equal(check(rows,1,30).pairs.length,0);
  assert.equal(range('24:00-25:00',0),null);
  assert.equal(range('23:30-01:00',0)[1],1500);
  assert.equal(check([{time:'10:00-11:00'},{time:'11:00-12:00'}],0,0).pairs.length,0);
});

test('shared expense summary excludes common fund payments from personal settlement', () => {
  const source=read('app.js');
  const code=source.slice(source.indexOf('function tpSpendSummary('),source.indexOf('// ---------------------------------------------------------------- 여행 도구'));
  const {tpSpendSummary:sum,tpEqualSettlement:settle}=vm.runInNewContext(code+'\n({tpSpendSummary,tpEqualSettlement})');
  const s=sum([{amt:900,who:'공금카드',date:'12/4',cat:'식비'},{amt:300,who:'A',date:'12/4',cat:'식비'},{amt:100,who:'B',date:'12/5',cat:'교통'}],['A','B','C']);
  assert.equal(s.total,1300);assert.equal(s.pool,900);assert.equal(s.advanced,400);assert.equal(s.byDay['12/4'],1200);
  const m=settle(s,['A','B','C'],1);assert.equal(m.reduce((a,b)=>a+b.amount,0),166);assert.equal(m[0].to,'A');
  const unknown=sum([{amt:100,who:'X',date:'12/4'}],['A','B']);assert.equal(settle(unknown,['A','B'],1),null);
  const onlyPool=sum([{amt:500,who:'공금현금',date:'12/4'}],['A','B']);assert.equal(settle(onlyPool,['A','B'],1).length,0);
  const odd=sum([{amt:1.01,who:'A',date:'12/4'}],['A','B']);assert.equal(settle(odd,['A','B'],100)[0].amount,0.5);
});


test('prep deadline classifications separate elapsed and uncertain open dates from readiness', () => {
  const source=read('app.js');
  const code=source.slice(source.indexOf('function tpPrepProgress('),source.indexOf('(function(){\n  var before=document.getElementById'));
  const f=vm.runInNewContext(code+'\n({state:tpPrepDeadlineState,progress:tpPrepProgress})');
  const at=1700000000000, day=864e5;
  assert.equal(f.state(at,false,false,false,at-1),'scheduled');
  assert.equal(f.state(at,true,false,false,at),'action');
  assert.equal(f.state(at,true,false,false,at+day),'elapsed');
  assert.equal(f.state(at,false,false,false,at),'elapsed');
  assert.equal(f.state(at,false,true,false,at+7*day),'action');
  assert.equal(f.state(at,false,true,false,at+7*day+1),'review');
  assert.equal(f.state(NaN,false,true,false,at),'unknown');
  assert.equal(f.state(at,false,false,true,at+day),'done');
  assert.equal(f.progress(0,0).percent,null);
  assert.equal(f.progress(3,2).percent,67);
});

test('local photo album sorting and day filter preserve existing photo ids', () => {
  const source=read('app.js');
  const code=source.slice(source.indexOf('  function albumItems()'),source.indexOf('  function renderAlbum()'));
  const scope={photos:[{id:'b',blk:'blk-1-1',t:20},{id:'a',blk:'blk-1-2',t:10},{id:'c',blk:'blk-2-1',t:30}],albumDay:'1',C:{days:[{blocks:[{place:'A'},{place:'B'}]},{blocks:[{place:'C'}]}]}};
  const f=vm.runInNewContext(code+'\n({items:albumItems,label:albumLabel})',scope);
  assert.deepEqual(Array.from(f.items(),p=>p.id),['a','b']);
  scope.albumDay='2';assert.deepEqual(Array.from(f.items(),p=>p.id),['c']);
  scope.albumDay='3';assert.equal(f.items().length,0);
  assert.equal(f.label(scope.photos[0]),'1일차 · A');
});


test('motion helpers clamp album pages and schematic scroll progress',()=>{
 const src=read('app.js');const code=src.slice(src.indexOf('function tpAlbumPage('),src.indexOf('(function(){\n  var lines=Array.from(document.querySelectorAll'));
 const f=vm.runInNewContext(code+'\n({page:tpAlbumPage,progress:tpJourneyFraction})');
 assert.equal(f.page(0,-1,3),0);assert.equal(f.page(2,1,3),2);assert.equal(f.page(1,1,3),2);assert.equal(f.page(0,1,0),0);
 assert.equal(f.progress(800,100,800),0);assert.equal(f.progress(0,100,800),1);assert.ok(Math.abs(f.progress(494,100,800)-.5)<1e-9);
});
test('near sheet snaps to closest of three detents',()=>{
 const src=read('live.js');const f=vm.runInNewContext(src.slice(src.indexOf('function tpNearSnap('))+'\ntpNearSnap');
 assert.equal(f(.45),'compact');assert.equal(f(.62),'medium');assert.equal(f(.9),'full');assert.equal(f(.2),'compact');
});


test('candidate coordinate validation and zoom-dependent clustering',()=>{
 const src=read('live.js');const code=src.slice(src.indexOf('function tpCoordValid('));const f=vm.runInNewContext(code+'\n({valid:tpCoordValid,cluster:tpClusterPoints})');
 assert.equal(f.valid([37.1,127.1]),true);assert.equal(f.valid([null,127]),false);assert.equal(f.valid(['37',127]),false);assert.equal(f.valid([91,127]),false);assert.equal(f.valid([37,181]),false);assert.equal(f.valid(null),false);assert.equal(f.valid([89,127]),false);
 const rows=[{id:1,xy:[37,127]},{id:2,xy:[37.1,127.1]},{id:3,xy:[38,128]},{id:4,xy:null}];
 const project=scale=>p=>[(p.xy[1]-127)*scale,(p.xy[0]-37)*scale];
 assert.deepEqual(Array.from(f.cluster(rows,project(100),54),g=>Array.from(g,p=>p.id)),[[1,2],[3]]);
 assert.deepEqual(Array.from(f.cluster(rows,project(1000),54),g=>Array.from(g,p=>p.id)),[[1],[2],[3]]);
});


test('near map clusters adjacent cell boundary points consistently regardless of filter sort',()=>{
 const src=read('live.js');const f=vm.runInNewContext(src.slice(src.indexOf('function tpCoordValid('))+'\ntpClusterPoints');
 const p=[{id:2,xy:[37,127],q:[55,0]},{id:1,xy:[37,127],q:[53,0]},{id:3,xy:[37,127],q:[160,0]}];
 assert.deepEqual(Array.from(f(p,x=>x.q,54),g=>Array.from(g,x=>x.id)),[[1,2],[3]]);
});


test('vault deletion targets exactly one slot and preserves original state until commit',()=>{
 const src=read('live.js');const f=vm.runInNewContext(src.slice(src.indexOf('function tpVaultAfterDelete('))+'\ntpVaultAfterDelete');
 const v={t:{a:'A',b:'B'},used:{a:1,b:1},mine:[{id:'a'},{id:'b'}]};
 const cleared=f(v,'a',false);assert.equal(cleared.t.a,undefined);assert.equal(cleared.t.b,'B');assert.equal(cleared.mine.length,2);assert.equal(v.t.a,'A');
 const removed=f(v,'a',true);assert.equal(removed.mine.length,1);assert.equal(removed.mine[0].id,'b');assert.equal(v.mine.length,2);
});


test('search ranking normalizes full-width input, prioritizes exact title and filters categories',()=>{
 const src=read('app.js');const code=src.slice(src.indexOf('function tpFindNormalize('));const f=vm.runInNewContext(code+'\n({rank:tpFindRank,next:tpFindNext})');
 const rows=[{t:'라멘 맛집',s:'',b:'',kind:'장소'},{t:'라멘',s:'',b:'',kind:'장소'},{t:'식사',s:'',b:'라멘',kind:'일정'},{t:'ＡＢＣ',s:'',b:'',kind:'도구'}];
 assert.deepEqual(Array.from(f.rank(rows,'라멘',''),x=>x.t),['라멘','라멘 맛집','식사']);assert.equal(f.rank(rows,'abc','도구')[0].t,'ＡＢＣ');assert.equal(f.rank(rows,'라멘','일정').length,1);assert.equal(f.rank(rows,'라멘 없음','').length,0);
 assert.equal(f.next(0,'ArrowUp',3),-1);assert.equal(f.next(2,'ArrowDown',3),2);assert.equal(f.next(1,'Home',3),0);assert.equal(f.next(1,'End',3),2);
});


test('loading placeholder is bounded and does not expose fake travel data',()=>{
 const src=read('app.js');const start=src.indexOf('function tpLoadingMarkup('),end=src.indexOf('\n// 11.2:',start);const f=vm.runInNewContext(src.slice(start,end)+'\ntpLoadingMarkup');
 assert.equal((f(99,'photo').match(/<span>/g)||[]).length,6);assert.equal((f(-1,'rows').match(/<span>/g)||[]).length,1);assert.ok(f(3,'photo').includes('aria-hidden="true"'));assert.ok(!f(3,'rows').includes('tp-skeleton-photo'));
});


test('reflow movement uses old minus new position and ignores unchanged coordinates',()=>{
 const src=read('app.js');const start=src.indexOf('function tpReflowDelta('),end=src.indexOf('window.TPReflow=',start);const f=vm.runInNewContext(src.slice(start,end)+'\ntpReflowDelta');
 assert.deepEqual(Array.from(f({left:30,top:40},{left:10,top:80})),[20,-40]);assert.equal(f({left:0,top:0},{left:0,top:.4}),null);assert.equal(f(null,{left:0,top:0}),null);assert.equal(f({left:NaN,top:0},{left:0,top:0}),null);
});

// ---------------------------------------------------------------- 새 여행 만들기(AI) 초안 검수 · planner/aitrip.js
function aiLib(){
  const source=read('aitrip.js');
  const code=source.slice(0,source.indexOf('(function(){\n  if(typeof document'));
  return vm.runInNewContext(code+'\n({tpAiParse,tpAiValidate,tpAiPrompt,tpAiCheckRequest,tpAiRange,tpAiRealDate})',{TextEncoder});
}
const AIC=JSON.parse(read('ai/contract.json'));
const AIF=()=>JSON.parse(read('tests/fixtures/ai-draft-v2.json'));
test('AI draft fixture passes local validation and is registrable', () => {
  const ai=aiLib(); const r=ai.tpAiValidate(AIF(),AIC,{existing:['2027-03-fukuoka']});
  assert.equal(r.kind,'v2'); assert.equal(r.errors.map(e=>e.path+' '+e.msg).join('\n'),''); assert.equal(r.mode,'new_trip');
  assert.equal(r.stats.days,2); assert.equal(r.stats.planb,4); assert.equal(r.stats.near,2);
});
test('AI draft validator rejects impossible dates, bad times, duplicates and missing plan_b (A08)', () => {
  const ai=aiLib(); const errs=(mut)=>{ const o=AIF(); mut(o); return ai.tpAiValidate(o,AIC,{existing:[]}).errors.map(e=>e.path+' '+e.msg).join('\n'); };
  assert.match(errs(o=>{o.trip.days[0].blocks[1].time='99:99–10:00';}),/blocks\[1\]\.time/);
  assert.match(errs(o=>{o.trip.end='2027-02-30';}),/start\/end/);
  assert.match(errs(o=>{o.trip.days[1].date='2027-05-14';}),/두 번|하루씩/);
  assert.match(errs(o=>{o.trip.days[1].blocks[0].id='fx-d1-drive';}),/겹쳐요/);
  assert.match(errs(o=>{o.trip.days[0].plan_b=o.trip.days[0].plan_b.slice(0,1);}),/plan_b/);
  assert.match(errs(o=>{o.trip.days[0].blocks[0].area='없는권역';}),/areas에 없어요/);
  assert.match(errs(o=>{o.trip.days[0].blocks[0].type='관광';}),/type/);
  assert.match(errs(o=>{o.trip.days[0].simple.reverse();}),/simple/);
  assert.match(errs(o=>{o.trip.days[0].blocks[1].time='17:00–16:00';}),/빨라요/);
  assert.match(errs(o=>{o.trip.landmark={name:'x',art:'landmark.webp'};}),/landmark\.art/);
  assert.match(errs(o=>{o.slug='Gangneung';}),/slug/);
  const dup=AIF(); assert.match(ai.tpAiValidate(dup,AIC,{existing:['2027-05-gangneung']}).errors.map(e=>e.msg).join(),/이미 있는/);
  assert.ok(ai.tpAiRange('22:00–01:00').over); assert.equal(ai.tpAiRealDate('2027-02-29'),null);
});
test('AI draft parser and validator refuse unsafe input (A10) and keep v1 as draft only (A06)', () => {
  const ai=aiLib();
  assert.match(ai.tpAiParse('{"a":1}{"b":2}',AIC.limits).error,/여러 개|문법/);
  assert.match(ai.tpAiParse('```json\n{"a":1}\n```\n```json\n{"b":2}\n```',AIC.limits).error,/2개/);
  assert.match(ai.tpAiParse('{"__proto__":{"x":1}}',AIC.limits).error,/위험한 키/);
  assert.match(ai.tpAiParse('x'.repeat(AIC.limits.bytes+1),AIC.limits).error,/너무 커요/);
  assert.equal(ai.tpAiParse('설명\n```json\n{"a":1}\n```',AIC.limits).value.a,1);
  const bad=AIF(); bad.trip.intro='<script>alert(1)</script> 연락 010-1234-5678'; bad.trip.links[0].url='javascript:alert(1)';
  const msgs=ai.tpAiValidate(bad,AIC,{}).errors.map(e=>e.msg).join('\n');
  assert.match(msgs,/HTML/); assert.match(msgs,/휴대폰/); assert.match(msgs,/http/);
  const v1=ai.tpAiValidate({title:'오사카',city:'오사카',start:'2027-10-02',end:'2027-10-03',days:[{date:'2027-10-02',blocks:[]}]},AIC,{});
  assert.equal(v1.kind,'v1'); assert.ok(v1.warnings.some(w=>/v1/.test(w.msg)));
  const pend=AIF(); pend.mode='date_pending'; assert.equal(ai.tpAiValidate(pend,AIC,{}).mode,'date_pending');
});
test('AI prompt carries conditions and branch rules (A01, A02, A03)', () => {
  const ai=aiLib();
  const dom={scope:'auto',place:'전주',origin:'',start:'2027-01-16',end:'2027-01-16',depart_time:'13:00',transport:'자가용',date_pending:false,people:'2'};
  const p=ai.tpAiPrompt('claude',dom,AIC);
  assert.match(p,/전주/); assert.match(p,/13:00/); assert.match(p,/수원\(가정/); assert.match(p,/대중교통 대안/); assert.match(p,/당일 기준/); assert.match(p,/travel-planner-draft\/2/);
  const abroad=ai.tpAiPrompt('gpt_plugin',{scope:'abroad',place:'오사카',start:'2027-04-09',end:'2027-04-12',date_pending:false},AIC);
  assert.match(abroad,/플러그인/); assert.match(abroad,/현지 시각/); assert.match(abroad,/2박 이상/); assert.doesNotMatch(abroad,/수원\(가정/);
  assert.ok(ai.tpAiCheckRequest({place:'',date_pending:false}).errors.length>=2);
  assert.ok(ai.tpAiCheckRequest({place:'강릉',start:'2027-05-15',end:'2027-05-14'}).errors.some(e=>/빨라요/.test(e)));
  assert.equal(ai.tpAiCheckRequest({place:'강릉',date_pending:true}).errors.length,0);
  assert.ok(ai.tpAiCheckRequest({place:'강릉',date_pending:true,other:'연락처 010-2222-3333'}).errors.some(e=>/휴대폰/.test(e)));
});

test('AI 질문 글은 모든 여행에서 링크 한도 안에 들고, 답에서 바꿀 것만 꺼낸다', () => {
  const pure = f => read(f).split('\n(function(){')[0];
  const ctx = {TextEncoder};
  const {tpAskPrompt: prompt, tpAskRead: take, tpAskDays: pick, TP_ASK_MAX: max} = vm.runInNewContext(pure('aitrip.js') + '\n' + pure('ask.js') + '\n({tpAskPrompt,tpAskRead,tpAskDays,TP_ASK_MAX})', ctx);
  const trips = path.join(__dirname, '../../trips');
  for (const slug of fs.readdirSync(trips)) {
    const t = JSON.parse(fs.readFileSync(path.join(trips, slug, 'trip.json'), 'utf8'));
    const days = t.days.map((d, i) => ({...d, blocks: d.blocks.map((b, j) => ({...b, id: `blk-${i + 1}-${j + 1}`}))}));
    const o = {slug, title: t.title, start: t.start, end: t.end, now: '', today: '', days, themes: t.days.map(d => d.theme), extra: 'X'.repeat(9999)};
    for (const q of ['비 오면?', '1일차 점심 바꿔 줘', '가'.repeat(500)]) {
      const text = prompt(q, {...o, max});
      assert.ok(text.length <= max, `${slug} ${text.length}`);
      assert.ok(text.startsWith(q) && text.includes(`"trip":"${slug}"`));
    }
    assert.ok(prompt('비 오면?', o).includes(o.extra));
  }
  const days = [{date: '2027-02-27'}, {date: '2027-02-28'}, {date: '2027-03-01'}];
  assert.deepEqual([...pick('3/1이랑 1일차', days, '')], [1, 3]);
  assert.deepEqual([...pick('비 오면?', days, '2027-02-28')], [2]);
  assert.equal(take('글 {“trip”:“a”,“changes”:[{“do”:“del”}]}', 'a').changes.length, 1);
  assert.match(take('{"trip":"b","changes":[{}]}', 'a').error, /다른 여행/);
  assert.match(take('그냥 답이에요', 'a').error, /바꿀 일정이 없어요/);
});
