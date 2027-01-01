// 서버 저장: 이 기기의 여행 기록(localStorage tp-…)을 지훈 님 서버(server/travel-store)와 맞춘다.
// 연결 전에는 아무 일도 하지 않는다. 연결하면
//  - 처음 한 번: 이 기기에만 있던 기록을 서버로 올리고, 서버에도 있는 항목은 서버 값을 쓰되 이 기기 값은 tp-sync-before 에 따로 둔다.
//  - 그 뒤: 기록이 바뀔 때마다(1.5초 모아) 올리고, 열 때·다시 볼 때 내려받는다. 항목마다 나중에 고친 쪽이 남는다.
// 연결 주소·키·시각표(tp-sync-…), 사이트 비밀번호, 바우처, 지도 캐시, 기기마다 다른 값(나는 누구·테마 등)은 올리지 않는다.
// 사이트 비밀번호로 연 기기는 비밀번호에서 만든 사이트 토큰을 함께 보낸다. 일행(Tailscale 없음)은 이 토큰으로 들어온다.
// 배포 때 서버 주소(meta tp-store)가 들어 있으면 처음 열 때 저절로 연결한다. '연결 끊기'를 누른 기기는 다시 붙지 않는다.
// 같은 항목을 두 기기가 동시에 고쳤으면 목록은 id 로, 묶음은 칸별로 합친다.
// 앱의 다른 스크립트보다 먼저 실려야 저장을 놓치지 않는다 (build.py 가 맨 앞에 붙인다).
(function(){
  var CFG='tp-sync-cfg', META='tp-sync-meta', BEFORE='tp-sync-before', LOADED=Date.now();
  var SKIP=/^tp-(?:sync-|site-key$|vault|near-coord-|narea-|nmap-missing|dl-painted|welcome-|skeleton|toast|confirm|me$|theme$|slow$|phfav$|ask-|hidden-trips$|shop-sort$|adjust-)/;
  var OFF='tp-sync-off', metaUrl=(document.querySelector('meta[name="tp-store"]')||{}).content||'';
  var store; try{ store=window.localStorage; }catch(e){ return; }
  if(!store||!window.Storage||!window.fetch) return;
  var P=Storage.prototype, rawSet=P.setItem, rawRemove=P.removeItem, rawClear=P.clear;
  function get(k){ try{ return store.getItem(k); }catch(e){ return null; } }
  function put(k,v){ try{ rawSet.call(store,k,v); return true; }catch(e){ return false; } }
  function drop(k){ try{ rawRemove.call(store,k); }catch(e){} }
  function json(k,d){ try{ var v=get(k); return v?JSON.parse(v):d; }catch(e){ return d; } }
  function syncable(k){ return typeof k==='string'&&/^tp-[A-Za-z0-9_.:/%@+=-]{1,200}$/.test(k)&&!SKIP.test(k); }
  function cfg(){ var c=json(CFG,null); if(c&&c.url) return c;
    if(metaUrl&&!get(OFF)&&/^https:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?$/.test(metaUrl)){ c={url:metaUrl,auto:1}; put(CFG,JSON.stringify(c)); return c; }
    return null; }
  // 사이트 비밀번호로 연 기기의 사이트 토큰 (비밀번호에서 나온 열쇠를 한 번 더 해시한 값)
  var tokenP=null;
  function siteToken(){
    if(tokenP) return tokenP;
    var raw=null; try{ raw=localStorage.getItem('tp-site-key')||sessionStorage.getItem('tp-site-key'); }catch(e){}
    if(!raw||!window.crypto||!crypto.subtle) return Promise.resolve('');
    return tokenP=crypto.subtle.digest('SHA-256',new TextEncoder().encode('travel-store/v1:'+raw)).then(function(b){
      return Array.prototype.map.call(new Uint8Array(b),function(x){ return ('0'+x.toString(16)).slice(-2); }).join(''); },function(){ return ''; });
  }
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
  function call(c,path,body,keep){ return siteToken().then(function(tok){ return send(c,path,body,keep,tok); }); }
  function send(c,path,body,keep,tok){
    var o={method:body?'POST':'GET',headers:{},cache:'no-store',mode:'cors',credentials:'omit'};
    if(c.key) o.headers['Authorization']='Bearer '+c.key;
    if(tok) o.headers['X-Site-Token']=tok;
    if(body){ o.headers['Content-Type']='application/json'; o.body=JSON.stringify(body); if(keep&&o.body.length<60000) o.keepalive=true; }
    var ac=window.AbortController?new AbortController():null, stop=null; if(ac){ o.signal=ac.signal; stop=setTimeout(function(){ ac.abort(); },12000); }
    var end=function(){ clearTimeout(stop); };
    return fetch(base(c)+path,o).then(function(r){ end();
      if(r.status===401) return r.json().catch(function(){ return {}; }).then(function(b){ throw new Error(b&&b.error==='site'?'site':'key'); });
      if(r.status===403) throw new Error('denied');
      if(!r.ok) throw new Error('http '+r.status); return r.json(); },function(e){ end(); throw e; });
  }
  function why(e){ var m=e&&e.message||''; return m==='site'?'사이트 비밀번호가 바뀌었을 수 있어요. 서버 주인 기기에서 여행 페이지를 한 번 열면 새 비밀번호로 맞춰져요.':m==='key'?'저장 키가 맞지 않아요. 서버가 Tailscale 계정만으로 연결되게 되어 있으면 키 칸은 비워 두세요.':m==='denied'?'서버가 이 기기를 막았어요. 이 기기의 Tailscale 계정이 서버와 같은지 확인해 주세요.':m.indexOf('http')===0?'서버가 응답하지 못했어요('+m.slice(5)+').':'서버에 닿지 않아요. Tailscale이 켜져 있는지 확인해 주세요.'; }
  function status(s,msg){ last={state:s,at:Date.now(),msg:msg||''}; document.dispatchEvent(new CustomEvent('tp-sync',{detail:last})); }
  function dirty(){ return Object.keys(meta.d).filter(syncable); }

  // 두 값 합치기: id 가 있는 목록은 id 로, 묶음은 칸별로. 같은 칸이 다르면 keepServer 가 아니면 이 기기 값. 합칠 수 없으면 null
  function plain(x){ return x&&typeof x==='object'&&!Array.isArray(x); }
  function blend(a,b,sv){
    if(Array.isArray(a)&&Array.isArray(b)){
      var ids=a.concat(b).every(function(x){ return plain(x)&&typeof x.id==='string'; });
      if(ids){ var seen={}, out=[]; b.forEach(function(x){ seen[x.id]=out.length; out.push(x); });
        a.forEach(function(x){ if(Object.prototype.hasOwnProperty.call(seen,x.id)){ if(!sv) out[seen[x.id]]=x; } else out.push(x); }); return out; }
      if(a.concat(b).every(function(x){ return x===null||typeof x!=='object'; })){ var u=b.slice(); a.forEach(function(x){ if(u.indexOf(x)<0) u.push(x); }); return u; }
      return sv?b:a;
    }
    if(plain(a)&&plain(b)){ var o={}; Object.keys(b).forEach(function(k){ o[k]=b[k]; });
      Object.keys(a).forEach(function(k){ o[k]=Object.prototype.hasOwnProperty.call(b,k)?blend(a[k],b[k],sv):a[k]; }); return o; }
    return sv?b:a;
  }
  function mergeText(local,server,sv){
    try{ var a=JSON.parse(local), b=JSON.parse(server); if(a===null||b===null||typeof a!=='object'||typeof b!=='object') return null; return JSON.stringify(blend(a,b,sv)); }catch(e){ return null; }
  }
  // 지운 지출(tp-exdel-여행)은 합친 뒤에도 되살리지 않는다
  function tomb(k,text,items){
    if(text===null||k.indexOf('tp-exp-')!==0) return text;
    var dk='tp-exdel-'+k.slice(7), gone={};
    [get(dk),items&&items[dk]&&items[dk].v].forEach(function(raw){ try{ (JSON.parse(raw||'[]')||[]).forEach(function(id){ gone[id]=1; }); }catch(e){} });
    if(!Object.keys(gone).length) return text;
    try{ var a=JSON.parse(text); if(!Array.isArray(a)) return text; return JSON.stringify(a.filter(function(x){ return !(x&&gone[x.id]); })); }catch(e){ return text; }
  }
  function keepBefore(k,v){ var bk=json(BEFORE,{at:'',items:{}}); bk.items=bk.items||{}; bk.at=new Date().toISOString(); bk.items[k]=v; put(BEFORE,JSON.stringify(bk)); }
  // 서버 값을 이 기기에 들인다. 바뀐 항목 수를 돌려준다
  function absorb(items){ var all=items;
    var n=0;
    Object.keys(items||{}).forEach(function(k){
      var it=items[k]; if(!syncable(k)||!it||typeof it.t!=='number') return;
      var mine=meta.t[k]||0;
      if(meta.d[k]&&it.t>mine){   // 이 기기에서도 아직 못 올린 수정이 있다: 합쳐서 다시 올린다
        var cur0=get(k), both=cur0!==null&&it.v!==null?tomb(k,mergeText(cur0,it.v),all):null;
        if(both===null){ if(cur0!==null&&cur0!==it.v) keepBefore(k,cur0); both=it.v; }
        if(both!==cur0){ if(both===null) drop(k); else put(k,both); n++; }
        meta.t[k]=Math.max(Date.now(),it.t+1); meta.d[k]=1; return;
      }
      if(it.t>mine||(it.t===mine&&!meta.d[k]&&get(k)!==it.v)){
        var cur=get(k);
        if(it.v===null){ if(cur!==null){ drop(k); n++; } } else if(cur!==it.v){ if(!put(k,it.v)) return; n++; }
        meta.t[k]=it.t; delete meta.d[k];
      }
    });
    saveMeta(); return n;
  }
  // 처음 연결: 이 기기에만 있는 항목은 올리고, 서버와 다른 항목은 합쳐서 올린다. 같은 칸이 다르면 서버 값 (합치기 전 이 기기 값은 따로 보관)
  function firstJoin(items){
    var kept={}, now=Date.now();
    Object.keys(store).forEach(function(k){
      if(!syncable(k)) return;
      var v=get(k), s=items[k];
      if(!s){ if(!meta.t[k]){ meta.t[k]=now; meta.d[k]=1; } return; }
      if(s.v===v||meta.t[k]) return;
      var both=s.v===null?null:tomb(k,mergeText(v,s.v,true),items);
      kept[k]=v;
      if(both!==null){ put(k,both); meta.t[k]=Math.max(now,s.t+1); meta.d[k]=1; }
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
    // 한 번 맞춘 기기는 지난번 뒤로 바뀐 것만 받는다. 서버 번호가 줄었으면(서버를 새로 깐 경우) 전부 다시 받는다
    var since=c.joined&&meta.seq?meta.seq:0;
    var fetchState=function(n){ return call(c,'/api/state'+(n?'?since='+n:'')).then(function(s){
      return n&&typeof s.seq==='number'&&s.seq<n?fetchState(0):s; },function(e){
      // 아직 옛 서버면 since 를 모른다(404·400): 전부 받기로 돌아간다
      if(n&&/^http (404|400)$/.test(e&&e.message||'')) return fetchState(0); throw e; }); };
    return (busy=fetchState(since).then(function(s){
      if(!c.joined){ kept=firstJoin(s.items||{}); c.joined=Date.now(); put(CFG,JSON.stringify(c)); }
      changed+=absorb(s.items);
      if(typeof s.seq==='number'){ meta.seq=s.seq; saveMeta(); }
      var body=payload(dirty()), keys=Object.keys(body.items); if(!keys.length){ saveMeta(); return null; }
      var sentAt={}; keys.forEach(function(k){ sentAt[k]=meta.t[k]; });
      return call(c,'/api/push',body,opts.keep).then(function(r){
        keys.forEach(function(k){ if(meta.t[k]===sentAt[k]) delete meta.d[k]; });
        changed+=absorb(r.items);
      });
    }).then(function(){
      status('ok',kept?'이 기기와 서버에 다른 값이 있던 '+kept+'개 항목은 서로 합쳤고, 합치기 전 이 기기 값은 따로 보관했어요.':'');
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
      return call(c,'/api/state').then(function(){ drop(OFF); put(CFG,JSON.stringify(c)); return run(); },function(e){ throw new Error(why(e)); });
    },
    disconnect:function(){ drop(CFG); put(OFF,'1'); status('off'); },
    now:function(){ return run(); }
  };

  if(cfg()){
    run();
    document.addEventListener('visibilitychange',function(){
      if(document.visibilityState==='visible') run({}); else if(dirty().length) run({keep:true,quiet:true}); });
    window.addEventListener('online',function(){ run(); });
    // 화면을 열어 둔 동안에도 일행이 고친 것을 45초마다 받아 온다 (바뀐 것만 받아서 가볍다)
    setInterval(function(){ if(document.visibilityState==='visible'&&cfg()&&!busy) run({}); },45000);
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
