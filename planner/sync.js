// 서버 저장: 이 기기의 여행 기록(localStorage tp-…)을 지훈 님 서버(server/travel-store)와 맞춘다.
// 연결 전에는 아무 일도 하지 않는다. 연결하면
//  - 처음 한 번: 이 기기에만 있던 기록을 서버로 올리고, 서버에도 있는 항목은 서버 값을 쓰되 이 기기 값은 tp-sync-before 에 따로 둔다.
//  - 그 뒤: 기록이 바뀔 때마다(1.5초 모아) 올리고, 열 때·다시 볼 때 내려받는다. 항목마다 나중에 고친 쪽이 남는다.
// 연결 주소·키·시각표(tp-sync-…), 사이트 비밀번호, 바우처, 지도 캐시는 올리지 않는다.
// 앱의 다른 스크립트보다 먼저 실려야 저장을 놓치지 않는다 (build.py 가 맨 앞에 붙인다).
(function(){
  var CFG='tp-sync-cfg', META='tp-sync-meta', BEFORE='tp-sync-before', LOADED=Date.now();
  var SKIP=/^tp-(?:sync-|site-key$|vault|near-coord-|narea-|nmap-missing|dl-painted|welcome-|skeleton|toast|confirm)/;
  var store; try{ store=window.localStorage; }catch(e){ return; }
  if(!store||!window.Storage||!window.fetch) return;
  var P=Storage.prototype, rawSet=P.setItem, rawRemove=P.removeItem, rawClear=P.clear;
  function get(k){ try{ return store.getItem(k); }catch(e){ return null; } }
  function put(k,v){ try{ rawSet.call(store,k,v); return true; }catch(e){ return false; } }
  function drop(k){ try{ rawRemove.call(store,k); }catch(e){} }
  function json(k,d){ try{ var v=get(k); return v?JSON.parse(v):d; }catch(e){ return d; } }
  function syncable(k){ return typeof k==='string'&&/^tp-[A-Za-z0-9_.:/%@+=-]{1,200}$/.test(k)&&!SKIP.test(k); }
  function cfg(){ var c=json(CFG,null); return c&&c.url?c:null; }
  var meta=json(META,{}); meta.t=meta.t||{}; meta.d=meta.d||{};
  function saveMeta(){ put(META,JSON.stringify(meta)); }
  var busy=null, timer=null, last={state:'off',at:0,msg:''}, writesSinceLoad=0;

  // 다른 스크립트가 고치는 순간을 잡는다 (localStorage 에 직접 속성을 달면 그 이름의 항목이 생겨서 prototype 에 건다)
  function touched(k){ if(this!==store||!syncable(k)) return; meta.t[k]=Date.now(); meta.d[k]=1; saveMeta(); writesSinceLoad++; later(); }
  P.setItem=function(k,v){ var r=rawSet.call(this,k,v); touched.call(this,String(k)); return r; };
  P.removeItem=function(k){ var had=this===store&&get(String(k))!==null, r=rawRemove.call(this,k); if(had) touched.call(this,String(k)); return r; };
  P.clear=function(){ if(this===store) Object.keys(store).forEach(function(k){ if(syncable(k)){ meta.t[k]=Date.now(); meta.d[k]=1; } }); var r=rawClear.call(this); if(this===store){ saveMeta(); later(); } return r; };

  function later(ms){ if(!cfg()) return; clearTimeout(timer); timer=setTimeout(run,ms||1500); }
  function base(c){ return String(c.url).replace(/\/+$/,''); }
  function call(c,path,body,keep){
    var o={method:body?'POST':'GET',headers:{},cache:'no-store',mode:'cors',credentials:'omit'};
    if(c.key) o.headers['Authorization']='Bearer '+c.key;
    if(body){ o.headers['Content-Type']='application/json'; o.body=JSON.stringify(body); if(keep&&o.body.length<60000) o.keepalive=true; }
    var ac=window.AbortController?new AbortController():null, stop=null; if(ac){ o.signal=ac.signal; stop=setTimeout(function(){ ac.abort(); },12000); }
    var end=function(){ clearTimeout(stop); };
    return fetch(base(c)+path,o).then(function(r){ end();
      if(r.status===401) throw new Error('key'); if(r.status===403) throw new Error('denied');
      if(!r.ok) throw new Error('http '+r.status); return r.json(); },function(e){ end(); throw e; });
  }
  function why(e){ var m=e&&e.message||''; return m==='key'?'저장 키가 맞지 않아요. 서버가 Tailscale 계정만으로 연결되게 되어 있으면 키 칸은 비워 두세요.':m==='denied'?'서버가 이 기기를 막았어요. 이 기기의 Tailscale 계정이 서버와 같은지 확인해 주세요.':m.indexOf('http')===0?'서버가 응답하지 못했어요('+m.slice(5)+').':'서버에 닿지 않아요. Tailscale이 켜져 있는지 확인해 주세요.'; }
  function status(s,msg){ last={state:s,at:Date.now(),msg:msg||''}; document.dispatchEvent(new CustomEvent('tp-sync',{detail:last})); }
  function dirty(){ return Object.keys(meta.d).filter(syncable); }

  // 서버 값을 이 기기에 들인다. 바뀐 항목 수를 돌려준다
  function absorb(items){
    var n=0;
    Object.keys(items||{}).forEach(function(k){
      var it=items[k]; if(!syncable(k)||!it||typeof it.t!=='number') return;
      var mine=meta.t[k]||0;
      if(it.t>mine||(it.t===mine&&!meta.d[k]&&get(k)!==it.v)){
        var cur=get(k);
        if(it.v===null){ if(cur!==null){ drop(k); n++; } } else if(cur!==it.v){ if(!put(k,it.v)) return; n++; }
        meta.t[k]=it.t; delete meta.d[k];
      }
    });
    saveMeta(); return n;
  }
  // 처음 연결: 서버와 겹치는 항목은 이 기기 값을 따로 남기고, 이 기기에만 있는 항목은 올릴 목록에 넣는다
  function firstJoin(items){
    var kept={}, now=Date.now();
    Object.keys(store).forEach(function(k){
      if(!syncable(k)||meta.t[k]) return;
      var v=get(k), s=items[k];
      if(!s){ meta.t[k]=now; meta.d[k]=1; }
      else if(s.v!==v) kept[k]=v;
    });
    if(Object.keys(kept).length) put(BEFORE,JSON.stringify({at:new Date().toISOString(),items:kept}));
    saveMeta(); return Object.keys(kept).length;
  }
  // 서버 한도(항목 512KB, 한 번에 2MB)를 넘는 항목은 이 기기에만 둔다
  function payload(keys){ var items={}, size=0; keys.forEach(function(k){ var v=get(k);
    if(v!==null&&v.length>500000){ delete meta.d[k]; return; } if(size+(v||'').length>1800000) return; size+=(v||'').length+k.length; items[k]={v:v,t:meta.t[k]||Date.now()}; }); return {items:items}; }

  function run(opts){
    opts=opts||{}; var c=cfg(); if(!c) return Promise.resolve(status('off'));
    if(busy) return busy.then(function(){ return run(opts); });
    status('busy');
    var changed=0, kept=0;
    return (busy=call(c,'/api/state').then(function(s){
      if(!c.joined){ kept=firstJoin(s.items||{}); c.joined=Date.now(); put(CFG,JSON.stringify(c)); }
      changed+=absorb(s.items);
      var body=payload(dirty()), keys=Object.keys(body.items); if(!keys.length){ saveMeta(); return null; }
      var sentAt={}; keys.forEach(function(k){ sentAt[k]=meta.t[k]; });
      return call(c,'/api/push',body,opts.keep).then(function(r){
        keys.forEach(function(k){ if(meta.t[k]===sentAt[k]) delete meta.d[k]; });
        changed+=absorb(r.items);
      });
    }).then(function(){
      status('ok',kept?'이 기기와 서버에 다른 값이 있던 '+kept+'개 항목은 서버 값을 쓰고, 이 기기 값은 따로 보관했어요.':'');
      if(changed&&!opts.quiet) fresh(changed);
      if(dirty().length) later(300);
    },function(e){ status('error',why(e)); }).then(function(){ busy=null; }));
  }
  // 다른 기기 기록이 들어오면, 막 연 화면은 바로 새로 그리고 쓰는 중이면 물어본다
  function fresh(n){
    var just=Date.now()-LOADED<6000&&!writesSinceLoad, k='tp-sync-reload';
    var recent=+(sessionStorage.getItem(k)||0)>Date.now()-30000;
    if(just&&!recent){ try{ sessionStorage.setItem(k,String(Date.now())); }catch(e){} location.reload(); return; }
    if(window.TPNotify) window.TPNotify('다른 기기 기록 '+n+'개가 들어왔어요',8000,{label:'새로 보기',run:function(){ location.reload(); }});
  }

  window.TPSync={
    status:function(){ return Object.assign({on:!!cfg(),url:(cfg()||{}).url||'',pending:dirty().length},last); },
    connect:function(url,key){
      url=String(url||'').trim().replace(/\/+$/,''); key=String(key||'').trim();
      if(!/^https:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?$/.test(url)) return Promise.reject(new Error('주소는 https://…ts.net:8443 처럼 써 주세요.'));
      key=key.replace(/\s+/g,'');
      if(key&&key.length<16) return Promise.reject(new Error('저장 키를 끝까지 붙여 넣어 주세요.'));
      var c={url:url}; if(key) c.key=key;
      return call(c,'/api/state').then(function(){ put(CFG,JSON.stringify(c)); return run(); },function(e){ throw new Error(why(e)); });
    },
    disconnect:function(){ drop(CFG); status('off'); },
    now:function(){ return run(); }
  };

  if(cfg()){
    run();
    document.addEventListener('visibilitychange',function(){
      if(document.visibilityState==='visible') run({}); else if(dirty().length) run({keep:true,quiet:true}); });
    window.addEventListener('online',function(){ run(); });
  }

  // 화면: '일행과 공유' 안 '서버에 저장' 칸
  function paint(){
    var box=document.querySelector('[data-srv]'); if(!box) return;
    var s=window.TPSync.status(), st=box.querySelector('.srv-state'), form=box.querySelector('.srv-form'), on=box.querySelector('.srv-on');
    form.hidden=s.on; on.hidden=!s.on;
    st.textContent=!s.on?'연결하면 이 기기의 예산·지출·체크·고친 일정이 서버에 저장되고, 다른 기기에서도 같은 값이 보여요.'
      :s.state==='busy'?'서버와 맞추는 중…'
      :s.state==='error'?s.msg+(s.pending?' 이 기기에 '+s.pending+'개가 남아 있다가 연결되면 올라가요.':'')
      :'서버에 저장 중이에요 · '+(s.at?new Date(s.at).toLocaleTimeString('ko-KR',{hour:'numeric',minute:'2-digit'})+' 맞춤':'')+(s.msg?' · '+s.msg:'');
    st.classList.toggle('warn',s.state==='error');
  }
  document.addEventListener('tp-sync',paint); paint();
  document.addEventListener('submit',function(e){
    var form=e.target.closest('.srv-form'); if(!form) return; e.preventDefault();
    var btn=form.querySelector('button'); btn.disabled=true;
    window.TPSync.connect(form.url.value,form.key.value).then(function(){ form.key.value=''; paint(); if(window.TPNotify) window.TPNotify('서버에 연결했어요',3000); },
      function(err){ var st=document.querySelector('[data-srv] .srv-state'); if(st){ st.textContent=err.message; st.classList.add('warn'); } })
      .then(function(){ btn.disabled=false; });
  });
  document.addEventListener('click',function(e){
    var b=e.target.closest('[data-srv-act]'); if(!b) return;
    if(b.dataset.srvAct==='now') window.TPSync.now();
    if(b.dataset.srvAct==='off'){ window.TPSync.disconnect(); paint(); if(window.TPNotify) window.TPNotify('연결을 끊었어요. 기록은 이 기기에 그대로 있어요.',3600); }
  });
})();
