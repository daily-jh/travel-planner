// ================================================================ AI에게 묻기 (planner/ask.py): 일정을 담아 휴대폰의 ChatGPT·Claude를 열고, 받은 답을 일정에 반영한다
// 서버·API 키 없음. ChatGPT는 링크의 ?q= 로 입력칸이 채워진다. Claude 아이폰 앱은 채워지지 않을 때가 있어, 어느 쪽이든 전체 글을 복사해 둔다.
var TP_ASK_MAX=2000; // 링크에 담는 글자 수. 앱마다 한도가 공개돼 있지 않아 짧게 잡는다
var TP_ASK_FORM='일정을 바꾸는 답이거나 내가 "반영해 줘"라고 하면, 답 맨 끝에 아래 모양의 json 코드 블록을 하나만 붙여 줘. 바뀌는 것만 넣고, 예약된 일정은 되도록 그대로 둬.\n'
  +'{"trip":"SLUG","changes":[{"do":"edit","id":"1-2","was":"지금 장소 이름","time":"14:00–15:00"},{"do":"del","id":"1-3","was":"지금 장소 이름"},{"do":"add","day":1,"time":"15:30–16:30","type":"카페","place":"장소","what":"할 일"}]}\n'
  +'do는 edit·del·add, id는 일정 앞 번호, type은 활동·아침·점심·저녁·카페·쇼핑·숙소·이동·밤 중 하나, edit에는 바꿀 칸(time·type·place·what·move·note)만 써.';
function tpAskDays(q,days,today){ // 질문이 말하는 날들(1부터). 없으면 여행 중인 오늘
  var hit={}, m, re=/(\d{1,2})\s*일\s*차/g; while((m=re.exec(q))) hit[+m[1]]=1;
  re=/(\d{1,2})\s*(?:\/|월\s*)(\d{1,2})/g; while((m=re.exec(q))) days.forEach(function(d,i){ var p=d.date.split('-'); if(+p[1]===+m[1]&&+p[2]===+m[2]) hit[i+1]=1; });
  if(/첫\s*날/.test(q)) hit[1]=1; if(/마지막\s*날/.test(q)) hit[days.length]=1;
  var out=Object.keys(hit).map(Number).filter(function(d){ return d>=1&&d<=days.length; });
  if(!out.length) days.forEach(function(d,i){ if(d.date===today) out.push(i+1); });
  return out;
}
function tpAskPlan(days,themes,level){ // level(i): 2 할 일까지, 1 시간과 장소, 0 제목만
  return days.map(function(d,i){ var lv=level(i+1), p=d.date.split('-'), out=(i+1)+'일차 '+(+p[1])+'/'+(+p[2])+' '+(themes[i]||'');
    if(lv) d.blocks.forEach(function(b){ out+='\n'+b.id.replace(/^blk-/,'')+' '+[b.time,b.place,lv>1&&b.what,lv>2&&b.move,lv>2&&b.note].filter(Boolean).join(' · '); });
    return out; }).join('\n');
}
function tpAskPrompt(q,o){ // o: {slug,title,start,end,now,today,days,themes,extra,max}. max가 없으면 전체 자료를 담는다
  var pick=tpAskDays(q,o.days,o.today), on=function(d){ return pick.indexOf(d)>=0; };
  var make=function(level,extra){ return q+'\n\n아래 여행 일정을 보고 한국어로 짧게 답해 줘. 영업시간·휴무·가격은 검색해서 확인하고, 모르면 모른다고 해 줘.\n\n['+o.title+'] '+o.start+'~'+o.end+' · 지금 '+o.now+'\n'
    +tpAskPlan(o.days,o.themes,level)+(extra?'\n\n'+extra:'')+'\n\n'+TP_ASK_FORM.replace('SLUG',o.slug); };
  if(!o.max) return make(function(){ return 3; },o.extra);
  var levels=[function(){ return 2; },function(d){ return on(d)?2:1; },function(){ return 1; },function(d){ return on(d)?2:0; },function(d){ return on(d)?1:0; }], text='';
  for(var i=0;i<levels.length;i++){ text=make(levels[i]); if(text.length<=o.max) return text; }
  return make(function(){ return 0; });
}
function tpAskRead(text,slug){ // 받은 답에서 바꿀 것만 꺼낸다
  var raw=String(text||''); if(!raw.trim()) return {error:''};
  if(raw.indexOf(TP_ASK_FORM.slice(-60))>=0) return {error:'아직 AI의 답이 아니라 질문이 복사되어 있어요. AI 앱에서 답을 복사해 주세요.'};
  if(!/["“”]changes["“”]/.test(raw)) return {error:'이 답에는 바꿀 일정이 없어요. AI 앱에서 "반영해 줘"라고 한 번 더 말하고, 그 답을 복사해 오세요.'};
  var p=tpAiParse(raw); if(p.error) p=tpAiParse(raw.replace(/[“”]/g,'"')); // 아이폰이 따옴표를 둥글게 바꾼 경우
  if(p.error) return {error:'답을 읽지 못했어요. 답 전체를 다시 복사해 주세요. ('+p.error+')'};
  if(p.value.trip&&p.value.trip!==slug) return {error:'다른 여행의 답이에요. 그 여행 화면에서 넣어 주세요.'};
  if(!Array.isArray(p.value.changes)||!p.value.changes.length) return {error:'이 답에는 바꿀 일정이 없어요.'};
  return {changes:p.value.changes};
}
(function(){
  var dlg=document.getElementById('tool-ask'), cfgEl=document.getElementById('ask-cfg'), tripEl=document.getElementById('trip-cfg'); if(!dlg||!cfgEl||!tripEl||!window.TPPlanAI) return;
  var A=JSON.parse(cfgEl.textContent), C=JSON.parse(tripEl.textContent), KEY='tp-ask-'+C.trip, AI='tp-ask-ai', NAME={gpt:'ChatGPT',claude:'Claude'};
  var $=function(s){ return dlg.querySelector(s); }, ask=$('[name=q]'), ans=$('.ask-a'), res=$('.ask-res'), open=$('.ask-open'), next=$('.ask-next'), home=document.querySelector('.askbar'), found=[];
  var esc=function(s){ return String(s==null?'':s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];}); };
  var pad=function(n){ return String(n).padStart(2,'0'); };
  var get=function(k){ try{ return localStorage.getItem(k)||''; }catch(e){ return ''; } }, put=function(k,v){ try{ if(v) localStorage.setItem(k,v); else localStorage.removeItem(k); }catch(e){} };
  var ai=get(AI)==='claude'?'claude':'gpt', waiting=get(KEY); // waiting: 물어보고 답을 기다리는 질문. 앱에 다녀오는 사이 페이지가 새로 열려도 이어진다
  function data(max){ var n=window.TPNow(), today=n.getFullYear()+'-'+pad(n.getMonth()+1)+'-'+pad(n.getDate());
    return {slug:C.trip,title:A.title,start:C.start,end:C.end,today:today,now:today+' '+pad(n.getHours())+':'+pad(n.getMinutes()),days:window.TPPlanDays(),themes:A.themes,extra:A.extra,max:max}; }
  // 링크 주소는 누르기 전에 만들어 둔다. 누른 링크를 그대로 따라가야 아이폰이 앱으로 연다
  function link(){ var q=ask.value.trim(); if(q) open.href=(ai==='gpt'?'https://chatgpt.com/?q=':'https://claude.ai/new?q=')+encodeURIComponent(tpAskPrompt(q,data(TP_ASK_MAX))); else open.removeAttribute('href'); open.setAttribute('aria-disabled',String(!q)); }
  function chosen(){ return [].slice.call(res.querySelectorAll('input:checked')).map(function(x){ return found[+x.value]; }); }
  function paint(){
    var n=chosen().length, today=data().today, ph=C.held||today<C.start?'prep':today>C.end?'share':'local';
    $('.ask-w').hidden=!!waiting; $('.ask-back').hidden=!waiting; $('.ask-again').hidden=!waiting; open.hidden=!!waiting; next.hidden=!waiting;
    $('.ask-asked').textContent=waiting;
    next.textContent=found.length?(n?'일정 '+n+'건 반영하기':'반영할 것을 골라 주세요'):'복사한 답 넣기'; next.disabled=!!found.length&&!n;
    open.textContent=NAME[ai]+'로 묻기';
    $('.ask-tip').textContent=waiting?'':'질문과 여행 일정이 함께 넘어가요. 입력칸이 비어 있으면 붙여넣기만 하세요. 미리 복사해 두어요.';
    dlg.querySelectorAll('[data-ai]').forEach(function(b){ b.setAttribute('aria-pressed',String(b.dataset.ai===ai)); });
    $('.ask-try').innerHTML=(A['try'][ph]||[]).map(function(x){ return '<button type="button" class="btn" data-try>'+esc(x)+'</button>'; }).join('');
    home.classList.toggle('back',!!waiting); home.querySelector('.ask-in').hidden=!!waiting; home.querySelector('.ask-ret').hidden=!waiting; link();
  }
  function setWait(q){ waiting=q; put(KEY,q); ans.value=''; ans.hidden=true; check(); }
  function copy(text){ // 링크가 열리기 전에 끝나야 하므로 바로 복사되는 방법을 먼저 쓴다
    var ta=document.createElement('textarea'), ok=false; ta.value=text; ta.readOnly=true; ta.style.cssText='position:fixed;top:0;left:0;opacity:0'; dlg.appendChild(ta); ta.select(); ta.setSelectionRange(0,text.length);
    try{ ok=document.execCommand('copy'); }catch(e){} ta.remove(); if(!ok&&navigator.clipboard) navigator.clipboard.writeText(text).catch(function(){}); }
  function check(){
    var r=tpAskRead(ans.value,C.trip), KIND={add:'추가',edit:'바꿈',del:'삭제'}; found=r.changes?window.TPPlanAI.read(r.changes):[];
    res.innerHTML=!found.length?(r.error?'<p class="ask-err">'+esc(r.error)+'</p>':''):'<ul class="ask-ch">'+found.map(function(x,i){ return '<li><label><input type="checkbox" value="'+i+'"'+(x.on?' checked':'')+(x.ok?'':' disabled')+'><span><b>'+esc(x.title)+'</b><small>'+(x.day?x.day+'일차 · ':'')+(KIND[x.kind]||'')+(x.what?' · '+esc(x.what):'')+'</small>'
      +(x.why||x.note?'<small class="ask-err">'+esc(x.why||x.note)+'</small>':'')+'</span></label></li>'; }).join('')+'</ul>';
    paint();
  }
  function hand(){ ans.hidden=false; ans.focus(); }

  ask.addEventListener('input',link); ans.addEventListener('input',check); res.addEventListener('change',paint);
  open.addEventListener('click',function(ev){ var q=ask.value.trim(); if(!q){ ev.preventDefault(); ask.focus(); return; }
    link(); copy(tpAskPrompt(q,data(0))); setTimeout(function(){ setWait(q); },400); }); // 링크를 따라간 뒤에 버튼을 바꾼다
  next.addEventListener('click',function(){
    if(found.length){ var list=chosen(); if(!list.length) return; dlg.close(); if(window.TPPlanAI.apply(list)){ ask.value=''; setWait(''); if(window.TPGo) window.TPGo('day'+list[0].day); } return; }
    if(!navigator.clipboard||!navigator.clipboard.readText) return hand();
    navigator.clipboard.readText().then(function(v){ if(!v.trim()) return hand(); ans.value=v; check(); if(!found.length) ans.hidden=false; },hand); });
  dlg.addEventListener('click',function(ev){
    var t=ev.target.closest('[data-try]'); if(t){ ask.value=t.textContent; link(); return; }
    var b=ev.target.closest('[data-ai]'); if(b){ ai=b.dataset.ai; put(AI,ai); paint(); return; }
    if(ev.target.closest('.ask-again')){ ask.value=waiting; setWait(''); ask.focus(); } });
  new MutationObserver(function(){ if(dlg.open) paint(); }).observe(dlg,{attributes:true,attributeFilter:['open']});
  home.addEventListener('submit',function(ev){ ev.preventDefault(); ask.value=home.elements.q.value.trim(); home.reset(); document.querySelector('.tools [data-open="tool-ask"]').click(); });
  // 첫 화면 검색창에서 넘어온 질문. 팝업은 ?open=tool-ask 가 연다
  try{ var from=sessionStorage.getItem('tp-ask-q'); if(from){ sessionStorage.removeItem('tp-ask-q'); setWait(''); ask.value=from; } }catch(e){}
  paint();
})();
