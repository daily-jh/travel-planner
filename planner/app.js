// 11.5: keyed FLIP movement, no exit clones, no delayed filtering.
function tpReflowDelta(before,after){
  if(!before||!after)return null;
  var dx=before.left-after.left,dy=before.top-after.top;
  return Math.abs(dx)+Math.abs(dy)<1||!Number.isFinite(dx)||!Number.isFinite(dy)?null:[dx,dy];
}
window.TPReflow=(function(){
  var initialized=new WeakSet(),animations=new WeakMap(),motion=matchMedia('(prefers-reduced-motion: reduce)');
  function items(root,selector,key){return Array.from(root.querySelectorAll(selector)).filter(function(el){return el.getClientRects().length&&el.getBoundingClientRect().width>0&&key(el)!=null;});}
  function stop(el){var a=animations.get(el);if(a){a.cancel();animations.delete(el);}}
  function begin(root,selector,key){
    if(!root)return function(){};
    var first=!initialized.has(root);initialized.add(root);
    var previous=new Map(),enabled=!motion.matches&&typeof Element.prototype.animate==='function';
    var els=items(root,selector,key);
    els.forEach(function(el){stop(el);if(enabled)previous.set(key(el),el.getBoundingClientRect());});
    return function(){
      if(!enabled||first||motion.matches||document.hidden)return;
      items(root,selector,key).forEach(function(el){
        var old=previous.get(key(el)),rect=el.getBoundingClientRect(),delta=tpReflowDelta(old,rect);
        if(rect.bottom<0||rect.top>window.innerHeight||rect.right<0||rect.left>window.innerWidth)return;
        if(old&&!delta)return;
        var frames=old?[{translate:delta[0]+'px '+delta[1]+'px'},{translate:'0px 0px'}]:[{opacity:.6,translate:'0px 5px'},{opacity:1,translate:'0px 0px'}];
        try{var a=el.animate(frames,{duration:180,easing:'cubic-bezier(.2,.8,.2,1)'});animations.set(el,a);a.onfinish=function(){if(animations.get(el)===a)animations.delete(el);};}catch(e){}
      });
    };
  }
  if(motion.addEventListener)motion.addEventListener('change',function(){if(motion.matches)document.querySelectorAll('[data-reflow-key],.trips > a.trip,.tgrp .tools > .tool').forEach(stop);});
  return begin;
})();
// 11.3: shared confirmation. Explicit affirmative button only, cancellation is the default.
window.TPConfirm=(function(){
  var pending=false;
  return function(options){
    if(pending)return Promise.resolve(false);
    if(!window.HTMLDialogElement||!HTMLDialogElement.prototype.showModal)return Promise.resolve(window.confirm(options.title+'\n'+options.message));
    pending=true;
    return new Promise(function(resolve){
      var d=document.createElement('dialog');d.className='tp-confirm';d.setAttribute('aria-labelledby','tp-confirm-title');d.setAttribute('aria-describedby','tp-confirm-message');
      d.innerHTML='<div class="tp-confirm-inner"><h2 id="tp-confirm-title"></h2><p id="tp-confirm-message"></p><div class="tp-confirm-actions"><button type="button" class="btn" data-confirm-cancel autofocus>취소</button><button type="button" class="btn" data-confirm-accept></button></div></div>';
      d.querySelector('h2').textContent=options.title;d.querySelector('p').textContent=options.message;
      var yes=d.querySelector('[data-confirm-accept]'),no=d.querySelector('[data-confirm-cancel]'),previous=document.activeElement,accepted=false,finished=false;
      yes.textContent=options.accept||'확인';yes.classList.add(options.danger?'tp-danger':'primary');
      function finish(){if(finished)return;finished=true;pending=false;d.remove();if(previous&&previous.isConnected)previous.focus({preventScroll:true});resolve(accepted);}
      yes.addEventListener('click',function(){accepted=true;d.close();});no.addEventListener('click',function(){d.close();});
      d.addEventListener('cancel',function(ev){ev.preventDefault();d.close();});
      d.addEventListener('close',finish,{once:true});document.body.appendChild(d);
      try{d.showModal();no.focus({preventScroll:true});}catch(e){finish();}
    });
  };
})();
function tpLoadingMarkup(count,kind){var n=Math.max(1,Math.min(6,Number(count)||3));return '<div class="tp-skeleton '+(kind==='photo'?'tp-skeleton-photo':'')+'" aria-hidden="true">'+Array.from({length:n},function(){return '<span></span>';}).join('')+'</div>';}
// 11.2: one notification timer and one visible status, including modal contexts.
window.TPNotify=(function(){
  // Lucian #435 토스트: 글로 알리고, 되돌릴 수 있는 일은 '실행 취소' 버튼을 함께 둔다(action={label,run}).
  var timer, node=document.querySelector('.toast'), active=null;
  function hide(){if(!active)return;active.hidden=true;active.textContent='';active.classList.remove('has-act');if(active!==node)active.remove();active=null;}
  return function(message,ms,action){
    clearTimeout(timer);hide();
    var focused=document.activeElement, dialog=focused&&focused.closest('dialog[open]');
    if(!dialog){var dialogs=document.querySelectorAll('dialog[open]');dialog=dialogs[dialogs.length-1];}
    if(dialog){active=document.createElement('div');active.className='toast toast-in-dialog';active.setAttribute('role','status');active.setAttribute('aria-live','polite');dialog.appendChild(active);}
    else active=node;
    if(!active)return;
    active.hidden=false;active.textContent=String(message);
    if(action&&typeof action.run==='function'){
      var b=document.createElement('button'), box=active; b.type='button'; b.className='toast-act'; b.textContent=action.label||'실행 취소';
      b.addEventListener('click',function(){ clearTimeout(timer); hide(); action.run(); });
      box.classList.add('has-act'); box.appendChild(document.createTextNode(' ')); box.appendChild(b);
    }
    timer=setTimeout(hide,ms||(action?6000:3200));
  };
})();
// Lucian #447 화면 테마: 자동(기기 설정) → 밝게 → 어둡게. 이 기기에만 기억하고, 열린 화면에서 바로 바뀐다.
(function(){
  var KEY='tp-theme', order=['auto','light','dark'], label={auto:'화면 테마: 기기 설정 따름',light:'화면 테마: 밝게',dark:'화면 테마: 어둡게'};
  var icon={auto:'<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="12" r="7.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 4.5a7.5 7.5 0 0 1 0 15z" fill="currentColor"/></svg>',
    light:'<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="12" r="4.2" fill="currentColor"/><g stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/></g></svg>',
    dark:'<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M19.5 14.6A8 8 0 0 1 9.4 4.5a8 8 0 1 0 10.1 10.1z" fill="currentColor"/></svg>'};
  function get(){ try{ var v=localStorage.getItem(KEY); return order.indexOf(v)>0?v:'auto'; }catch(e){ return 'auto'; } }
  function apply(v){
    var root=document.documentElement; if(v==='auto') root.removeAttribute('data-theme'); else root.setAttribute('data-theme',v);
    var dark=v==='dark'||(v==='auto'&&matchMedia('(prefers-color-scheme: dark)').matches), meta=document.querySelector('meta[name="theme-color"]');
    if(meta){ var cover=document.querySelector('.home-hero,header.hero[data-view]'); /* 표지와 상태 막대 색을 맞춘다 (cover.css) */ if(!meta.dataset.light) meta.dataset.light=cover?'#ffffff':meta.content; meta.content=dark?(cover?'#1c1c1e':'#000000'):meta.dataset.light; }
    document.querySelectorAll('.theme-btn').forEach(function(b){ b.innerHTML=icon[v]; b.setAttribute('aria-label',label[v]); b.title=label[v]; b.dataset.mode=v; });
    document.dispatchEvent(new CustomEvent('tp-theme',{detail:{mode:v,dark:dark}}));
  }
  document.addEventListener('click',function(ev){
    var b=ev.target.closest&&ev.target.closest('.theme-btn'); if(!b) return;
    var next=order[(order.indexOf(get())+1)%order.length];
    try{ if(next==='auto') localStorage.removeItem(KEY); else localStorage.setItem(KEY,next); }catch(e){}
    apply(next); if(window.TPNotify) TPNotify({auto:'화면 테마를 기기 설정에 맞출게요',light:'밝은 화면으로 볼게요',dark:'어두운 화면으로 볼게요'}[next]);
  });
  var mq=matchMedia('(prefers-color-scheme: dark)'); if(mq.addEventListener) mq.addEventListener('change',function(){ if(get()==='auto') apply('auto'); });
  apply(get());
})();
// Lucian #471 커맨드 버튼: ⌘K·Ctrl+K 또는 / 로 '이 여행에서 찾기'를 연다 (글을 쓰는 중에는 / 무시)
document.addEventListener('keydown',function(ev){
  var k=ev.key&&ev.key.toLowerCase(), typing=ev.target&&ev.target.closest&&ev.target.closest('input,textarea,select,[contenteditable="true"]');
  if(!((k==='k'&&(ev.metaKey||ev.ctrlKey)&&!ev.altKey&&!ev.shiftKey)||(k==='/'&&!typing&&!ev.metaKey&&!ev.ctrlKey&&!ev.altKey))) return;
  var opener=document.querySelector('.find-btn[data-open="find"]'), dlg=document.getElementById('find'); if(!opener||!dlg) return;
  ev.preventDefault(); if(dlg.open){ var q=dlg.querySelector('.find-q'); if(q) q.focus(); return; }
  document.querySelectorAll('dialog[open]').forEach(function(d){ if(d!==dlg&&d.id!=='find'&&typeof d.close==='function') d.close(); });
  opener.click();
});
// 미리보기: 주소 뒤에 ?now=2027-03-01T19:30 을 붙이면 그 시각인 것처럼 보여 준다
window.TPNow=function(){var q=new URLSearchParams(location.search).get('now'); return q?new Date(q):new Date();};
// 날짜별 지도: 외부 링크와 화면 안 선택을 분리한다. 검색 지도는 클릭할 때만 불러온다.
function tpRouteIndex(queries,query){return queries.indexOf(query);}
function tpRouteStep(current,delta,count){
  if(count<=0)return -1;
  if(current<0)return delta>0?0:count-1;
  return Math.max(0,Math.min(count-1,current+delta));
}
(function(){
  var controllers={};
  document.querySelectorAll('.route-workspace').forEach(function(card){
    var box=card.querySelector('.mapbox'), frame=card.querySelector('iframe'), cap=card.querySelector('.mapcap b'), ext=card.querySelector('.mapopen'), pos=card.querySelector('.route-position'), step=card.querySelector('.route-step');
    var links=[].slice.call(card.querySelectorAll('li a[data-q]')), queries=links.map(function(a){return a.dataset.q;}), current=0, lb=box&&box.querySelector('.map-load'), requested='';
    if(!frame||!links.length||!cap||!ext||!pos||!step)return;
    function mark(i,label){
      current=i;
      links.forEach(function(a,j){a.classList.toggle('on',j===i);if(j===i)a.setAttribute('aria-current','location');else a.removeAttribute('aria-current');});
      var row=links[i]&&links[i].closest('ol'); if(row&&row.scrollWidth>row.clientWidth) row.scrollLeft+=links[i].getBoundingClientRect().left-row.getBoundingClientRect().left-18; // 휴대폰: 한 줄 칩에서 고른 곳이 보이게
      pos.textContent=(i<0?'별도 장소':(i+1)+' / '+links.length)+' · '+label;
      step.querySelector('[data-route-step="-1"]').disabled=i===0;
      step.querySelector('[data-route-step="1"]').disabled=i===links.length-1;
    }
    function load(query,label,href,scroll){
      var i=tpRouteIndex(queries,query);mark(i,label);cap.textContent=label;ext.href=href;
      box.classList.remove('idle');if(lb)lb.hidden=true;
      var src='https://maps.google.com/maps?q='+encodeURIComponent(query)+'&z=15&hl=ko&output=embed';
      if(requested!==src){requested=src;box.classList.add('loading');frame.src=src;}
      if(scroll){box.scrollIntoView({block:'nearest',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});box.focus({preventScroll:true});}
    }
    function choose(i,scroll){var a=links[i];if(a)load(a.dataset.q,a.dataset.label,a.href,scroll);}
    frame.addEventListener('load',function(){box.classList.remove('loading');});
    if(lb)lb.addEventListener('click',function(){choose(current<0?0:current,true);});
    links.forEach(function(a,i){a.addEventListener('click',function(ev){if(ev.metaKey||ev.ctrlKey||ev.shiftKey||ev.altKey)return;ev.preventDefault();choose(i,true);});});
    step.addEventListener('click',function(ev){var b=ev.target.closest('[data-route-step]');if(!b)return;choose(tpRouteStep(current,Number(b.dataset.routeStep),links.length),false);});
    step.hidden=false;mark(0,links[0].dataset.label);
    // 지도가 화면에 들어오면 첫 장소로 저절로 불러온다 (지도 불러오기 단추를 누르지 않아도 보이게)
    if(box&&'IntersectionObserver' in window){var io=new IntersectionObserver(function(es){es.forEach(function(en){if(en.isIntersecting&&box.classList.contains('idle')){io.disconnect();choose(current<0?0:current,false);}});},{rootMargin:'200px 0px'});io.observe(box);}
    var pane=card.closest('.daypane');if(pane)controllers[pane.id]=load;
  });
  document.addEventListener('click',function(ev){
    var b=ev.target.closest('[data-route-day][data-route-query]');if(!b)return;
    var load=controllers[b.dataset.routeDay];if(!load)return;
    var d=b.closest('dialog[open]');if(d)d.close();
    if(window.TPGo)window.TPGo(b.dataset.routeDay);
    load(b.dataset.routeQuery,b.dataset.routeLabel,b.dataset.routeHref,true);
  });
})();

// 네이버 지도: 휴대폰에서는 네이버 지도 앱으로 연다 (국내 여행). 앱이 없으면 웹 지도로.
// - map.naver.com/p/search/<검색어> 링크 → nmap://search
// - data-nmap 이 있는 링크(좌표가 있는 길찾기) → 그 nmap:// 주소, 안 되면 원래 href
(function(){
  var ua=navigator.userAgent, android=/Android/i.test(ua), ios=/iPhone|iPad|iPod/i.test(ua)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  if(!android&&!ios) return;
  var KEY='tp-nmap-missing', missing=function(){ try{return localStorage.getItem(KEY)==='1'}catch(e){return false} };
  var APP=encodeURIComponent(location.hostname||'travel-planner');
  document.addEventListener('click',function(ev){
    var a=ev.target.closest&&ev.target.closest('a[href]'); if(!a||ev.metaKey||ev.ctrlKey||a.closest('.route ol')) return; // 동선 번호는 아래 지도를 바꾼다
    var app=a.dataset.nmap||'', m=a.href.match(/^https:\/\/map\.naver\.com\/p\/search\/([^?#]+)/);
    if(!app&&m) app='nmap://search?query='+m[1];
    if(!app||(ios&&missing())) return;
    app+=(app.indexOf('?')<0?'?':'&')+'appname='+APP;
    ev.preventDefault(); ev.stopPropagation();
    var web=a.href;
    if(android){ // 안드로이드: 앱이 없으면 브라우저가 바로 웹 주소로 간다
      location.href='intent://'+app.slice(7)+'#Intent;scheme=nmap;package=com.nhn.android.nmap;S.browser_fallback_url='+encodeURIComponent(web)+';end';
      return; }
    var left=false, gone=function(){ if(document.hidden) left=true; };
    document.addEventListener('visibilitychange',gone);
    location.href=app;
    setTimeout(function(){ document.removeEventListener('visibilitychange',gone);
      if(!left&&!document.hidden){ try{localStorage.setItem(KEY,'1')}catch(e){} location.href=web; } },1400);
  },true);
})();

// 여행 목록: D-day, 여행 중, 다녀온 여행
(function(){
  var today=window.TPNow(); today.setHours(0,0,0,0);
  document.querySelectorAll('.dday[data-start]').forEach(function(el){
    var s=new Date(el.dataset.start+'T00:00:00'), e=new Date(el.dataset.end+'T00:00:00');
    var d=Math.round((s-today)/864e5);
    if(today>e){el.textContent='다녀온 여행';el.classList.add('past');}
    else if(d>0){el.textContent='D-'+d;}
    else {el.textContent='여행 중';}
  });
})();

// 여행 중이면 오늘 날짜를 표시
(function(){
  var t=window.TPNow(), iso=t.getFullYear()+'-'+String(t.getMonth()+1).padStart(2,'0')+'-'+String(t.getDate()).padStart(2,'0');
  document.querySelectorAll('[data-date="'+iso+'"]').forEach(function(el){
    el.classList.add(el.tagName==='A'||el.tagName==='BUTTON'?'is-today':'today');
    if(el.tagName==='DETAILS'){ document.querySelectorAll('details.day:not(.oday)').forEach(function(d){d.open=d===el}); }
  });
})();

// 지금 보고 있는 구역을 위쪽 메뉴에 표시
(function(){
  var links=[].slice.call(document.querySelectorAll('nav.chips a[href^="#"]'));
  if(!links.length||!('IntersectionObserver' in window)) return;
  var map={};
  links.forEach(function(a){var el=document.getElementById(a.getAttribute('href').slice(1)); if(el) map[el.id]=a;});
  var io=new IntersectionObserver(function(entries){
    entries.forEach(function(en){
      if(en.isIntersecting){
        links.forEach(function(a){a.classList.remove('active')});
        var a=map[en.target.id]; if(a){a.classList.add('active'); var bar=a.parentNode; bar.scrollTo({left:a.offsetLeft-bar.clientWidth/2+a.clientWidth/2,behavior:'smooth'});}
      }
    });
  },{rootMargin:'-45% 0px -50% 0px'});
  Object.keys(map).forEach(function(id){io.observe(document.getElementById(id))});
})();

// 맨 위로 버튼
(function(){
  var b=document.querySelector('.totop'); if(!b) return;
  // Lucian #450: 읽은 만큼 버튼 둘레의 링이 차오른다(값은 CSS 변수 하나로만 갱신, 레이아웃 계산 없음).
  var tick=0;
  var on=function(){
    var max=document.documentElement.scrollHeight-innerHeight, p=max>0?Math.min(1,Math.max(0,scrollY/max)):0;
    b.classList.toggle('show',window.scrollY>800); b.style.setProperty('--read',(p*100).toFixed(1)+'%');
  };
  window.addEventListener('scroll',function(){ if(tick) return; tick=requestAnimationFrame(function(){tick=0;on();}); },{passive:true}); on();
  b.addEventListener('click',function(ev){ev.preventDefault();window.scrollTo({top:0,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'})});
})();

// 일행에게 공유: 휴대폰 공유 시트(문자·카카오톡), 없으면 링크 복사
(function(){
  function say(msg){window.TPNotify(msg,2600);}
  document.querySelectorAll('button.share').forEach(function(b){
    b.addEventListener('click',function(){
      var url=location.href.split('#')[0], title=b.dataset.title||document.title;
      if(navigator.share){
        navigator.share({title:title,text:title,url:url}).catch(function(){});
        return;
      }
      var done=function(){say('링크를 복사했어요. 문자나 카카오톡에 붙여 넣어 보내세요.')};
      if(navigator.clipboard&&navigator.clipboard.writeText){
        navigator.clipboard.writeText(url).then(done,function(){prompt('이 링크를 복사해서 보내세요',url)});
      } else { prompt('이 링크를 복사해서 보내세요',url); }
    });
  });
})();

// 의견 보내기: 장소 이름과 링크를 적은 문자 창을 연다 (받는 사람은 보내는 사람이 연락처에서 고름)
(function(){
  if(!document.querySelector('meta[name="feedback"]')) return;
  var ios=/iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent);
  document.querySelectorAll('button.fb').forEach(function(b){
    b.addEventListener('click',function(){
      var body='['+b.dataset.subject+'] 의견: \n'+location.href.split('#')[0];
      location.href='sms:'+(ios?'&':'?')+'body='+encodeURIComponent(body);
    });
  });
})();

// 날짜 탭: 한 번에 하루만 보여서 스크롤을 줄인다 (오늘 → 주소의 #dayN → 1일차 순으로 첫 탭을 고름)
(function(){
  var sec=document.getElementById('detail'); if(!sec) return;
  var tabs=[].slice.call(sec.querySelectorAll('.daytabs button')); if(!tabs.length) return;
  sec.classList.add('tabs-on');
  function show(id,scroll){
    tabs.forEach(function(b){var on=b.dataset.pane===id; b.setAttribute('aria-selected',on); b.tabIndex=on?0:-1; var p=document.getElementById(b.dataset.pane); if(p) p.hidden=!on; if(on){var bar=b.parentNode; bar.scrollLeft=b.offsetLeft-bar.clientWidth/2+b.clientWidth/2;}});
    if(scroll) sec.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
  }
  tabs.forEach(function(b){b.addEventListener('click',function(){show(b.dataset.pane,false); history.replaceState(null,'','#'+b.dataset.pane);});});
  sec.querySelector('.daytabs').addEventListener('keydown',function(ev){
    var i=tabs.indexOf(ev.target);if(i<0)return;
    var j=ev.key==='ArrowRight'?(i+1)%tabs.length:ev.key==='ArrowLeft'?(i+tabs.length-1)%tabs.length:ev.key==='Home'?0:ev.key==='End'?tabs.length-1:-1;
    if(j<0)return;ev.preventDefault();tabs[j].click();tabs[j].focus({preventScroll:true});
  });
  document.querySelectorAll('nav.chips a[href^="#day"]').forEach(function(a){
    a.addEventListener('click',function(ev){ev.preventDefault(); show(a.getAttribute('href').slice(1),true); history.replaceState(null,'',a.getAttribute('href'));});
  });
  var today=document.querySelector('.daytabs button.is-today');
  var h=location.hash.slice(1);
  show(/^day\d+$/.test(h)&&document.getElementById(h)?h:(today?today.dataset.pane:tabs[0].dataset.pane), /^day\d+$/.test(h));
})();

// 아래 탭 바: 홈·일정·장소·준비 중 한 화면만 보여서 스크롤을 줄인다
(function(){
  var bar=document.querySelector('.tabbar'); if(!bar) return;
  // 팝업은 자기 화면이 숨겨져 있어도 열리도록 body 바로 아래로 옮긴다 (날짜 색은 미리 적어 둔다)
  document.querySelectorAll('main dialog').forEach(function(d){
    var a=d.closest('[class*="c-"]'); if(a) d.style.setProperty('--accent',getComputedStyle(a).getPropertyValue('--accent'));
    document.body.appendChild(d);
  });
  document.body.classList.add('views');
  var tabs=[].slice.call(bar.querySelectorAll('[data-tab]'));
  // 움직이는 표시: 고른 탭 뒤의 둥근 배경이 미끄러져 옮겨 간다
  var ind=document.createElement('span'); ind.className='tb-ind'; ind.setAttribute('aria-hidden','true'); bar.insertBefore(ind,bar.firstChild);
  function slide(){ var b=bar.querySelector('[aria-current="page"]'); if(!b) return; ind.style.width=b.offsetWidth+'px'; ind.style.transform='translateX('+b.offsetLeft+'px)'; }
  window.addEventListener('resize',slide);
  // 화면마다 보던 위치를 기억해 다시 돌아오면 그 자리로
  var pos={};
  function view(v,keep){
    var prev=document.body.dataset.view;
    if(prev&&prev!==v) pos[prev]=window.scrollY;
    var order=tabs.map(function(b){return b.dataset.tab});
    document.body.dataset.vdir=prev&&order.indexOf(v)<order.indexOf(prev)?'back':'fwd';
    document.body.dataset.view=v;
    tabs.forEach(function(b){ if(b.dataset.tab===v) b.setAttribute('aria-current','page'); else b.removeAttribute('aria-current'); });
    slide(); if(prev) bar.classList.add('tb-ready');
    if(!keep) window.scrollTo(0,pos[v]||0);
    try{sessionStorage.setItem('tp-view',v)}catch(e){}
  }
  function go(id){
    var el=document.getElementById(id); if(!el) return false;
    var s=el.closest('[data-view]'); if(s) view(s.dataset.view,true);
    if(/^day\d+$/.test(id)){ var t=document.querySelector('.daytabs [data-pane="'+id+'"]'); if(t) t.click(); el=document.getElementById('detail'); }
    el.scrollIntoView(); return true;
  }
  window.TPGo=go;
  bar.addEventListener('click',function(ev){ var b=ev.target.closest('[data-tab]'); if(!b) return;
    // 지금 탭을 한 번 더 누르면 맨 위로 (휴대폰 앱과 같은 약속)
    if(b.dataset.tab===document.body.dataset.view){ pos[b.dataset.tab]=0; window.scrollTo({top:0,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'}); return; }
    view(b.dataset.tab); });
  document.addEventListener('click',function(ev){
    var g=ev.target.closest('[data-goto]'); if(g){ var dl=g.closest('dialog[open]'); if(dl) dl.close(); go(g.dataset.goto); return; }
    var a=ev.target.closest('a[href^="#"]');
    if(a&&a.getAttribute('href').length>1&&go(a.getAttribute('href').slice(1))) ev.preventDefault();
  });
  var h=location.hash.slice(1), sv=null; try{sv=sessionStorage.getItem('tp-view')}catch(e){}
  if(!(h&&h.indexOf('=')<0&&go(h))) view(tabs.some(function(tab){return tab.dataset.tab===sv;})?sv:'home',true);
})();

// 팝업 시트: data-open 버튼으로 열고, ✕·바깥 누르기·Esc로 닫는다
(function(){
  function close(d){ d.close(); document.body.classList.remove('sheet-open'); }
  document.addEventListener('click',function(ev){
    var o=ev.target.closest('[data-open]');
    if(o){ var d=document.getElementById(o.dataset.open); if(d&&d.showModal){ var cur=o.closest('dialog[open]'); if(cur&&cur!==d) cur.close(); var acc=o.closest('[class*="c-"]'); if(acc) d.style.setProperty('--accent',getComputedStyle(acc).getPropertyValue('--accent')); d.showModal(); document.body.classList.add('sheet-open'); } return; }
    if(ev.target.closest('[data-close]')){ close(ev.target.closest('dialog')); return; }
    if(ev.target.tagName==='DIALOG'&&ev.target.classList.contains('sheet')){ close(ev.target); }
  });
  document.querySelectorAll('dialog.sheet').forEach(function(d){ d.addEventListener('close',function(){ if(!document.querySelector('dialog.sheet[open]')) document.body.classList.remove('sheet-open'); }); });
  // 시간표 줄은 키보드 Enter로도 연다
  document.addEventListener('keydown',function(ev){ if(ev.key==='Enter'&&ev.target.matches&&ev.target.matches('tr[data-open]')){ ev.preventDefault(); ev.target.click(); } });
  // 첫 방문 안내: 한 번 보면 다시 뜨지 않는다 (? 버튼으로 다시 볼 수 있음)
  var w=document.querySelector('dialog[data-auto]');
  if(w&&w.showModal){
    var k=w.dataset.auto, seen=false;
    try{ seen=!!localStorage.getItem(k); }catch(e){ seen=true; }
    w.addEventListener('close',function(){ try{ localStorage.setItem(k,'1'); }catch(e){} });
    if(!seen) setTimeout(function(){ if(!document.querySelector('dialog[open]')){ w.showModal(); document.body.classList.add('sheet-open'); } },900);
  }
})();

// ---------------------------------------------------------------- 우리의 픽
// 저장소: site.json 에 Supabase 주소·키가 있으면 모두가 함께 보는 DB, 없으면 이 휴대폰(localStorage)
(function(){
  var el=document.getElementById('trip-cfg'); if(!el) return;
  var cfg=JSON.parse(el.textContent), trip=cfg.trip, sb=cfg.supabase||{};
  var shared=!!(sb.url&&sb.key);
  var tones={}; cfg.travelers.forEach(function(x){tones[x.name]=x.tone||'pri'});
  var LS='tp-picks-'+trip, ME='tp-me';
  var saved={}, draft=null, me=null;
  function lsGet(k){try{return localStorage.getItem(k)}catch(e){return null}}
  function lsSet(k,v){try{localStorage.setItem(k,v)}catch(e){}}
  function toast(m){window.TPNotify(m,2600);}
  function hdr(){return {'apikey':sb.key,'Authorization':'Bearer '+sb.key,'Content-Type':'application/json'};}

  // saved: { 장소이름: [이름, ...] }
  function load(){
    if(!shared){ try{saved=JSON.parse(lsGet(LS)||'{}')}catch(e){saved={}} seed(); return Promise.resolve(); }
    return fetch(sb.url+'/rest/v1/picks?select=place,person&trip=eq.'+encodeURIComponent(trip),{headers:hdr()})
      .then(function(r){if(!r.ok) throw r; return r.json();})
      .then(function(rows){saved={}; rows.forEach(function(r){(saved[r.place]=saved[r.place]||[]).push(r.person)});})
      .catch(function(){toast('픽을 불러오지 못했어요. 잠시 뒤 새로고침해 주세요.')});
  }
  // trip.json default_picks: 일정을 짠 사람의 픽을 처음 한 번만 채운다. 그 뒤 지우거나 고친 건 그대로 둔다
  function seed(){
    var dp=cfg.default_picks; if(!dp||!dp.picks) return;
    var SK=LS+'-seed'; if(lsGet(SK)===dp.version) return;
    Object.keys(dp.picks).forEach(function(n){ if(!tones[n]) return; (dp.picks[n]||[]).forEach(function(p){ var a=saved[p]=saved[p]||[]; if(a.indexOf(n)<0) a.push(n); }); });
    lsSet(LS,JSON.stringify(saved)); lsSet(SK,dp.version);
  }
  function mine(){var s={}; Object.keys(saved).forEach(function(p){if(saved[p].indexOf(me)>=0) s[p]=1}); return s;}
  function persist(next){
    var before=mine(), add=[], del=[];
    Object.keys(next).forEach(function(p){if(!before[p]) add.push(p)});
    Object.keys(before).forEach(function(p){if(!next[p]) del.push(p)});
    if(!shared){
      add.forEach(function(p){(saved[p]=saved[p]||[]).push(me)});
      del.forEach(function(p){saved[p]=saved[p].filter(function(x){return x!==me}); if(!saved[p].length) delete saved[p];});
      lsSet(LS,JSON.stringify(saved)); return Promise.resolve(add.length+del.length);
    }
    var jobs=[];
    if(add.length) jobs.push(fetch(sb.url+'/rest/v1/picks',{method:'POST',headers:Object.assign(hdr(),{'Prefer':'resolution=merge-duplicates'}),body:JSON.stringify(add.map(function(p){return {trip:trip,place:p,person:me}}))}));
    del.forEach(function(p){jobs.push(fetch(sb.url+'/rest/v1/picks?trip=eq.'+encodeURIComponent(trip)+'&person=eq.'+encodeURIComponent(me)+'&place=eq.'+encodeURIComponent(p),{method:'DELETE',headers:hdr()}))});
    return Promise.all(jobs).then(function(rs){rs.forEach(function(r){if(!r.ok) throw r}); return load();}).then(function(){return add.length+del.length});
  }

  function badge(name,both){var b=document.createElement('span'); b.className='pk-badge tone-'+(tones[name]||'pri')+(both?' both':''); b.textContent=both?'둘 다 픽':name+' 픽'; return b;}
  function render(){
    document.querySelectorAll('.pickbar').forEach(function(bar){
      var key=bar.dataset.pick, who=bar.querySelector('.who'), ed=bar.querySelector('.pk-edit');
      var people=(saved[key]||[]).slice();
      if(draft){ people=people.filter(function(x){return x!==me}); if(draft[key]) people.push(me); }
      who.textContent='';
      if(people.length>1&&people.length===cfg.travelers.length) who.appendChild(badge(people[0],true));
      else people.forEach(function(n){who.appendChild(badge(n,false))});
      ed.textContent='';
      if(draft){
        var h=document.createElement('button'); h.type='button'; h.className='pk-heart tone-'+(tones[me]||'pri');
        h.setAttribute('aria-pressed',draft[key]?'true':'false'); h.textContent=draft[key]?me+' 픽':'가고 싶어요';
        h.addEventListener('click',function(ev){ev.stopPropagation(); if(draft[key]) delete draft[key]; else draft[key]=1; render();});
        ed.appendChild(h);
      }
    });
    summary(); dock();
  }
  function summary(){
    var box=document.querySelector('.pp-sum'), counts={}, both=[];
    cfg.travelers.forEach(function(x){counts[x.name]=0});
    Object.keys(saved).forEach(function(p){saved[p].forEach(function(n){counts[n]=(counts[n]||0)+1}); if(saved[p].length===cfg.travelers.length) both.push(p);});
    if(box) box.innerHTML=cfg.travelers.map(function(x){return x.name+' <b>'+counts[x.name]+'</b>곳'}).join(' · ')+(cfg.travelers.length>1?' · 둘 다 <b>'+both.length+'</b>곳':'');
    var list=document.querySelector('.pk-list'); if(!list) return;
    var html='';
    function sec(title,arr){html+='<h4>'+title+'</h4>'+(arr.length?'<ul>'+arr.map(function(p){return '<li>'+p.replace(/[<>&]/g,'')+'</li>'}).join('')+'</ul>':'<p class="empty">아직 없어요</p>');}
    if(cfg.travelers.length>1) sec('둘 다 가고 싶은 곳',both);
    cfg.travelers.forEach(function(x){sec(x.name+' 픽',Object.keys(saved).filter(function(p){return saved[p].indexOf(x.name)>=0&&both.indexOf(p)<0}))});
    list.innerHTML=html;
  }
  var dockEl=null;
  function dock(){
    if(!draft){ if(dockEl){dockEl.remove(); dockEl=null;} document.body.classList.remove('picking'); return; }
    document.body.classList.add('picking');
    if(!dockEl){
      dockEl=document.createElement('div'); dockEl.className='pickdock';
      dockEl.innerHTML='<span></span><button type="button" class="ghost" data-pk="cancel">취소</button><button type="button" data-pk="save">저장</button>';
      document.body.appendChild(dockEl);
    }
    dockEl.querySelector('span').textContent=me+' · '+Object.keys(draft).length+'곳 선택';
  }
  function setMe(n){me=n; lsSet(ME,n); document.querySelectorAll('.pp-who button').forEach(function(b){b.setAttribute('aria-pressed',b.dataset.me===n?'true':'false')});}
  function buttons(){
    var start=document.querySelector('[data-pk="start"]');
    document.querySelectorAll('.pp-actions [data-pk="save"],.pp-actions [data-pk="cancel"]').forEach(function(b){b.hidden=!draft});
    if(start){ start.hidden=!!draft; start.textContent=Object.keys(mine()).length?'픽 수정':'픽 고르기'; }
  }
  document.querySelectorAll('.pp-who button').forEach(function(b){
    b.addEventListener('click',function(){ if(draft&&me!==b.dataset.me){ toast('먼저 저장하거나 취소해 주세요.'); return; } setMe(b.dataset.me); buttons(); });
  });
  document.addEventListener('click',function(ev){
    var b=ev.target.closest('[data-pk]'); if(!b) return;
    var a=b.dataset.pk;
    if(a==='start'){ if(!me){ toast('먼저 "나는" 옆에서 이름을 눌러 주세요.'); return; } draft=mine(); render(); buttons(); toast('가고 싶은 곳의 하트를 누른 뒤 저장하세요.'); }
    if(a==='cancel'){ draft=null; render(); buttons(); }
    if(a==='save'){ var d=draft; b.disabled=true;
      persist(d).then(function(n){ draft=null; render(); buttons(); toast(n?'픽을 저장했어요.':'바뀐 픽이 없어요.'); })
        .catch(function(){ toast('저장하지 못했어요. 인터넷 연결을 확인하고 다시 저장해 주세요.'); })
        .then(function(){ b.disabled=false; }); }
  });
  var st=document.querySelector('.pp-store'); if(st) st.textContent=shared?'모두와 함께 저장돼요':'지금은 이 휴대폰에만 저장돼요';
  document.addEventListener('tp-picks',function(){render()});
  var m=lsGet(ME); if(m&&tones[m]) setMe(m);
  load().then(function(){render(); buttons();});
})();

// ---------------------------------------------------------------- 머리 장식: 테마별로 꽃잎·눈·물방울이 천천히 떨어진다
(function(){
  var c=document.querySelector('canvas.petals'); if(!c||!c.getContext) return;
  if(matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var th=(document.body.className.match(/theme-(\w+)/)||[])[1]||'hakata';
  var kind={hakata:'petal',temple:'petal',snow:'snow',ocean:'bubble',citrus:'leaf',forest:'leaf'}[th]||'petal';
  var ctx=c.getContext('2d'), W=0, H=0, dpr=Math.min(2,window.devicePixelRatio||1), parts=[], run=true;
  var cs=getComputedStyle(document.body), col=(kind==='snow'?cs.getPropertyValue('--pri-soft'):cs.getPropertyValue('--acc')).trim()||'#c13d69';
  function size(){var r=c.getBoundingClientRect(); W=r.width; H=r.height; c.width=W*dpr; c.height=H*dpr; ctx.setTransform(dpr,0,0,dpr,0,0);}
  function spawn(y){return {x:Math.random()*W,y:y==null?-10:y,r:3+Math.random()*4,vy:.25+Math.random()*.45,vx:-.2+Math.random()*.4,a:Math.random()*6.28,va:-.02+Math.random()*.04,o:.25+Math.random()*.35};}
  size(); for(var i=0;i<Math.round(W/28);i++) parts.push(spawn(Math.random()*H));
  window.addEventListener('resize',size);
  if('IntersectionObserver' in window) new IntersectionObserver(function(e){run=e[0].isIntersecting; if(run) requestAnimationFrame(tick);}).observe(c);
  function draw(p){
    ctx.save(); ctx.globalAlpha=p.o; ctx.fillStyle=col; ctx.translate(p.x,p.y); ctx.rotate(p.a);
    ctx.beginPath();
    if(kind==='petal'){ ctx.ellipse(0,0,p.r*1.3,p.r*.75,0,0,6.283); }
    else if(kind==='leaf'){ ctx.ellipse(0,0,p.r*1.5,p.r*.55,0,0,6.283); }
    else if(kind==='bubble'){ ctx.globalAlpha=p.o*.8; ctx.lineWidth=1.2; ctx.strokeStyle=col; ctx.arc(0,0,p.r,0,6.283); ctx.stroke(); ctx.restore(); return; }
    else { ctx.arc(0,0,p.r*.6,0,6.283); }
    ctx.fill(); ctx.restore();
  }
  function tick(){
    if(!run) return;
    ctx.clearRect(0,0,W,H);
    parts.forEach(function(p,i){ p.y+=kind==='bubble'?-p.vy:p.vy; p.x+=p.vx+Math.sin(p.y/30)*.25; p.a+=p.va;
      if(p.y>H+10||p.y<-12){ parts[i]=spawn(kind==='bubble'?H+8:-8); } draw(p); });
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
})();

// 출발 카운트다운: 남은 일·시간·분 (여행 중이면 n일차, 끝나면 숨김)
(function(){
  var el=document.querySelector('.countdown'); if(!el) return;
  var st=new Date(el.dataset.start+'T00:00:00+09:00'), en=new Date(el.dataset.end+'T23:59:59+09:00');
  // 남은 시간은 여행 첫날 0시가 아니라 집에서 나서는 시각까지 센다
  var dep=new Date(el.dataset.start+'T'+(el.dataset.dep||'00:00')+':00+09:00');
  var pad=function(n){return (n<10?'0':'')+n};
  function tick(){
    var now=window.TPNow();
    if(now>en){ el.hidden=true; return; }
    if(now>=st) document.body.classList.add('in-trip');
    if(now>=st&&now>=dep){ el.querySelector('.cd-l').textContent='여행 중'; var d=Math.floor((now-st)/864e5)+1; el.querySelector('.cd-tiles').innerHTML='<span><b>'+d+'</b><small>일차</small></span>'; return; }
    var ms=dep-now, d=Math.floor(ms/864e5), h=Math.floor(ms%864e5/36e5), m=Math.floor(ms%36e5/6e4);
    var set=function(u,v){ var b=el.querySelector('[data-u="'+u+'"]'); if(b&&b.textContent!==v){ b.textContent=v; b.classList.remove('flip'); void b.offsetWidth; b.classList.add('flip'); } };
    set('d',String(d)); set('h',pad(h)); set('m',pad(m));
  }
  tick(); setInterval(tick,30000);
})();

// Budget overview: all records are shared expenses; named payers advanced their own funds.
function tpSpendSummary(records,names){
  var out={total:0,pool:0,advanced:0,byDay:Object.create(null),byCat:Object.create(null),paid:Object.create(null),unknown:0,count:0};
  names.forEach(function(n){out.paid[n]=0;});
  records.forEach(function(x){
    if(!Number.isFinite(x.amt)||x.amt<=0)return;
    out.count++;out.total+=x.amt;out.byDay[x.date]=(out.byDay[x.date]||0)+x.amt;
    var c=x.cat||'기타';out.byCat[c]=(out.byCat[c]||0)+x.amt;
    if(x.who==='공금카드'||x.who==='공금현금')out.pool+=x.amt;
    else if(Object.hasOwn(out.paid,x.who)){out.advanced+=x.amt;out.paid[x.who]+=x.amt;}
    else out.unknown+=x.amt;
  });
  return out;
}
function tpEqualSettlement(summary,names,scale){
  if(!names.length||summary.unknown>0)return null;
  var paid=names.map(function(n){return Math.round(summary.paid[n]*scale);});
  var total=paid.reduce(function(a,b){return a+b;},0), base=Math.floor(total/names.length), remainder=total%names.length;
  var net=paid.map(function(v,i){return v-base-(i<remainder?1:0);}), result=[];
  var debt=net.map(function(v,i){return {i:i,v:-v};}).filter(function(x){return x.v>0;}), credit=net.map(function(v,i){return {i:i,v:v};}).filter(function(x){return x.v>0;});
  var d=0,c=0;
  while(d<debt.length&&c<credit.length){var amount=Math.min(debt[d].v,credit[c].v);result.push({from:names[debt[d].i],to:names[credit[c].i],amount:amount/scale});debt[d].v-=amount;credit[c].v-=amount;if(!debt[d].v)d++;if(!credit[c].v)c++;}
  return result;
}
// ---------------------------------------------------------------- 여행 도구
(function(){
  var cfgEl=document.getElementById('trip-cfg'); if(!cfgEl) return;
  var C=JSON.parse(cfgEl.textContent), slug=C.trip;
  var LS={get:function(k,d){try{var v=localStorage.getItem(k);return v?JSON.parse(v):d}catch(e){return d}},set:writeLocal};
  var esc=function(x){ return String(x||'').replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]}); };
  function writeLocal(k,v){ try{ localStorage.setItem(k,JSON.stringify(v)); return true; }catch(e){ say('기기에 저장하지 못했어요. 저장 공간이나 브라우저 설정을 확인해 주세요.'); return false; } }
  var fmt=function(n){return Math.round(n).toLocaleString('ko-KR')};
  var say=function(m){window.TPNotify(m,3200);};
  var tzNow=function(tz){return new Date(new Date().toLocaleString('en-US',{timeZone:tz}))};
  var q=new URLSearchParams(location.search).get('now'); // 미리보기: ?now=2027-02-27T13:30
  var localNow=function(){ return q?new Date(q):tzNow(C.timezone||'Asia/Tokyo'); };

  // 환율 (양방향)
  var cur=C.currency||{}, rate=(cur.fallback_krw_per_100||0)/100, dir='f', sym=cur.symbol||'';
  var fxIn=document.querySelector('.fx-in'), fxOut=document.querySelector('.fx-out b'), fxRate=document.querySelector('.fx-rate'), fxMini=document.querySelector('.fx-mini');
  var fxQ=document.querySelector('.fx-quick'), fxFrom=document.querySelector('.fx-from'), fxTo=document.querySelector('.fx-to');
  var QV={f:[500,1000,3000,5000,10000],k:[10000,30000,50000,100000]};
  function fx(){ if(!fxIn||!fxOut) return; var v=parseFloat(fxIn.value)||0; fxOut.textContent=dir==='f'?fmt(v*rate):fmt(v/(rate||1)); }
  function fxDir(d){ dir=d; if(!fxQ) return;
    document.querySelectorAll('[data-dir]').forEach(function(b){ b.setAttribute('aria-pressed',b.dataset.dir===d); });
    fxFrom.textContent=d==='f'?sym:'₩'; fxTo.textContent=d==='f'?'₩':sym;
    fxQ.innerHTML=QV[d].map(function(v){ return '<button type="button" class="btn" data-fx="'+v+'">'+(d==='f'?sym:'₩')+fmt(v)+'</button>'; }).join('');
    fxIn.value=QV[d][1]; fx(); }
  if(fxIn){ fxIn.addEventListener('input',fx);
    document.addEventListener('click',function(ev){ var b=ev.target.closest('[data-fx]'); if(b){ fxIn.value=b.dataset.fx; fx(); } var d=ev.target.closest('[data-dir]'); if(d) fxDir(d.dataset.dir); });
    fxDir('f');
    if(cur.code) fetch('https://open.er-api.com/v6/latest/'+cur.code).then(function(r){return r.json()}).then(function(j){
      if(j&&j.rates&&Number.isFinite(j.rates.KRW)&&j.rates.KRW>0){ rate=window.tpRate=j.rates.KRW; fx(); if(POOL) renderEx();
        var t=(j.time_last_update_utc||'').slice(5,16);
        fxRate.textContent=sym+'100 ≈ ₩'+fmt(rate*100)+' · '+t+' 기준 환율';
        if(fxMini) fxMini.textContent=sym+'100 ≈ ₩'+fmt(rate*100); }
    }).catch(function(){ fxRate.textContent=sym+'100 ≈ ₩'+(cur.fallback_krw_per_100||'')+' (기본값, 인터넷 연결 시 실시간으로 바뀌어요)'; });
  }

  // 날씨: 16일 안이면 예보, 아니면 작년 같은 날짜 실측
  var wx=document.querySelector('.wx'), wxMini=document.querySelector('.wx-mini');
  var WMO=function(c){ return c<=1?'맑음':c<=3?'구름':c<=48?'안개':c<=67?'비':c<=77?'눈':c<=82?'소나기':'뇌우'; };
  var RAIN={}, rq=+new URLSearchParams(location.search).get('rain'); // 미리보기: ?rain=70
  if(rq) (C.days||[]).forEach(function(d){RAIN[d.date]=rq});
  window.tpRain=RAIN; // planner/comfort.js 가 '오늘 챙길 것'에 우산을 더할 때 읽는다
  wx&&wx.addEventListener('click',function(e){ if(e.target.closest('[data-wx-retry]')) loadWx(); });
  function loadWx(){
    if(!wx||!C.geo||wx.dataset.done) return; wx.dataset.done=1;
    var today=new Intl.DateTimeFormat('sv-SE',{timeZone:C.timezone||'Asia/Tokyo'}).format(new Date()), days=(Date.parse(C.start)-Date.parse(today))/864e5, url, label;
    var p='latitude='+C.geo.lat+'&longitude='+C.geo.lon+'&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum&timezone='+encodeURIComponent(C.timezone||'Asia/Tokyo')+'';
    var archive='https://archive-api.open-meteo.com/v1/archive?'+p;
    var forecast='https://api.open-meteo.com/v1/forecast?'+p+',precipitation_probability_max';
    var recent=(Date.parse(today)-Date.parse(C.end))/864e5;
    if(recent>=6){ url=archive+'&start_date='+C.start+'&end_date='+C.end; label='여행 당시 과거 날씨 자료'; }
    else if(days<=15){ var maxDate=new Date(Date.parse(today)+15*864e5).toISOString().slice(0,10); url=forecast+'&start_date='+C.start+'&end_date='+(C.end<maxDate?C.end:maxDate); label='최근 날씨 및 예보'; }
    else { var y=function(s){var d=new Date(s);d.setUTCFullYear(d.getUTCFullYear()-1);return d.toISOString().slice(0,10)}; url='https://archive-api.open-meteo.com/v1/archive?'+p+'&start_date='+y(C.start)+'&end_date='+y(C.end); label='작년 같은 날'; }
    var nowBox=wx.previousElementSibling;
    if(!nowBox||!nowBox.classList.contains('wxnow')){ nowBox=document.createElement('div'); nowBox.className='wxnow'; wx.before(nowBox); }
    fetch('https://api.open-meteo.com/v1/forecast?latitude='+C.geo.lat+'&longitude='+C.geo.lon+'&current=temperature_2m,apparent_temperature,weather_code,precipitation,wind_speed_10m,relative_humidity_2m&daily=temperature_2m_max,temperature_2m_min&forecast_days=1&timezone='+encodeURIComponent(C.timezone||'Asia/Tokyo')+'')
      .then(function(r){return r.json()}).then(function(j){ var c=j.current; if(!c) throw 0;
        nowBox.innerHTML='<div class="wn-l"><small>지금 '+(C.geo.city||'')+' · '+c.time.slice(11,16)+'</small><b>'+Math.round(c.temperature_2m)+'°</b><span>'+WMO(c.weather_code)+' · 체감 '+Math.round(c.apparent_temperature)+'°</span></div>'
          +'<div class="wn-r"><span>최고 '+Math.round(j.daily.temperature_2m_max[0])+'° / 최저 '+Math.round(j.daily.temperature_2m_min[0])+'°</span><span>바람 '+Math.round(c.wind_speed_10m/3.6)+'m/s · 습도 '+c.relative_humidity_2m+'%</span>'+(c.precipitation>0?'<span>☂ '+c.precipitation+'mm</span>':'')+'</div>';
        if(wxMini) wxMini.textContent='지금 '+Math.round(c.temperature_2m)+'° '+WMO(c.weather_code);
      }).catch(function(){ nowBox.remove(); });
    fetch(url).then(function(r){if(!r.ok) throw new Error('weather'); return r.json()}).then(function(j){
      var d=j.daily; if(!d) throw 0;
      var h='<h4 class="wxh">여행 날짜 날씨</h4><p class="lead" style="margin:0 0 10px">'+label+' 기준이에요.</p><ul class="wxl">';
      for(var i=0;i<d.time.length;i++){ var dd=new Date(C.start); dd.setDate(dd.getDate()+i);
        var pm=d.precipitation_probability_max; if(pm&&pm[i]!=null&&!rq&&C.days[i]) RAIN[C.days[i].date]=pm[i]; var pr=(C.days[i]&&RAIN[C.days[i].date])||0;
        h+='<li><span class="d">'+(i+1)+'일차 '+(dd.getMonth()+1)+'/'+dd.getDate()+'</span><span class="c">'+WMO(d.weather_code[i])+'</span><span class="tmp"><b>'+Math.round(d.temperature_2m_max[i])+'°</b> / '+Math.round(d.temperature_2m_min[i])+'°</span><span class="r">'+(pr>=30?'☂ 비 올 확률 '+pr+'% ':'')+(d.precipitation_sum[i]>0.2?d.precipitation_sum[i].toFixed(1)+'mm':'')+(pr>=50&&C.days[i]&&C.days[i].alt?' <button type="button" class="planb-btn" data-open="alt-'+(i+1)+'">플랜 B 보기</button>':'')+'</span></li>'; }
      wx.innerHTML=h+'</ul>'; nowMode(); document.dispatchEvent(new Event('tp-rain'));
      var mx=Math.max.apply(null,d.temperature_2m_max), mn=Math.min.apply(null,d.temperature_2m_min);
      if(wxMini&&!/지금/.test(wxMini.textContent)) wxMini.textContent=Math.round(mn)+'°~'+Math.round(mx)+'° ('+label+')';
    }).catch(function(){ delete wx.dataset.done; wx.innerHTML='<p class="lead">날씨를 불러오지 못했어요.</p><button type="button" class="btn" data-wx-retry>다시 시도</button>'; });
  }
  loadWx();

  // 현지 한마디: 현지어 음성 (trip.json lang.code)
  // 휴대폰에 깔린 음성(기기 안 음성)만 골라 쓰면 인터넷 없이도 나온다. 향상된 음성이 있으면 그걸로, '천천히'는 이 휴대폰에 기억
  var SL=(C.lang||'ja-JP'), voice=null, slow=LS.get('tp-slow',false);
  function pickVoice(){ if(!window.speechSynthesis) return; var vs=speechSynthesis.getVoices().filter(function(v){ return v.lang.replace('_','-').toLowerCase().indexOf(SL.slice(0,2).toLowerCase())===0; });
    var sc=function(v){ return (v.localService?4:0)+(/premium|enhanced|향상|拡張|siri/i.test(v.name)?2:0)+(v.lang.replace('_','-')===SL?1:0); };
    vs.sort(function(a,b){return sc(b)-sc(a)}); voice=vs[0]||null;
    var vn=document.querySelector('.ph-voice'); if(vn) vn.innerHTML=voice?(voice.localService?'✓ 인터넷 없이도 소리가 나요 ('+voice.name.replace(/[<>&]/g,'')+')':'이 음성은 인터넷이 필요해요. 아래 방법으로 기기 음성을 받아 두세요.')
      :'이 휴대폰에 현지어 음성이 없어요. 아이폰: 설정 → 손쉬운 사용 → 읽기 및 말하기 → 음성 → 일본어 → Kyoko(향상됨) 내려받기. 안드로이드: 설정 → 텍스트 음성 변환 → 일본어 음성 데이터 설치'; }
  if(window.speechSynthesis){ pickVoice(); speechSynthesis.addEventListener&&speechSynthesis.addEventListener('voiceschanged',pickVoice); }
  document.addEventListener('click',function(ev){ var sw=ev.target.closest('.ph-slow'); if(sw){ slow=!slow; LS.set('tp-slow',slow); sw.setAttribute('aria-pressed',slow); return; } });
  (function(){ var sw=document.querySelector('.ph-slow'); if(sw) sw.setAttribute('aria-pressed',slow); })();
  document.addEventListener('click',function(ev){ var b=ev.target.closest('[data-say]'); if(!b||!window.speechSynthesis) return;
    var u=new SpeechSynthesisUtterance(b.dataset.say); u.lang=SL; if(voice) u.voice=voice; u.rate=slow?.6:.9; speechSynthesis.cancel(); speechSynthesis.speak(u);
    b.classList.remove('said'); void b.offsetWidth; b.classList.add('said'); });

  // 현지 시각
  var tl=document.querySelector('.tz-local'), th=document.querySelector('.tz-home');
  function clock(){ var o={hour:'2-digit',minute:'2-digit',hour12:false};
    if(tl) tl.textContent=new Date().toLocaleTimeString('ko-KR',Object.assign({timeZone:C.timezone||'Asia/Tokyo'},o));
    if(th) th.textContent=new Date().toLocaleTimeString('ko-KR',Object.assign({timeZone:'Asia/Seoul'},o)); }
  clock(); setInterval(clock,30000);

  // 함께 쓴 돈 (분류·원화·날짜별)
  var rid=function(){return Date.now().toString(36)+Math.random().toString(36).slice(2,6)};
  var EK='tp-exp-'+slug, XK='tp-exdel-'+slug, ex=LS.get(EK,[]), names=(C.travelers||[]).map(function(x){return x.name});
  var exf=document.querySelector('.exf'), exl=document.querySelector('.exlist'), exs=document.querySelector('.exsum'), exc=document.querySelector('.excat'), exMini=document.querySelector('.ex-mini');
  var krw=function(v){ return rate&&cur.symbol?' <small>₩'+fmt(v*rate)+'</small>':''; };
  if(ex.some(function(x){return !x.id})){ ex.forEach(function(x){if(!x.id) x.id=rid();}); LS.set(EK,ex); }
  // 공금: 커플통장·트래블카드(원)와 현금(현지 돈) 두 지갑. 넣은 돈에서 '공금 카드/현금'으로 낸 지출을 뺀다
  var POOLK='tp-pool-'+slug, pool=LS.get(POOLK,{card:0,cash:0}), editing={}, POOL={'공금카드':'card','공금현금':'cash'};
  var isPool=function(w){ return Object.hasOwn(POOL,w); }, whoName=function(w){ return w==='공금카드'?'공금 카드':w==='공금현금'?'공금 현금':w; };
  var toKrw=function(v){ return cur.symbol&&cur.symbol!=='₩'?(rate?v*rate:0):v; };
  function paymentRate(){ return !cur.symbol||cur.symbol==='₩'?1:(rate>0?rate:undefined); }
  function renderPool(){
    var s0=cur.symbol||'₩', local=s0!=='₩', sp={card:0,cash:0}, cardKrw=0;
    ex.forEach(function(x){ var k=isPool(x.who)?POOL[x.who]:null; if(k) sp[k]+=x.amt;
      if(k==='card') cardKrw+=Number.isFinite(x.fx)?Math.round(x.amt*x.fx):toKrw(x.amt); });
    var W=[{k:'card',name:'커플통장·트래블카드',unit:'₩',put:pool.card||0,used:cardKrw,usedL:sp.card},{k:'cash',name:'현금'+(local?' ('+(cur.name||s0)+')':''),unit:s0,put:pool.cash||0,used:sp.cash,usedL:sp.cash}];
    var allPut=(pool.card||0)+toKrw(pool.cash||0), allLeft=allPut-cardKrw-toKrw(sp.cash);
    var need=C.need&&rate&&local?[C.need[0]*rate,C.need[1]*rate]:(C.need&&!local?C.need:null);
    var h='<div class="pool-h"><h3>공금</h3><span>'+(allPut?(allLeft<0?'모자람 <b>₩'+fmt(-allLeft):'남은 돈 <b>₩'+fmt(allLeft)):'쓴 돈 <b>₩'+fmt(cardKrw+toKrw(sp.cash)))+'</b></span></div><div class="pool-w">'+W.map(function(w){ var left=w.put-w.used, pct=w.put?Math.min(100,Math.max(0,w.used/w.put*100)):0;
      var ed=editing[w.k]||!w.put, val=ed?'<label class="pw-in"><span>넣은 돈 '+w.unit+'</span><input type="number" inputmode="numeric" min="0" step="1000" enterkeyhint="done" data-pool-in="'+w.k+'" value="'+(w.put||'')+'" placeholder="0" aria-label="'+w.name+' 넣은 돈"></label><button type="button" class="btn primary pw-save" data-pool-save="'+w.k+'">저장</button>'
        :'<span class="pw-amt"><small>넣은 돈</small><b>'+w.unit+fmt(w.put)+'</b><em>✓ 저장됨</em></span><button type="button" class="btn pw-edit" data-pool-edit="'+w.k+'">수정</button>';
      return '<div class="pw pw-'+w.k+(left<0&&w.put?' over':'')+'"><div class="pw-t"><b>'+w.name+'</b><div class="pw-v">'+val+'</div></div>'
        +'<div class="pw-bar"><i style="width:'+pct.toFixed(1)+'%"></i></div>'
        +'<div class="pw-n"><span>쓴 돈 '+(w.k==='card'&&local?s0+fmt(w.usedL)+' ≈ ₩'+fmt(w.used):w.unit+fmt(w.used))+'</span><b>'+(!w.put?'넣은 돈을 적으면 남은 돈이 보여요':(left<0?'모자람 ':'남음 ')+w.unit+fmt(Math.abs(left)))+'</b></div></div>'; }).join('')+'</div>';
    if(need) h+='<p class="pool-need">총 필요 예산(식비·입장료) ₩'+fmt(need[0])+'~'+fmt(need[1])+' · 공금 '+(allPut?(allPut>=need[1]?'넉넉해요':allPut>=need[0]?'예상 범위 안이에요':'₩'+fmt(need[0]-allPut)+' 더 있으면 최소 예산이에요'):'금액을 넣으면 비교해 드려요')+'</p>';
    h+='<p class="pool-foot">함께 쓴 돈에서 \'공금 카드\'나 \'공금 현금\'으로 적으면 여기서 빠져요.'+(local?' 카드 잔액에는 기록할 때의 환율을 적용해요. 환율이 없는 예전 기록은 현재 환율로 추정해요.':'')+' 이 휴대폰에 저장돼요.</p>';
    document.querySelectorAll('[data-pool]').forEach(function(box){ var fo=box.contains(document.activeElement)?document.activeElement.dataset.poolIn:null; box.innerHTML=h; if(fo){ var i=box.querySelector('[data-pool-in="'+fo+'"]'); if(i){ i.focus(); var v=i.value; i.value=''; i.value=v; } } });
  }
  // 넣은 돈: 저장 버튼·완료·입력 칸 벗어나기에 저장되고, 치는 중에도 바로 기기에 써 둔다. 저장되면 금액과 '수정' 버튼만 보인다
  function poolPut(k,v,done){ var amount=Number(v); if(!Number.isFinite(amount)||amount<0) return false; var next=Object.assign({},pool); next[k]=amount; next[k+'T']=Date.now(); if(!LS.set(POOLK,next)) return false; pool=next; if(done){ editing[k]=false; renderPool(); } return true; }
  document.addEventListener('input',function(ev){ var i=ev.target.closest('[data-pool-in]'); if(i) poolPut(i.dataset.poolIn,i.value,false); });
  document.addEventListener('change',function(ev){ var i=ev.target.closest('[data-pool-in]'); if(i) poolPut(i.dataset.poolIn,i.value,!!(+i.value)); });
  document.addEventListener('keydown',function(ev){ var i=ev.target.closest('[data-pool-in]'); if(i&&ev.key==='Enter'){ ev.preventDefault(); poolPut(i.dataset.poolIn,i.value,true); } });
  document.addEventListener('click',function(ev){ var sv=ev.target.closest('[data-pool-save]'); if(sv){ var box=sv.closest('.pw'), i=box&&box.querySelector('[data-pool-in]'); if(i&&poolPut(sv.dataset.poolSave,i.value,true)) say('공금을 저장했어요. 수정하기 전까지 이 휴대폰에 남아요.'); return; }
    var e=ev.target.closest('[data-pool-edit]'); if(e){ var k=e.dataset.poolEdit; editing[k]=true; renderPool(); var box=ev.target.closest('[data-pool]'); var ni=box&&box.querySelector('[data-pool-in="'+k+'"]'); if(ni){ ni.focus(); ni.select&&ni.select(); } } });
  window.addEventListener('storage',function(ev){ if(ev.key===POOLK){ pool=LS.get(POOLK,pool); renderPool(); } if(ev.key===EK){ex=LS.get(EK,ex);renderEx();} });
  function renderSpend(){
    var s=tpSpendSummary(ex,names),unit=cur.symbol||'₩', scale=/^(₩|¥|￥)$/.test(unit)?1:100;
    var money=function(v){return esc(unit)+Number(v).toLocaleString('ko-KR',{maximumFractionDigits:scale===1?0:2});};
    var range=function(a,b){return money(a)+(a===b?'':' ~ '+money(b));};
    var comparable=C.need&&C.need.length===2&&(!C.budget_unit||C.budget_unit===unit), hi=comparable?C.need[1]:null, lo=comparable?C.need[0]:null;
    var pct=hi>0?s.total/hi*100:null, over=hi!==null&&s.total>hi;
    var h='<div class="spend-head"><div><h3>지출 현황</h3><small>기록 '+s.count+'건 · '+esc(unit)+' 기준</small></div><b>'+money(s.total)+'</b></div>';
    if(!s.count) h+='<p class="spend-note">아직 적은 지출이 없어요. 적기 시작하면 정산과 날짜별·분류별 합계가 여기에 보여요.</p>';
    else h+='<div class="spend-tiles"><div><small>공금 결제</small><b>'+money(s.pool)+'</b></div><div><small>개인 대납</small><b>'+money(s.advanced)+'</b></div><div><small>1인 평균 (전체)</small><b>'+(names.length?money(s.total/names.length):'인원 미상')+'</b></div></div>';
    if(s.unknown)h+='<p class="spend-note">결제자 미상 '+money(s.unknown)+' · 정산 전 확인 필요</p>';
    if(comparable){
      h+='<div class="spend-progress"><div class="spend-line"><span>계획 비용 범위 (전체 인원)</span><b>'+range(lo,hi)+'</b></div>';
      if(pct!==null)h+='<div class="spend-track" role="meter" aria-label="계획 상한 대비 전체 지출" aria-valuemin="0" aria-valuemax="'+Math.max(100,Math.round(pct))+'" aria-valuenow="'+Math.round(pct)+'"><i style="width:'+Math.min(100,Math.max(0,pct)).toFixed(1)+'%"></i></div>';
      h+='<div class="spend-line"><span>'+(over?'계획 상한보다 많음':'계획 상한과 차이')+'</span><b>'+money(Math.abs(hi-s.total))+(pct===null?'':' · '+Math.round(pct)+'% 사용')+'</b></div><p class="spend-note">계획 비용에는 일부 항목만 포함될 수 있어요. 전체 기록과 비교한 참고치이며, 남은 여행 총예산을 의미하지 않아요.</p></div>';
    }else h+='<p class="spend-note">비교 가능한 계획 비용이 없어요. 실제 기록만 표시해요.</p>';
    var rows=(C.days||[]).map(function(d,i){var dt=d.date.split('-'),key=Number(dt[1])+'/'+Number(dt[2]),v=s.byDay[key]||0,b=(C.budget||[])[i];return {key:key,v:v,b:comparable&&b?b.map(function(n){return n*names.length;}):null};});
    var known=new Set(rows.map(function(r){return r.key;}));
    Object.keys(s.byDay).filter(function(k){return !known.has(k);}).sort().forEach(function(k){rows.push({key:k,v:s.byDay[k],b:null});});
    // 날짜별 기록은 접어 두고, 다시 그려도 펼친 상태를 지킨다
    var fold=document.querySelector('[data-spend-dashboard] .spend-fold'), foldOpen=!!(fold&&fold.open);
    h+='<details class="spend-fold"'+(foldOpen?' open':'')+'><summary>'+(s.count?'날짜별 기록':'날짜별 계획')+'</summary><div class="spend-days">'+rows.map(function(r){return '<div><div class="spend-line"><span>'+esc(r.key)+'</span><b>'+money(r.v)+'</b></div><small>'+(r.b?'계획 '+range(r.b[0],r.b[1])+(r.v>r.b[1]?' · 상한 초과':''):'계획 범위 없음')+'</small><div class="spend-track"><i style="width:'+(s.total?Math.min(100,r.v/s.total*100):0).toFixed(1)+'%"></i></div></div>';}).join('')+'</div></details>';
    if(s.count){
    var cats=Object.keys(s.byCat).sort(function(a,b){return s.byCat[b]-s.byCat[a];});
    h+='<h4>지출 분류</h4>'+(cats.length?'<div class="spend-days">'+cats.map(function(c){var v=s.byCat[c];return '<div><div class="spend-line"><span>'+esc(c)+'</span><b>'+money(v)+' · '+Math.round(v/s.total*100)+'%</b></div><div class="spend-track"><i style="width:'+(v/s.total*100).toFixed(1)+'%"></i></div></div>';}).join('')+'</div>':'<p class="spend-note">아직 기록이 없어요.</p>');
    h+='<h4>공동 비용 정산</h4><div class="spend-days">'+names.map(function(n){return '<div class="spend-line"><span>'+esc(n)+' 대납</span><b>'+money(s.paid[n])+'</b></div>';}).join('')+'</div>';
    var transfers=tpEqualSettlement(s,names,scale);
    h+='<div class="spend-settlement">'+(transfers===null?'결제자 및 인원을 확인하세요.':transfers.length?transfers.map(function(t){return '<div class="spend-line"><span>'+esc(t.from)+' → '+esc(t.to)+'</span><b>'+money(t.amount)+'</b></div>';}).join(''):'추가로 나눌 개인 대납금이 없어요.')+'</div><p class="spend-note">개인 대납분만 인원수로 균등 분담합니다. 공금 출자금·개인 소비·환불·이미 송금한 금액은 포함하지 않아요. 해외 원화 환산은 현재 조회 또는 기본 환율의 참고치예요.</p>';
    }
    if(s.count&&unit!=='₩'&&rate>0)h+='<p class="spend-note">전체 지출 원화 참고액 약 ₩'+fmt(s.total*rate)+'</p>';
    document.querySelectorAll('[data-spend-dashboard]').forEach(function(box){box.innerHTML=h;box.hidden=false;});
  }
  function renderEx(){
    renderPool();
    renderSpend();
    if(!exl) return; var s0=cur.symbol||'₩', tot=0, ptot=0, paid=Object.create(null), byCat=Object.create(null), byDay=Object.create(null); names.forEach(function(n){paid[n]=0});
    ex.forEach(function(x){ tot+=x.amt; if(isPool(x.who)) ptot+=x.amt; else paid[x.who]=(paid[x.who]||0)+x.amt; byCat[x.cat||'기타']=(byCat[x.cat||'기타']||0)+x.amt; byDay[x.date]=(byDay[x.date]||0)+x.amt; });
    var day=null, rows=[];
    var groups=new Map();ex.forEach(function(x,i){if(!groups.has(x.date))groups.set(x.date,[]);groups.get(x.date).push([x,i]);});
    Array.from(groups.values()).reverse().flatMap(function(g){return g.reverse();}).forEach(function(p){ var x=p[0];
      if(x.date!==day){ day=x.date; rows.push('<li class="exday"><span>'+esc(day)+'</span><b>'+s0+fmt(byDay[day])+'</b></li>'); }
      rows.push('<li'+(exf&&exf.dataset.edit===x.id?' class="editing"':'')+'><span class="w" role="button" tabindex="0" data-edit="'+esc(x.id)+'" aria-label="고치기">'+x.what.replace(/</g,'&lt;')+'<small>' +esc(x.cat||'기타')+' · '+esc(whoName(x.who))+(x.tf?' · 면세':'')+'</small></span><b>'+s0+fmt(x.amt)+'</b><button type="button" class="del" data-del="'+p[1]+'" aria-label="삭제">✕</button></li>'); });
    exl.innerHTML=rows.join('');
    var share=names.length?tot/names.length:0, ss=tpSpendSummary(ex,names), scale=/^(₩|¥|￥)$/.test(s0)?1:100, moves=tpEqualSettlement(ss,names,scale);
    var line=moves===null?'결제자 확인 필요':moves.length?moves.map(function(m){return esc(m.from)+' → '+esc(m.to)+' <b>'+esc(s0)+m.amount.toLocaleString('ko-KR',{maximumFractionDigits:scale===1?0:2})+'</b>';}).join(' · '):'추가 대납 정산 없음';
    exs.innerHTML=ex.length?'<div><small>총 지출</small><b>'+s0+fmt(tot)+'</b>'+krw(tot)+'</div><div><small>1인당</small><b>'+s0+fmt(share)+'</b>'+krw(share)+'</div><div class="settle"><small>개인 대납 정산'+(ptot?' (공금 '+s0+fmt(ptot)+' 제외)':'')+'</small><span>'+line+'</span></div>':'<p class="lead" style="margin:0">아직 기록이 없어요. 위에 쓴 돈을 적어 보세요.</p>';
    var cs=Object.keys(byCat).sort(function(x,y){return byCat[y]-byCat[x]});
    exc.innerHTML=cs.length?'<div class="catbar">'+cs.map(function(c,i){return '<i style="flex:'+byCat[c]+'" class="cb'+i+'"></i>'}).join('')+'</div><div class="catleg">'+cs.map(function(c,i){return '<span><i class="cb'+i+'"></i>'+esc(c)+' '+s0+fmt(byCat[c])+'</span>'}).join('')+'</div>':'';
    var tfs=ex.filter(function(x){return x.tf}), tft=0; tfs.forEach(function(x){tft+=x.amt});
    var tfBox=document.querySelector('.extf'); if(tfBox) tfBox.innerHTML=tfs.length?'<h4>면세로 산 것 '+tfs.length+'건</h4><ul>'+tfs.map(function(x){return '<li><span>'+esc(x.date)+' '+x.what.replace(/</g,'&lt;')+'</span><b>'+s0+fmt(x.amt)+'</b></li>'}).join('')+'</ul><p>합계 <b>'+s0+fmt(tft)+'</b> · 돌려받을 소비세 많아야 '+s0+fmt(tft/11)+'. 출국 날 체크인 전에 세관 확인을 받아야 돌려받아요. 가게별 기준은 <button type="button" class="linkbtn" data-open="tool-tf">면세 환급</button>에서 확인해요.</p>':'';
    if(exMini) exMini.textContent=ex.length?'총 '+s0+fmt(tot):'기록하고 나눠요';
  }
  if(exf){
    var dateSelect=exf.querySelector('[name="expense-date"]');
    function dateKey(d){return (d.getMonth()+1)+'/'+d.getDate();}
    function populateExpenseDate(chosen){
      if(!dateSelect)return;
      var today=dateKey(localNow()), keys=(C.days||[]).map(function(d){var p=d.date.split('-');return Number(p[1])+'/'+Number(p[2]);});
      keys=Array.from(new Set(keys.concat(today,ex.map(function(x){return x.date;}),chosen||[]).filter(Boolean)));
      dateSelect.replaceChildren();keys.forEach(function(k){dateSelect.add(new Option(k+(k===today?' · 오늘':''),k));});dateSelect.value=chosen&&keys.includes(chosen)?chosen:today;
    }
    populateExpenseDate();
    exf.addEventListener('click',function(ev){ var tfb=ev.target.closest('.exf-tf'); if(tfb) tfb.setAttribute('aria-pressed',tfb.getAttribute('aria-pressed')!=='true');
      var b=ev.target.closest('[data-payer]'); if(b) exf.querySelectorAll('[data-payer]').forEach(function(x){x.setAttribute('aria-pressed',x===b)});
      var c=ev.target.closest('[data-cat]'); if(c) exf.querySelectorAll('[data-cat]').forEach(function(x){x.setAttribute('aria-pressed',x===c)}); });
    // 기록 고치기: 목록에서 항목을 누르면 위 입력칸에 불러와 '수정'으로 바꾼다. 고친 시각(e)이 늦은 쪽이 '일행과 공유'로 합칠 때 이긴다
    var exBtn=exf.querySelector('button[type=submit]'), exHint=document.createElement('p'); exHint.className='ex-editing'; exHint.hidden=true;
    exHint.innerHTML='<span>기록을 고치는 중이에요</span><button type="button" class="btn" data-exc>취소</button>'; exf.appendChild(exHint);
    function exMode(id){ if(id) exf.dataset.edit=id; else delete exf.dataset.edit; exBtn.textContent=id?'수정':'추가'; exHint.hidden=!id; renderEx(); }
    exHint.querySelector('[data-exc]').addEventListener('click',function(){ exf.querySelector('[name=what]').value=''; exf.querySelector('[name=amt]').value=''; exMode(null); });
    function exLoad(id){ var x=ex.filter(function(y){return y.id===id})[0]; if(!x) return;
      exf.querySelector('[name=what]').value=x.what; exf.querySelector('[name=amt]').value=x.amt; populateExpenseDate(x.date);
      exf.querySelectorAll('[data-payer]').forEach(function(b){b.setAttribute('aria-pressed',b.dataset.payer===x.who)});
      exf.querySelectorAll('[data-cat]').forEach(function(b){b.setAttribute('aria-pressed',b.dataset.cat===(x.cat||'기타'))});
      var tfb=exf.querySelector('.exf-tf'); if(tfb) tfb.setAttribute('aria-pressed',!!x.tf);
      exMode(id); exf.scrollIntoView({block:'nearest'}); exf.querySelector('[name=amt]').focus(); }
    exl.addEventListener('click',function(ev){ var w=ev.target.closest('[data-edit]'); if(w) exLoad(w.dataset.edit); });
    exl.addEventListener('keydown',function(ev){ var w=ev.target.closest('[data-edit]'); if(w&&(ev.key==='Enter'||ev.key===' ')){ ev.preventDefault(); exLoad(w.dataset.edit); } });
    exf.addEventListener('submit',function(ev){ ev.preventDefault(); var f=new FormData(exf), who=exf.querySelector('[data-payer][aria-pressed="true"]'), cat=exf.querySelector('[data-cat][aria-pressed="true"]');
      var amt=parseFloat(f.get('amt')); if(!Number.isFinite(amt)||amt<=0) return;
      if(exf.dataset.edit){ var y=ex.find(function(z){return z.id===exf.dataset.edit});
        var original=y&&Object.assign({},y);
        if(y){ var tfe=exf.querySelector('.exf-tf'); y.what=String(f.get('what')).slice(0,40); y.amt=amt; y.date=dateSelect&&dateSelect.value?dateSelect.value:y.date; y.who=who?who.dataset.payer:y.who; y.cat=cat?cat.dataset.cat:y.cat; y.tf=(tfe&&tfe.getAttribute('aria-pressed')==='true')||undefined; if(y.who==='공금카드'&&!Number.isFinite(y.fx)) y.fx=paymentRate(); y.e=Date.now(); if(tfe) tfe.setAttribute('aria-pressed','false'); }
        if(!LS.set(EK,ex)){ if(y) Object.assign(y,original,{fx:original.fx}); return; } exf.querySelector('[name=what]').value=''; exf.querySelector('[name=amt]').value=''; exMode(null); nowMode(); return; }
      var d=localNow(); var tfb=exf.querySelector('.exf-tf'), tf=tfb&&tfb.getAttribute('aria-pressed')==='true'; if(tfb) tfb.setAttribute('aria-pressed','false');
      ex.push({id:rid(),t:Date.now(),fx:(!who||who.dataset.payer==='공금카드')?paymentRate():undefined,tf:tf||undefined,what:String(f.get('what')).slice(0,40),amt:amt,who:who?who.dataset.payer:'공금카드',cat:cat?cat.dataset.cat:'기타',date:dateSelect&&dateSelect.value?dateSelect.value:dateKey(d)});
      if(!LS.set(EK,ex)){ ex.pop(); return; } exf.querySelector('[name=what]').value=''; exf.querySelector('[name=amt]').value=''; renderEx(); nowMode(); });
    exl.addEventListener('click',function(ev){
      var b=ev.target.closest('[data-del]'); if(!b) return;
      var index=+b.dataset.del, gone=ex[index]; if(!gone) return;
      var next=ex.filter(function(x,i){return i!==index}), writes={};
      writes[EK]=JSON.stringify(next); writes[XK]=JSON.stringify(LS.get(XK,[]).concat(gone.id));
      if(!commitRecords(writes)) return;
      ex=next;
      if(exf.dataset.edit===gone.id){ exf.querySelector('[name=what]').value=''; exf.querySelector('[name=amt]').value=''; exMode(null); }
      renderEx(); nowMode();
      // Lucian #470 되돌리기: 지운 지출은 몇 초 동안 '실행 취소'로 원래 자리에 되돌린다.
      TPNotify('‘'+gone.what+'’ 지출을 지웠어요',6000,{label:'실행 취소',run:function(){
        if(ex.some(function(x){return x.id===gone.id})) return;
        var back=ex.slice(), at=Math.min(index,back.length); back.splice(at,0,gone);
        var w={}; w[EK]=JSON.stringify(back); w[XK]=JSON.stringify(LS.get(XK,[]).filter(function(id){return id!==gone.id}));
        if(!commitRecords(w)) return; ex=back; renderEx(); nowMode(); TPNotify('지출을 되돌렸어요');
        var again=exl.querySelector('[data-edit="'+gone.id.replace(/"/g,'')+'"]'); if(again) again.focus();
      }});
    });
    renderEx();
  }

  // 일본어 회화: 분류 탭, 크게 보여주기
  // 찾기 칸(한국어·현지어·발음 어디든), ★ 자주 쓰는 말(모든 여행 공용 tp-phfav, 이 휴대폰에만)
  var ph=document.getElementById('tool-ph');
  if(ph){
    var FK='tp-phfav', fav=LS.get(FK,[]), pq=ph.querySelector('.ph-q'), pe=ph.querySelector('.ph-empty'), pf=ph.querySelector('.ph-fav'), pcat=null;
    var phLis=[].slice.call(ph.querySelectorAll('ul.phr:not(.ph-fav) li[data-ph]'));
    var norm=function(x){ return String(x||'').toLowerCase().replace(/[\s?？!！.。、,／/~·()（）]/g,''); };
    phLis.forEach(function(li){ li._k=norm(li.textContent); });
    function paintStars(){ ph.querySelectorAll('[data-star]').forEach(function(b){ var on=fav.indexOf(b.closest('li').dataset.ph)>=0; b.setAttribute('aria-pressed',on); b.textContent=on?'★':'☆'; }); }
    function showCat(c){ pcat=c; ph.querySelectorAll('.ph-tabs [data-cat]').forEach(function(x){x.setAttribute('aria-selected',x.dataset.cat===String(c))});
      if(c==='fav'){ var seen={}; pf.innerHTML=fav.map(function(j){ var li=phLis.filter(function(l){return l.dataset.ph===j})[0]; if(!li||seen[j]) return ''; seen[j]=1; return li.outerHTML; }).join(''); }
      ph.querySelectorAll('ul.phr').forEach(function(u){ u.hidden=u.dataset.cat!==String(c); u.querySelectorAll('li').forEach(function(li){ li.hidden=false; }); });
      pe.hidden=!(c==='fav'&&!pf.children.length); pe.textContent='☆을 누르면 여기 모여요. 자주 쓰는 말을 모아 두면 현지에서 바로 찾아요.'; paintStars(); }
    function search(){ var k=norm(pq.value); if(!k){ ph.classList.remove('searching'); showCat(pcat===null?0:pcat); return; }
      ph.classList.add('searching'); var n=0;
      ph.querySelectorAll('ul.phr').forEach(function(u){ if(u.classList.contains('ph-fav')){ u.hidden=true; return; } var any=false;
        u.querySelectorAll('li[data-ph]').forEach(function(li){ var hit=li._k.indexOf(k)>=0; li.hidden=!hit; if(hit){ any=true; n++; } }); u.hidden=!any; });
      pe.hidden=!!n; pe.textContent='"'+pq.value+'"이(가) 들어간 문장이 없어요. 더 짧게 찾아보세요.'; }
    ph.addEventListener('click',function(ev){
      var st=ev.target.closest('[data-star]'); if(st){ var j=st.closest('li').dataset.ph, i=fav.indexOf(j); if(i>=0) fav.splice(i,1); else fav.unshift(j); LS.set(FK,fav.slice(0,80)); paintStars(); if(pcat==='fav'&&!pq.value) showCat('fav'); return; }
      var t=ev.target.closest('[data-cat]'); if(!t||!t.closest('.seg')) return; if(pq&&pq.value){ pq.value=''; ph.classList.remove('searching'); } showCat(t.dataset.cat==='fav'?'fav':+t.dataset.cat); });
    if(pq) pq.addEventListener('input',search);
    showCat(fav.length?'fav':0);
  }
  var big=document.querySelector('.bigshow');
  document.addEventListener('click',function(ev){ var b=ev.target.closest('[data-big]'); if(b&&big){ big.querySelector('b').textContent=b.dataset.big; big.querySelector('small').textContent=b.dataset.bigko; if(big.showModal) big.showModal(); return; }
    if(big&&big.open&&ev.target.closest('.bigshow')) big.close(); });

  // 캐리어 짐
  var BK='tp-bag-'+slug, bag=LS.get(BK,{c:{},mine:[]}), bf='all';
  var bagRoot=document.getElementById('tool-bag'), bagMini=document.querySelector('.bag-mini');
  function bagItems(){ return bagRoot?bagRoot.querySelectorAll('li[data-bag]'):[]; }
  function renderBag(){
    if(!bagRoot) return;
    var mine=bagRoot.querySelector('.bag-mine');
    mine.innerHTML=bag.mine.length?'<h4>직접 추가</h4><ul class="bag" role="group" aria-label="직접 추가한 짐">'+bag.mine.map(function(x,i){ return '<li data-bag="m-'+x.id+'" data-where="'+x.wh+'"><span class="ck" role="checkbox" tabindex="0" aria-checked="false"><span class="box"></span><span class="nm">'+x.it.replace(/</g,'&lt;')+'</span><span class="wh '+(x.wh==='기내'?'cab':'chk')+'">'+x.wh+'</span></span><button type="button" class="del" data-bdel="'+i+'" aria-label="삭제">✕</button></li>'; }).join('')+'</ul>':'';
    var all=bagItems(), n=0;
    all.forEach(function(li){ var on=!!bag.c[li.dataset.bag]; (li.querySelector('.ck')||li).setAttribute('aria-checked',on); li.classList.toggle('done',on); if(on) n++;
      li.hidden=(bf==='left'&&on)||(bf!=='all'&&bf!=='left'&&li.dataset.where!==bf); });
    bagRoot.querySelectorAll('.bag-cat').forEach(function(c){ c.hidden=![].some.call(c.querySelectorAll('li'),function(li){return !li.hidden}); });
    var pct=all.length?Math.round(n/all.length*100):0;
    bagRoot.querySelector('.ring .fg').style.strokeDasharray=pct+' 100';
    bagRoot.querySelector('.bag-pct').textContent=pct+'%';
    if(bagMini) bagMini.textContent=n+' / '+all.length+' 챙김';
  }
  if(bagRoot){
    bagRoot.addEventListener('click',function(ev){
      var d=ev.target.closest('[data-bdel]'); if(d){ var at=+d.dataset.bdel, it=bag.mine.splice(at,1)[0], was=it&&bag.c['m-'+it.id]; if(it) delete bag.c['m-'+it.id]; LS.set(BK,bag); renderBag();
        // Lucian #470: 지운 짐은 몇 초 동안 되돌릴 수 있다.
        if(it) TPNotify('‘'+it.it+'’을(를) 지웠어요',6000,{label:'실행 취소',run:function(){ bag.mine.splice(Math.min(at,bag.mine.length),0,it); if(was) bag.c['m-'+it.id]=was; LS.set(BK,bag); renderBag(); nowMode(); }}); return; }
      var f=ev.target.closest('[data-bf]'); if(f){ bf=f.dataset.bf; bagRoot.querySelectorAll('[data-bf]').forEach(function(x){x.setAttribute('aria-pressed',x===f)}); renderBag(); return; }
      if(ev.target.closest('.bag-reset')){ bag.c={}; LS.set(BK,bag); renderBag(); return; }
      var li=ev.target.closest('li[data-bag]'); if(li){ bag.c[li.dataset.bag]=!bag.c[li.dataset.bag]; LS.set(BK,bag); renderBag(); nowMode(); } });
    bagRoot.addEventListener('keydown',function(ev){ var li=ev.target.matches('[role=checkbox]')&&ev.target.closest('li[data-bag]'); if(li&&(ev.key===' '||ev.key==='Enter')){ ev.preventDefault(); li.click(); } });
    bagRoot.querySelector('.bag-add').addEventListener('submit',function(ev){ ev.preventDefault(); var f=new FormData(ev.target);
      bag.mine.push({id:Date.now().toString(36),it:String(f.get('it')).slice(0,40),wh:f.get('wh')}); LS.set(BK,bag); ev.target.reset(); renderBag(); });
    renderBag();
  }

  // 준비물 체크 (이 휴대폰에 저장)
  var CK='tp-ck-'+slug, ck=LS.get(CK,{}), lis=document.querySelectorAll('ul.todo li[data-ck]'), pkMini=document.querySelector('.pk-mini');
  function renderCk(){ var n=0; lis.forEach(function(li){ var on=!!ck[li.dataset.ck]; li.setAttribute('aria-checked',on); li.classList.toggle('done',on); if(on) n++; });
    if(pkMini) pkMini.textContent=n+' / '+lis.length+' 완료'; }
  // 예약 알림과 같은 항목(data-dlid)은 '했어요'와 한 몸: 어느 쪽을 눌러도 둘 다 바뀐다 (planner/deadlines.js)
  var DLK='tp-dl-'+slug;
  var CTK='tp-check-time-'+slug, checkTime=LS.get(CTK,{ck:{},dl:{}});
  function markCheck(group,id){ checkTime[group][id]=Date.now(); LS.set(CTK,checkTime); }
  function dlSet(id,on){ var v=LS.get(DLK,{}); v[id]=on; LS.set(DLK,v); document.dispatchEvent(new CustomEvent('tp-dl')); }
  (function(){ var v=LS.get(DLK,{}), ch=false; lis.forEach(function(li){ var id=li.dataset.dlid; if(!id) return; var on=Object.hasOwn(v,id)?!!v[id]:!!ck[li.dataset.ck];
    if(on!==!!ck[li.dataset.ck]){ ck[li.dataset.ck]=on; ch=true; } if(on&&!v[id]) dlSet(id,true); }); if(ch) LS.set(CK,ck); })();
  document.addEventListener('tp-dl-set',function(ev){ markCheck('dl',ev.detail.id); lis.forEach(function(li){ if(li.dataset.dlid===ev.detail.id){ ck[li.dataset.ck]=ev.detail.on; markCheck('ck',li.dataset.ck); LS.set(CK,ck); renderCk(); nowMode(); } }); });
  lis.forEach(function(li){ var t=function(){ ck[li.dataset.ck]=!ck[li.dataset.ck]; markCheck('ck',li.dataset.ck); LS.set(CK,ck); if(li.dataset.dlid){ markCheck('dl',li.dataset.dlid); dlSet(li.dataset.dlid,ck[li.dataset.ck]); } renderCk(); nowMode(); };
    li.addEventListener('click',t); li.addEventListener('keydown',function(e){ if(e.key===' '||e.key==='Enter'){e.preventDefault();t();} }); });
  renderCk();

  // 브리핑 카드: 출발 전(30일 안) · 여행 중(오늘·지금·다음·내일) — 여행자가 그날 꼭 알아야 할 것만
  var nc=document.querySelector('.nowcard');
  var tm=function(s){ var m=(s||'').match(/(\d{1,2}):(\d{2})/); return m?(+m[1])*60+(+m[2]):null; };
  // '오전'·'점심 뒤'처럼 시각이 없는 줄은 앞뒤 시각 사이에서 어림한다 (버스투어 날 하루 종일 '집합'이 지금으로 뜨던 것)
  var WORDS=[[/점심\s*(?:뒤|후|먹고)/,810],[/아침/,480],[/오전/,540],[/점심|정오/,720],[/오후/,840],[/저녁/,1080],[/밤/,1200]];
  function starts(bl){
    var out=bl.map(function(b){ return tm(b.time); }), i=0;
    while(i<bl.length){
      if(out[i]!==null){ i++; continue; }
      var j=i; while(j<bl.length&&tm(bl[j].time)===null) j++;
      var end=i?String(bl[i-1].time).match(/[–~-]\s*(\d{1,2}:\d{2})/):null, lo=i?(end?tm(end[1]):out[i-1]):0, hi=j<bl.length?out[j]:1440;
      for(var k=i;k<j;k++){
        var w=WORDS.filter(function(x){ return x[0].test(bl[k].time||''); })[0]; if(!w) continue;
        var same=k; while(same+1<j&&bl[same+1].time===bl[k].time) same++; // '오후'가 두 줄이면 다음 시각까지 나눈다
        var s=Math.min(Math.max(w[1],lo),hi), nextW=same+1<j?WORDS.filter(function(x){ return x[0].test(bl[same+1].time||''); })[0]:null;
        var e=Math.max(s,Math.min(nextW?nextW[1]:hi,hi)), n=same-k+1;
        for(var q=0;q<n;q++) out[k+q]=Math.round(s+(e-s)*q/n);
        lo=out[same]; k=same;
      }
      i=j;
    }
    return out;
  }
  var ymd=function(d){ return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); };
  var hm=function(m){ return (m>=60?Math.floor(m/60)+'시간 ':'')+(m%60)+'분'; };
  function spentOn(d){ var k=(d.getMonth()+1)+'/'+d.getDate(), t=0; ex.forEach(function(x){ if(x.date===k) t+=x.amt; }); return t; }
  function chip(cls,txt,open){ return '<span class="bc '+cls+'"'+(open?' data-open="'+open+'" role="button" tabindex="0"':'')+'>'+txt+'</span>'; }
  // 운항 상태(지연·게이트)는 항공편 번호로 Flightradar24에서 바로 확인 (트립잇의 항공편 알림 대신)
  function fst(f){ var no=String(f.no||'').replace(/^([A-Za-z]+)0+/,'$1').toLowerCase(); return no?' · <a class="nc-fst" href="https://www.flightradar24.com/data/flights/'+encodeURIComponent(no)+'" target="_blank" rel="noopener">운항 상태 ↗</a>':''; }
  function flightFor(ds){ return (C.flights||[]).filter(function(f){return f.date===ds})[0]; }
  function nowMode(){
    if(!nc) return; var n=localNow(), ds=ymd(n), today0=new Date(ds+'T00:00:00'), st=new Date(C.start+'T00:00:00'), en=new Date(C.end+'T00:00:00');
    var mins=n.getHours()*60+n.getMinutes(), h='', sym=cur.symbol||'';
    var di=-1; (C.days||[]).forEach(function(d,i){ if(d.date===ds) di=i; });
    if(di<0 && today0<st){
      var left=Math.round((st-today0)/864e5); if(left>30){ nc.hidden=true; return; }
      var ck=document.querySelectorAll('ul.todo li[data-ck]'), ckLeft=[].filter.call(ck,function(li){return li.getAttribute('aria-checked')!=='true'}).length;
      var bagAll=bagItems().length, bagDone=[].filter.call(bagItems(),function(li){return li.classList.contains('done')}).length;
      var f=(C.flights||[])[0];
      h='<div class="nc-h"><span class="live off"></span>'+(left===1?'내일 출발해요':'출발 D-'+left+' 준비')+'</div><div class="bcs">'
        +chip(ckLeft?'warn':'ok','출발 전 확인 '+(ckLeft?ckLeft+'개 남음':'완료')).replace('<span ','<span data-goto="before" role="button" tabindex="0" ')+chip(bagDone<bagAll?'':'ok','캐리어 '+(bagAll?Math.round(bagDone/bagAll*100):0)+'%','tool-bag')+'</div>';
      if(f){ var dep=tm(f.dep); h+='<div class="nc-row static"><small>'+f.airline+' '+f.no+' · '+f.dep+' 출발</small><b>'+f.from+'공항 '+String(Math.floor((dep-120)/60)).padStart(2,'0')+':'+String((dep-120)%60).padStart(2,'0')+'까지 도착</b><span>온라인 체크인은 항공사 앱에서 미리 해 두면 빨라요'+fst(f)+(document.getElementById('tool-seat')?' · <button type="button" class="linkbtn" data-open="tool-seat">내 좌석 보기</button>':'')+'</span></div>'; }
      nc.innerHTML=h; nc.hidden=false; return;
    }
    if(di<0){ nc.hidden=true; document.dispatchEvent(new CustomEvent('tp-now',{detail:{di:-1}})); return; }
    // 현지에서 건너뛴 줄·대안으로 바꾼 줄 (이 휴대폰에 저장, planner/live.js)
    var DD=(window.TPPlanDays&&window.TPPlanDays())||C.days, PL=LS.get('tp-plan-'+slug,{s:{},w:{}}), bk=function(i){return (bl[i]&&bl[i].id)||'blk-'+(di+1)+'-'+(i+1)}, sk=function(i){return !!(PL.s||{})[bk(i)]}, sw=function(i){return (PL.w||{})[bk(i)]};
    if(nc.previousElementSibling) nc.parentNode.prepend(nc); // 여행 중에는 예약 알림보다 '지금' 카드가 먼저
    var bl=DD[di].blocks, at=starts(bl), ci=-1;
    at.forEach(function(t,i){ if(t!==null&&t<=mins) ci=i; });
    var nx=-1; for(var k=ci+1;k<bl.length;k++){ if(at[k]!==null&&!sk(k)){ nx=k; break; } }
    var row=function(i,lab,d){ if(i<0) return ''; var b=DD[d].blocks[i], w=d===di&&sw(i), al=b.alert;
      return '<button type="button" class="nc-row'+(lab==='지금'?' cur':'')+(d===di&&sk(i)?' skipped':'')+'" data-open="'+(b.id||'blk-'+(d+1)+'-'+(i+1))+'"><small>'+lab+(tm(b.time)===null?'쯤':'')+' · '+esc(b.time)+(d===di&&sk(i)?' · 건너뜀':'')+'</small><b>'+esc(w||b.place)+(w?' <i class="swp">바꿈</i>':'')+'</b><span>'+(w?esc(b.place)+' 대신':esc(b.what))+'</span>'+(al&&!w&&lab==='다음'?'<em class="nc-al">'+esc(al.by)+' 전 도착 · '+esc(al.text.replace(/\{확인 필요\}/g,''))+'</em>':'')+'</button>'; };
    var left=nx>=0&&tm(bl[nx].time)!==null?tm(bl[nx].time)-mins:null;
    h='<div class="nc-h"><span class="live"></span>여행 '+(di+1)+'일차 · 지금'+(left!==null&&left>0?'<em>다음까지 '+hm(left)+'</em>':'')+'</div>';
    var rs=bl.filter(function(b){return b.fl.indexOf('rsv')>=0&&tm(b.time)>=mins-30}), cs=bl.filter(function(b){return b.fl.indexOf('cash')>=0&&tm(b.time)>=mins-30});
    var bg=(C.budget||[])[di], sp=spentOn(n);
    h+='<div class="bcs">'+rs.map(function(b){return chip('rsv','예약 '+esc(b.time.split(/[–-]/)[0])+' '+esc(b.place.split(' ')[0]))}).join('')
      +(RAIN[ds]>=50&&C.days[di].alt?chip('rain','비 올 확률 '+RAIN[ds]+'% · 플랜 B','alt-'+(di+1)):'')
      +(cs.length?chip('cash','현금 필요 '+cs.length+'곳'):'')
      +(bg?chip(sp>bg[1]?'warn':'','오늘 '+sym+fmt(sp)+' / 예산 '+sym+fmt(bg[0])+'~'+fmt(bg[1]),'tool-ex'):'')+'</div>';
    var f=flightFor(ds); if(f&&f.dep_tz===(C.timezone||'Asia/Tokyo')&&mins<tm(f.dep)){ var fd=tm(f.dep), dl=fd-120-mins; h+='<div class="nc-row static fl"><small>'+f.airline+' '+f.no+' · '+f.dep+' 출발</small><b>'+(dl>0?'공항 도착까지 '+hm(dl):'지금 공항에 있어야 해요')+'</b><span>출발 2시간 전 도착 기준'+fst(f)+(document.getElementById('tool-seat')?' · <button type="button" class="linkbtn" data-open="tool-seat">내 좌석</button>':'')+'</span></div>'; }
    h+=row(ci,'지금',di)+row(nx,'다음',di)+(ci<0&&nx<0?'<p class="lead">오늘 남은 일정이 없어요.</p>':'');
    // 이동 중이거나 숙소로 들어가는 줄에는 대안이 필요 없다. 다음 줄, 없으면 지금 줄에서 들를 곳을 찾는다.
    var nb=[nx,ci].filter(function(i){ return i>=0&&!/^(이동|숙소)$/.test(bl[i].type||''); }).map(function(i){ return bl[i]; })[0]||null;
    if(nb&&C.near&&C.near.length) h+='<button type="button" class="nc-near" data-open="tool-near" data-area="'+esc(nb.area||'')+'"><b>줄이 길거나 문을 닫았나요?</b><span>'+(nb.area?esc(nb.area)+' 근처 ':'')+'지금 열었을 만한 대안 보기 ›</span></button>';
    if(mins>=18*60&&DD[di+1]){ var tb=DD[di+1].blocks, fi=tb.findIndex(function(b){return tm(b.time)!==null}), tr=tb.filter(function(b){return b.fl.indexOf('rsv')>=0});
      h+='<div class="nc-tmr"><small>내일 브리핑</small>'+(fi>=0?'<b>'+esc(tb[fi].time.split(/[–-]/)[0])+' '+esc(tb[fi].place)+'</b>':'')+(tr.length?'<span>예약: '+tr.map(function(b){return esc(b.time.split(/[–-]/)[0])+' '+esc(b.place)}).join(', ')+'</span>':'')+'</div>'; }
    nc.innerHTML=h; nc.hidden=false;
    document.querySelectorAll('tr.now').forEach(function(tr){tr.classList.remove('now')});
    if(ci>=0) document.querySelectorAll('tr[data-open="'+bk(ci)+'"]').forEach(function(tr){ tr.classList.add('now'); });
    var go=document.querySelector('.t-go'), tgt=nx>=0?bl[nx]:(ci>=0?bl[ci]:null), tgw=nx>=0?sw(nx):(ci>=0?sw(ci):'');
    if(go&&tgt&&tgt.place){ var replacement=(C.near||[]).find(function(x){return x.n===tgw});
      var dest=(replacement&&replacement.q)||(!tgw&&tgt.map_query)||(tgw||tgt.place.split('→').pop().trim())+' '+((C.geo||{}).city||'');
      go.href=C.map==='naver'?'https://map.naver.com/p/search/'+encodeURIComponent(dest):'https://www.google.com/maps/dir/?api=1&destination='+encodeURIComponent(dest)+'&travelmode='+encodeURIComponent(tgt.travel_mode||'transit');
      var m=go.querySelector('.go-mini'); if(m) m.textContent=tgw||tgt.place.split('→').pop().trim(); }
    document.dispatchEvent(new CustomEvent('tp-now',{detail:{di:di,ci:ci,nx:nx,mins:mins,skip:sk,swap:sw}}));
  }
  document.addEventListener('tp-plan',nowMode);
  nowMode(); setInterval(nowMode,60000);

  // 여행 기록: 다녀온 곳 체크, 별점, 한 줄 메모
  var JK='tp-log-'+slug, jr=LS.get(JK,{d:{},s:{},m:{}}), logBox=document.querySelector('.log'), logMini=document.querySelector('.log-mini');
  function saveVisit(id, visited, stars){
    var next=Object.assign({},jr,{d:Object.assign({},jr.d)});
    next.d[id]=visited;
    if(stars!==undefined){
      next.s=Object.assign({},jr.s);
      next.s[id]=stars;
    }
    if(!LS.set(JK,next))return false;
    jr=next;
    return true;
  }
  // 사진은 휴대폰 안 저장소(IndexedDB)에 줄여서 넣는다. 서버로 올라가지 않는다
  var photos=[], thumb=function(p){ return '<button type="button" class="pic" data-pid="'+p.id+'" aria-label="사진 크게 보기"><img src="'+p.url+'" alt="" loading="lazy"></button>'; };
  // Phase 9: local-photo album; Lucian #258, #369, #469 patterns.
  var album=null, albumMode='grid', albumDay='', albumPage=0, photoState='loading', photoWriting=false, photoDeleting=false;
  function albumItems(){
    return photos.filter(function(p){return !albumDay||String(p.blk).indexOf('blk-'+albumDay+'-')===0;})
      .slice().sort(function(a,b){return Number(a.t||0)-Number(b.t||0)||String(a.id).localeCompare(String(b.id));});
  }
  function albumLabel(p){
    var m=/^(?:blk|ex)-(\d+)-(\d+)$/.exec(String(p.blk)), day=m&&(C.days||[])[+m[1]-1], block=day&&((day.blocks||[]).filter(function(b){return b.id===p.blk;})[0]||(day.blocks||[])[+m[2]-1]);
    return block?m[1]+'일차 · '+block.place:'여행 사진';
  }
  function renderAlbum(){
    if(!album)return;
    var rows=albumItems(), body=album.querySelector('.album-body'), status=album.querySelector('.album-status');
    albumPage=Math.max(0,Math.min(albumPage,rows.length-1));
    album.querySelectorAll('[data-album-mode]').forEach(function(b){b.setAttribute('aria-pressed',String(b.dataset.albumMode===albumMode));});
    var book=albumMode==='book', stack=albumMode==='stack', selected=book?rows.slice(albumPage,albumPage+1):stack?rows.slice(0,3):rows;
    album.querySelector('.album-nav').hidden=!book||!rows.length;
    album.querySelector('[data-album-step="-1"]').disabled=albumPage===0;
    album.querySelector('[data-album-step="1"]').disabled=albumPage>=rows.length-1;
    status.textContent=book&&rows.length?(albumPage+1)+' / '+rows.length+'장':rows.length+'장';
    body.classList.toggle('album-book',book);body.classList.toggle('album-stack',stack&&photoState==='ready'&&rows.length>0);
    body.setAttribute('aria-busy',String(photoState==='loading'));
    if(photoState!=='ready'){
      status.textContent=photoState==='loading'?'사진 불러오는 중':'사진 조회 실패';
      album.querySelector('.album-nav').hidden=true;
      body.innerHTML=photoState==='loading'?tpLoadingMarkup(3,'photo')+'<p class="album-empty" role="status">저장된 사진을 불러오는 중입니다.</p>':'<div class="album-empty" role="status">사진 저장소를 열지 못했습니다. 저장된 사진이 없다는 뜻은 아닙니다. <button type="button" class="btn" data-album-retry>다시 불러오기</button></div>';
      return;
    }
    body.innerHTML=stack&&rows.length?'<button type="button" class="album-pile" data-album-expand aria-label="사진 '+rows.length+'장 펼치기">'+selected.map(function(p,i){return '<span class="album-polaroid" style="--pile-index:'+i+'"><img src="'+esc(p.url)+'" alt="" decoding="async"></span>';}).join('')+'<span class="album-pile-label">사진 '+rows.length+'장 펼치기 ›</span></button>':selected.length?selected.map(function(p){return '<figure class="album-photo">'+thumb(p)+'<figcaption>'+esc(albumLabel(p))+'</figcaption></figure>';}).join(''):'<p class="album-empty">이 날짜에 저장한 사진이 없습니다. 일정 상세에서 사진을 추가할 수 있어요.</p>';
    body.querySelectorAll('img').forEach(function(img){
      function loaded(){if(img.naturalWidth)img.classList.add('album-loaded');}
      if(img.complete)loaded();else img.addEventListener('load',loaded,{once:true});
    });
  }
  if(logBox){
    album=document.createElement('section');album.className='album-panel';album.setAttribute('aria-label','여행 사진 앨범');
    album.innerHTML='<h3>여행 사진 앨범</h3><p class="album-note">이 기기에 저장된 사진만 보여 줍니다.</p><div class="album-tools"><label>일차 선택<select><option value="">전체 일차</option></select></label><div class="album-modes" role="group" aria-label="앨범 보기 방식"><button type="button" class="btn" data-album-mode="grid" aria-pressed="true">모아보기</button><button type="button" class="btn" data-album-mode="stack" aria-pressed="false">사진 더미</button><button type="button" class="btn" data-album-mode="book" aria-pressed="false">한 장씩</button></div></div><div class="album-body" data-noswipe></div><div class="album-foot"><span class="album-status" role="status"></span><div class="album-nav" hidden><button class="btn" type="button" data-album-step="-1" aria-label="이전 사진">‹ 이전</button><button class="btn" type="button" data-album-step="1" aria-label="다음 사진">다음 ›</button></div></div>';
    logBox.before(album);
    var daySelect=album.querySelector('select');
    (C.days||[]).forEach(function(d,i){var opt=document.createElement('option');opt.value=String(i+1);opt.textContent=(i+1)+'일차';daySelect.appendChild(opt);});
    daySelect.addEventListener('change',function(){albumDay=daySelect.value;albumPage=0;renderAlbum();});
    var bookBody=album.querySelector('.album-body'), swipe=null, suppressUntil=0;
    function turnAlbum(step){var next=tpAlbumPage(albumPage,step,albumItems().length);if(next===albumPage)return;albumPage=next;bookBody.dataset.turn=step>0?'next':'prev';renderAlbum();}
    bookBody.addEventListener('touchstart',function(ev){if(albumMode==='book'&&photoState==='ready'&&ev.touches.length===1)swipe={x:ev.touches[0].clientX,y:ev.touches[0].clientY};else swipe=null;},{passive:true});
    bookBody.addEventListener('touchcancel',function(){swipe=null;});
    bookBody.addEventListener('touchend',function(ev){if(!swipe)return;var t=ev.changedTouches[0],dx=t.clientX-swipe.x,dy=t.clientY-swipe.y;swipe=null;if(Math.abs(dx)<48||Math.abs(dx)<Math.abs(dy)*1.5)return;suppressUntil=Date.now()+400;turnAlbum(dx<0?1:-1);},{passive:true});
    album.addEventListener('click',function(ev){
      var b=ev.target.closest('[data-album-mode]'), step=ev.target.closest('[data-album-step]');
      if(ev.target.closest('[data-album-retry]')){loadPhotos();return;}
      if(ev.target.closest('[data-album-expand]')){albumMode='grid';delete bookBody.dataset.turn;renderAlbum();album.querySelector('[data-album-mode="grid"]').focus();return;}
      if(b){albumMode=b.dataset.albumMode;delete bookBody.dataset.turn;renderAlbum();}
      else if(step){turnAlbum(Number(step.dataset.albumStep));}
    });
  }
  var idb=null, db=function(){ return idb||(idb=new Promise(function(ok,no){ if(!window.indexedDB) return no(new Error('IndexedDB unavailable'));
    var r=indexedDB.open('tp-photos',1); r.onupgradeneeded=function(){ r.result.createObjectStore('p',{keyPath:'id'}); };
    r.onsuccess=function(){var d=r.result;d.onversionchange=function(){d.close();idb=null;};ok(d);}; r.onerror=function(){no(r.error);}; }).catch(function(e){idb=null;throw e;})); };
  var tx=function(mode,fn){ return db().then(function(d){ return new Promise(function(ok,no){ var t=d.transaction('p',mode), q=fn(t.objectStore('p')); t.oncomplete=function(){ok(q&&q.result)}; t.onerror=t.onabort=no; }); }); };
  function shrink(file){ return new Promise(function(ok,no){ var img=new Image(), u=URL.createObjectURL(file);
    img.onload=function(){ var k=Math.min(1,1280/Math.max(img.width,img.height)), c=document.createElement('canvas'); c.width=Math.round(img.width*k); c.height=Math.round(img.height*k);
      c.getContext('2d').drawImage(img,0,0,c.width,c.height); URL.revokeObjectURL(u); c.toBlob(function(b){ b?ok(b):no(); },'image/jpeg',.82); };
    img.onerror=function(){URL.revokeObjectURL(u);no(new Error('Image decode failed'));}; img.src=u; }); }
  function loadPhotos(){
    if(photoWriting||photoDeleting)return;
    photoState='loading';renderAlbum();
    tx('readonly',function(s){return s.getAll()}).then(function(rows){
      var next=(rows||[]).filter(function(p){return p.trip===slug&&p.blob instanceof Blob;});
      next.forEach(function(p){p.url=URL.createObjectURL(p.blob);});photos.forEach(function(p){URL.revokeObjectURL(p.url);});photos=next;
      photoState='ready';paintJr();
    }).catch(function(){photoState='error';renderAlbum();});
  }
  loadPhotos();
  document.addEventListener('change',function(ev){ var inp=ev.target.closest('.jr-add input'); if(!inp||!inp.files.length) return; var id=inp.closest('.jr').dataset.jr, files=[].slice.call(inp.files,0,8);
    inp.value='';
    if(photoState!=='ready'||photoWriting||photoDeleting){say('사진 저장소를 먼저 불러오거나 진행 중인 작업을 마친 뒤 다시 시도해 주세요.');return;}
    photoWriting=true;
    Promise.all(files.map(function(f){return shrink(f).then(function(b){return {id:rid(),trip:slug,blk:id,blob:b,t:Date.now()};});}))
      .then(function(recs){return tx('readwrite',function(s){recs.forEach(function(rec){s.put(rec);});}).then(function(){return recs;});})
      .then(function(recs){
        recs.forEach(function(rec){rec.url=URL.createObjectURL(rec.blob);photos.push(rec);});
        var visited=jr.d[id]||saveVisit(id,true);
        paintJr();
        say(visited?'사진을 이 휴대폰에 저장했어요.':'사진은 저장했어요. 방문 기록을 저장하려면 기기 저장 공간을 확인해 주세요.');
      })
      .catch(function(){say('사진을 저장하지 못했어요. 파일과 저장 공간을 확인해 주세요.');})
      .finally(function(){photoWriting=false;}); });
  var pv=document.querySelector('.photoview'), pvId=null;
  document.addEventListener('click',async function(ev){ var b=ev.target.closest('[data-pid]');
    if(b&&pv){ ev.stopPropagation(); if(photoDeleting)return; if(album&&album.contains(b)&&Date.now()<suppressUntil)return; var p=photos.filter(function(x){return x.id===b.dataset.pid})[0]; if(!p) return; pvId=p.id; pv.querySelector('img').src=p.url; if(pv.showModal&&!pv.open) pv.showModal(); return; }
    var a=ev.target.closest('[data-pv]'); if(!a) return;
    if(a.dataset.pv==='del'&&pvId){
      if(photoDeleting||photoWriting||photoState!=='ready')return;
      var gone=pvId;
      if(!await window.TPConfirm({title:'사진 삭제',message:'이 기기의 사진을 삭제합니다. 삭제하면 되돌릴 수 없습니다.',accept:'삭제',danger:true}))return;
      if(photoDeleting||photoWriting||photoState!=='ready'||pvId!==gone||!pv.open)return;
      photoDeleting=true;a.disabled=true;
      tx('readwrite',function(s){return s.delete(gone)}).then(function(){
        var removed=photos.find(function(x){return x.id===gone;});if(removed)URL.revokeObjectURL(removed.url);
        photos=photos.filter(function(x){return x.id!==gone});paintJr();
        if(pv.open&&pvId===gone)pv.close();say('사진을 삭제했어요.');
      }).catch(function(){say('삭제하지 못했어요. 사진은 그대로 두었습니다.');})
      .finally(function(){photoDeleting=false;a.disabled=false;});return;
    }
    pv.close(); },true);
  function paintJr(){
    renderAlbum();
    document.querySelectorAll('.jr').forEach(function(x){ var id=x.dataset.jr;
      x.querySelector('.jr-done').setAttribute('aria-pressed',!!jr.d[id]); x.querySelector('.jr-done').textContent=jr.d[id]?'다녀왔어요 ✓':'다녀왔어요';
      x.querySelectorAll('[data-star]').forEach(function(b){ b.classList.toggle('on',+b.dataset.star<=(jr.s[id]||0)); });
      var ta=x.querySelector('textarea'); if(document.activeElement!==ta) ta.value=jr.m[id]||''; });
    document.querySelectorAll('tr[data-open^="blk-"]').forEach(function(tr){ tr.classList.toggle('visited',!!jr.d[tr.dataset.open]); });
    document.querySelectorAll('.jr').forEach(function(x){ var ps=photos.filter(function(p){return p.blk===x.dataset.jr}); x.querySelector('.jr-pics').innerHTML=ps.map(thumb).join(''); });
    var ids=Object.keys(jr.d).filter(function(k){return jr.d[k]});
    if(logMini) logMini.textContent=ids.length||photos.length?ids.length+'곳 다녀옴'+(photos.length?' · 사진 '+photos.length:''):'다녀온 곳·사진·한 줄';
    if(logBox){ var html=''; (C.days||[]).forEach(function(d,i){ var items=d.blocks.map(function(b,j){return [b,b.id||'blk-'+(i+1)+'-'+(j+1)]}).filter(function(p){return jr.d[p[1]]||jr.m[p[1]]||photos.some(function(x){return x.blk===p[1]})});
        if(!items.length) return; html+='<h4>'+(i+1)+'일차 · '+d.date.slice(5).replace('-','/')+'</h4><ul class="logl">'+items.map(function(p){ var sc=jr.s[p[1]]||0;
          return '<li data-open="'+p[1]+'" role="button" tabindex="0"><b>'+esc(p[0].place)+'</b>'+(sc?'<span class="st5">'+'★'.repeat(sc)+'<i>'+'★'.repeat(5-sc)+'</i></span>':'')+(jr.m[p[1]]?'<p>'+esc(jr.m[p[1]])+'</p>':'')+'<div class="jr-pics">'+photos.filter(function(x){return x.blk===p[1]}).map(thumb).join('')+'</div></li>'; }).join('')+'</ul>'; });
      logBox.innerHTML=html||'<p class="lead" style="margin:0">아직 기록이 없어요. 시간표에서 한 줄을 누르고 \'다녀왔어요\'를 눌러 보세요. 별점, 한 줄 메모, 사진도 남길 수 있어요.</p>'; }
  }
  document.addEventListener('click',function(ev){ var x=ev.target.closest('.jr'); if(!x) return; var id=x.dataset.jr;
    if(ev.target.closest('.jr-done')){ if(saveVisit(id,!jr.d[id]))paintJr(); }
    var sb=ev.target.closest('[data-star]'); if(sb){ var v=+sb.dataset.star; if(saveVisit(id,v?true:jr.d[id],jr.s[id]===v?0:v))paintJr(); } });
  document.addEventListener('input',function(ev){ var ta=ev.target.closest('.jr textarea'); if(!ta) return; var id=ta.closest('.jr').dataset.jr; jr.m[id]=ta.value.slice(0,200); LS.set(JK,jr); });
  document.addEventListener('change',function(ev){ if(ev.target.closest('.jr textarea')) paintJr(); });
  paintJr();

  // 일행과 맞추기: 픽·지출·체크를 링크(# 뒤)에 담아 보낸다. 서버에는 아무것도 올라가지 않는다
  var PK='tp-picks-'+slug, myName=function(){ try{return localStorage.getItem('tp-me')||''}catch(e){return ''} };
  var b64e=function(a){ var s=''; for(var i=0;i<a.length;i++) s+=String.fromCharCode(a[i]); return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,''); };
  var b64d=function(x){ var s=atob(x.replace(/-/g,'+').replace(/_/g,'/')), a=new Uint8Array(s.length); for(var i=0;i<s.length;i++) a[i]=s.charCodeAt(i); return a; };
  async function pack(o){ var raw=new TextEncoder().encode(JSON.stringify(o)); if(raw.length>SYNC_LIMIT) throw new Error('record length'); if(!window.CompressionStream) return Promise.resolve('j'+b64e(raw));
    return new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer().then(function(b){return 'z'+b64e(new Uint8Array(b))}).catch(function(){return 'j'+b64e(raw)}); }
  var SYNC_LIMIT=1024*1024;
  async function shareKey(password,salt){
    var base=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveKey']);
    return crypto.subtle.deriveKey({name:'PBKDF2',salt:salt,iterations:600000,hash:'SHA-256'},
      base,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  }
  async function sealShare(code,password){
    var header=crypto.getRandomValues(new Uint8Array(28));
    var key=await shareKey(password,header.slice(0,16));
    var body=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv:header.slice(16)},key,new TextEncoder().encode(code)));
    var bytes=new Uint8Array(header.length+body.length); bytes.set(header); bytes.set(body,header.length);
    return 'e'+b64e(bytes);
  }
  async function openShare(code){
    if(code[0]!=='e') return unpack(code);
    if(code.length>SYNC_LIMIT||!window.crypto||!crypto.subtle) throw new Error('protected link');
    var bytes=b64d(code.slice(1)); if(bytes.length<45) throw new Error('protected record');
    var password=prompt('공유자가 알려 준 기록 비밀번호를 입력해 주세요.');
    if(password===null) return null;
    var key=await shareKey(password,bytes.slice(0,16));
    var plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(16,28)},key,bytes.slice(28));
    var inner=new TextDecoder('utf-8',{fatal:true}).decode(plain);
    if(!/^[jz][\w-]+$/.test(inner)) throw new Error('protected format');
    return unpack(inner);
  }
  async function unpack(x){
    if(x.length>SYNC_LIMIT) throw new Error('link length');
    var a=b64d(x.slice(1)), decoder=new TextDecoder('utf-8',{fatal:true});
    if(x[0]==='j') return JSON.parse(decoder.decode(a));
    var reader=new Blob([a]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    var size=0, out='';
    try{
      while(true){
        var chunk=await reader.read(); if(chunk.done) break;
        size+=chunk.value.length; if(size>SYNC_LIMIT) throw new Error('record size');
        out+=decoder.decode(chunk.value,{stream:true});
      }
      return JSON.parse(out+decoder.decode());
    }finally{ await reader.cancel(); }
  }
  function safeRecord(v,depth){
    if(depth>8) return false;
    if(Array.isArray(v)) return v.length<=5000&&v.every(function(x){return safeRecord(x,depth+1)});
    if(v&&typeof v==='object') return Object.keys(v).length<=5000&&Object.keys(v).every(function(k){
      return k.length<=120&&!Object.hasOwn(Object.prototype,k)&&k!=='prototype'&&safeRecord(v[k],depth+1);
    });
    return v===null||typeof v==='boolean'||Number.isFinite(v)||(typeof v==='string'&&v.length<=5000);
  }
  function validateSync(p,isBackup){
    var map=function(v){return !!v&&typeof v==='object'&&!Array.isArray(v)};
    var stamp=function(v){return Number.isSafeInteger(v)&&v>=0&&v<=Date.now()+864e5};
    var str=function(v,n){return typeof v==='string'&&v.length<=n};
    var list=function(v,f){return Array.isArray(v)&&v.every(f)};
    var fields=function(v,f){return map(v)&&Object.values(v).every(f)};
    var optional=function(v,f){return v==null||f(v)};
    var amount=function(v){return Number.isFinite(v)&&v>=0&&v<=1e12};
    var ids=function(v){return str(v,80)&&/^[\w-]+$/.test(v)};
    if(!safeRecord(p,0)||!map(p)||p.v!==1||p.trip!==slug||(!isBackup&&names.indexOf(p.from)<0)) return false;
    var person=function(n){return names.indexOf(n)>=0};
    var index=function(v){return Number.isInteger(v)&&v>=0&&v<=1000};
    var bools=function(v){return fields(v,function(x){return typeof x==='boolean'})};
    return optional(p.picks,function(v){return fields(v,function(x){return list(x,person)})})
      &&optional(p.ex,function(v){return list(v,function(x){
        return map(x)&&ids(x.id)&&optional(x.t,stamp)&&optional(x.e,stamp)&&amount(x.amt)&&x.amt>0
          &&str(x.what,40)&&(person(x.who)||isPool(x.who))&&optional(x.cat,function(c){return str(c,40)})
          &&str(x.date,10)&&/^\d{1,2}\/\d{1,2}$/.test(x.date)&&optional(x.fx,function(f){return amount(f)&&f>0});
      })})
      &&optional(p.exdel,function(v){return list(v,ids)})&&optional(p.ck,bools)&&optional(p.dl,bools)
      &&optional(p.checkTime,function(v){return map(v)&&optional(v.ck,function(x){return fields(x,stamp)})&&optional(v.dl,function(x){return fields(x,stamp)})})
      &&optional(p.pool,function(v){return map(v)&&optional(v.card,amount)&&optional(v.cash,amount)&&[v.t,v.cardT,v.cashT].every(function(x){return optional(x,stamp)})})
      &&optional(p.ch,function(v){return map(v)&&optional(v.v,function(x){return fields(x,function(y){return fields(y,index)})})
        &&optional(v.f,function(x){return fields(x,function(y){return map(y)&&index(y.i)&&str(y.by,80)&&optional(y.t,stamp)})})
        &&optional(v.r,function(x){return fields(x,stamp)})&&optional(v.n,function(x){return fields(x,index)})})
      &&optional(p.mem,function(v){return map(v)&&optional(v.a,function(x){return fields(x,function(y){return fields(y,function(z){return str(z,300)})})})})
      &&optional(p.ed,function(v){return map(v)&&optional(v.n,index)
        &&optional(v.o,function(x){return fields(x,function(y){return list(y,ids)})})&&optional(v.x,function(x){return fields(x,index)})
        &&optional(v.p,bools)&&optional(v.v,function(x){return fields(x,index)})&&optional(v.t,function(x){return fields(x,stamp)})
        &&optional(v.g,function(x){return fields(x,function(y){return str(y,12)})})
        &&optional(v.e,function(x){return fields(x,function(y){return map(y)&&Object.values(y).every(function(z){return str(z,400)})})})
        &&optional(v.a,function(x){return fields(x,function(y){return list(y,function(r){return map(r)&&ids(r.id)&&str(r.place,80)&&optional(r.time,function(z){return str(z,40)})&&optional(r.type,function(z){return str(z,8)})&&optional(r.what,function(z){return str(z,200)})&&optional(r.move,function(z){return str(z,120)})&&optional(r.note,function(z){return str(z,400)})&&optional(r.q,function(z){return str(z,100)})})})})})
      &&optional(p.seat,function(v){return map(v)&&optional(v.f,function(x){return fields(x,function(y){return map(y)&&optional(y.ac,function(z){return str(z,20)})
        &&optional(y.s,function(z){return fields(z,function(w){return str(w,3)&&/^(?:\d{1,2}[A-Z])?$/.test(w)})})})})
        &&optional(v.x,function(x){return list(x,function(y){return map(y)&&str(y.no,8)&&optional(y.date,function(z){return str(z,10)})&&optional(y.route,function(z){return str(z,30)})})})});
  }
  function commitRecords(writes){
      var before={}, written=[];
      try{
        Object.keys(writes).forEach(function(k){before[k]=localStorage.getItem(k)});
        Object.keys(writes).forEach(function(k){localStorage.setItem(k,writes[k]); written.push(k)});
      }catch(e){
        var restored=true;
        written.reverse().forEach(function(k){try{if(before[k]===null) localStorage.removeItem(k); else localStorage.setItem(k,before[k]);}catch(err){restored=false;}});
        say(restored?'저장 공간이 부족하거나 저장이 차단되어 기록을 저장하지 못했어요.':'일부 기록을 되돌리지 못했어요. 이 화면을 닫기 전에 기존 기록을 확인해 주세요.'); return false;
      }
    return true;
  }
  var backupGroups={exp:'ex',exdel:'exdel',ck:'ck',dl:'dl','check-time':'checkTime',pool:'pool',ch:'ch',mem:'mem',seat:'seat',picks:'picks',ed:'ed'};
  document.addEventListener('click',function(e){
    if(!e.target.closest('[data-backup="export"]')) return;
    try{
      var records={};
      Object.keys(backupGroups).forEach(function(group){
        var raw=localStorage.getItem('tp-'+group+'-'+slug);
        if(raw!==null) records[group]=JSON.parse(raw);
      });
      var data=JSON.stringify({kind:'tp-trip-backup',v:1,trip:slug,records:records},null,2);
      if(new Blob([data]).size>SYNC_LIMIT) throw new Error('backup size');
      var url=URL.createObjectURL(new Blob([data],{type:'application/json'})), link=document.createElement('a');
      link.href=url; link.download=slug+'-backup.json'; link.click();
      setTimeout(function(){URL.revokeObjectURL(url)},1000);
    }catch(err){ say('백업을 읽거나 만들지 못했어요.'); }
  });
  document.addEventListener('change',async function(e){
    var input=e.target.closest('[data-backup="import"]'); if(!input||!input.files.length) return;
    var file=input.files[0]; input.value='';
    try{
      if(file.size>SYNC_LIMIT) throw new Error('backup size');
      var data=JSON.parse(await file.text()), writes={}, payload={v:1,trip:slug,from:names[0]||""};
      if(!data||data.kind!=='tp-trip-backup'||data.v!==1||data.trip!==slug||!data.records||Array.isArray(data.records)||typeof data.records!=='object') throw new Error('backup');
      Object.keys(data.records).forEach(function(group){
        if(!Object.hasOwn(backupGroups,group)) throw new Error('backup group');
        payload[backupGroups[group]]=data.records[group];
        writes['tp-'+group+'-'+slug]=JSON.stringify(data.records[group]);
      });
      if(!validateSync(payload,true)||Object.values(data.records).some(function(v){return v===null})) throw new Error('backup records');
      if(await window.TPConfirm({title:'백업 복원',message:'백업에 있는 항목으로 이 기기의 기록을 바꿉니다. 현재 기록 중 같은 항목이 덮어써질 수 있습니다.',accept:'기록 복원',danger:true})&&commitRecords(writes)) location.reload();
    }catch(err){say('이 백업을 열 수 없어요. 같은 여행에서 만든 파일인지 확인해 주세요.');}
  });
  var syncMe=document.querySelector('.sync-me');
  function paintSync(){ if(!syncMe) return; var me=myName();
    syncMe.innerHTML='<small>보내는 사람</small><div class="exf-who">'+(C.travelers||[]).map(function(x){ return '<button type="button" class="tone-'+(x.tone||'pri')+'" data-syncme="'+esc(x.name)+'" aria-pressed="'+(x.name===me)+'">'+esc(x.name)+'</button>'; }).join('')+'</div>'; }
  paintSync();
  var incoming=null;
  document.addEventListener('click',function(ev){
    var w=ev.target.closest('[data-syncme]'); if(w){ var pb=document.querySelector('.pp-who [data-me="'+w.dataset.syncme+'"]'); if(pb) pb.click(); paintSync(); return; }
    var b=ev.target.closest('[data-sync]'); if(!b) return;
    if(b.dataset.sync==='send'||b.dataset.sync==='protect'){ var me=myName(); if(!me){ say('먼저 보내는 사람을 골라 주세요.'); return; }
      var password;
      if(b.dataset.sync==='protect'){
        if(!window.crypto||!crypto.subtle){ say('이 브라우저에서는 비밀번호 링크를 만들 수 없어요.'); return; }
        password=prompt('기록에 사용할 비밀번호를 정해 주세요. 최소 12자이며 링크와 별도로 전달하세요.');
        if(password===null) return;
        if(password.trim().length<12||password.length>200){ say('기록 비밀번호는 12자 이상, 200자 이하로 정해 주세요.'); return; }
      }
      pack({v:1,trip:slug,from:me,picks:LS.get(PK,{}),ex:ex,exdel:LS.get(XK,[]),ck:ck,checkTime:checkTime,dl:LS.get('tp-dl-'+slug,{}),ch:LS.get('tp-ch-'+slug,{}),mem:LS.get('tp-mem-'+slug,{}),pool:LS.get('tp-pool-'+slug,null),seat:LS.get('tp-seat-'+slug,null),ed:window.TPPlanShare?window.TPPlanShare.out():null}).then(function(code){return password?sealShare(code,password):code;}).then(function(code){
        if(code.length>SYNC_LIMIT) throw new Error('link length');
        var url=location.origin+location.pathname+'#sync='+code, title=me+'의 여행 기록';
        if(navigator.share){ navigator.share({title:title,text:title+' (열면 내 휴대폰 기록과 합쳐져요)',url:url}).catch(function(){}); return; }
        if(navigator.clipboard&&navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(function(){ say('링크를 복사했어요. 카카오톡이나 문자에 붙여 넣어 보내세요.'); },function(){ prompt('이 링크를 복사해서 보내세요',url); });
        else prompt('이 링크를 복사해서 보내세요',url); }).catch(function(){say('공유 링크를 만들지 못했어요.');}); }
    if(b.dataset.sync==='merge'&&incoming){ var p=incoming, me2=myName(), mine=LS.get(PK,{}), writes={};
      var stage=function(k,v){writes[k]=JSON.stringify(v)};
      if(p.from) Object.keys(mine).forEach(function(k){ mine[k]=mine[k].filter(function(n){return n!==p.from}); if(!mine[k].length) delete mine[k]; });
      Object.keys(p.picks||{}).forEach(function(k){ (p.picks[k]||[]).forEach(function(n){ if(n===me2&&p.from) return; var a=mine[k]=mine[k]||[]; if(a.indexOf(n)<0) a.push(n); }); });
      Object.keys(mine).forEach(function(k){ if(!mine[k].length) delete mine[k]; });
      var tomb=LS.get(XK,[]).concat(p.exdel||[]).filter(function(v,i,a){return a.indexOf(v)===i}), seen=Object.create(null), all=[];
      ex.concat(p.ex||[]).forEach(function(x){ if(!x||!x.id||tomb.indexOf(x.id)>=0||!(+x.amt>0)) return;
        var y={id:String(x.id),t:+x.t||0,e:+x.e||undefined,tf:x.tf?true:undefined,fx:x.fx,what:String(x.what||'').slice(0,40),amt:+x.amt,who:String(x.who||''),cat:String(x.cat||'기타'),date:String(x.date||'')};
        if(y.id in seen){ var o=all[seen[y.id]]; if((y.e||y.t)>(o.e||o.t)) all[seen[y.id]]=y; return; } seen[y.id]=all.length; all.push(y); });
      all.sort(function(a,b){return a.t-b.t});
      var nextTimes=LS.get(CTK,{ck:{},dl:{}}), incomingTimes=p.checkTime||{};
      function mergeCheck(group,key){
        var values=LS.get(key,{});
        Object.keys(p[group]||{}).forEach(function(id){
          var t=(incomingTimes[group]||{})[id]||0, old=nextTimes[group][id]||0;
          if(t>old||(t===old&&(t? !p[group][id]:p[group][id]))){ values[id]=p[group][id]; if(t) nextTimes[group][id]=t; }
        });
        stage(key,values);
      }
      mergeCheck('ck',CK); mergeCheck('dl',DLK); stage(CTK,nextTimes);
      stage(PK,mine); stage(XK,tomb); stage(EK,all);
      // 함께 고르기: 보낸 사람의 표는 그 사람 것으로, 정한 곳은 내가 아직 안 정한 줄만 / 돌아보기: 보낸 사람의 답
      var chm=LS.get('tp-ch-'+slug,{v:{},f:{},n:{}}), chi=p.ch||{}; chm.v=chm.v||{}; chm.f=chm.f||{}; chm.n=chm.n||{};
      Object.keys(chi.v||{}).forEach(function(k){ var o=chi.v[k]||{}; if(p.from&&o[p.from]!=null) (chm.v[k]=chm.v[k]||{})[p.from]=+o[p.from]; });
      chm.r=chm.r||{};
      Object.keys(chi.r||{}).forEach(function(k){
        var t=chi.r[k]; if(t<=(chm.r[k]||0)) return;
        chm.r[k]=t;
        if(chm.f[k]&&(chm.f[k].t||0)<=t) delete chm.f[k];
        if(!chi.f||!chi.f[k]||(chi.f[k].t||0)<=t) delete chm.v[k];
      });
      Object.keys(chi.f||{}).forEach(function(k){
        var f=chi.f[k], current=chm.f[k], t=f.t||0;
        if(chm.r[k]&&t<=chm.r[k]) return;
        if(!current||t>(current.t||0)||(t===(current.t||0)&&JSON.stringify([f.i,f.by])>JSON.stringify([current.i,current.by])))
          chm.f[k]={i:f.i,by:f.by,t:t};
      });
      Object.keys(chi.n||{}).forEach(function(k){ chm.n[k]=Math.max(+chm.n[k]||0,+chi.n[k]||0); }); stage('tp-ch-'+slug,chm);
      var mm=LS.get('tp-mem-'+slug,{a:{}}), mi=p.mem||{}; mm.a=mm.a||{};
      Object.keys(mi.a||{}).forEach(function(k){ var o=mi.a[k]||{}; if(p.from&&o[p.from]) (mm.a[k]=mm.a[k]||{})[p.from]=String(o[p.from]).slice(0,300); }); stage('tp-mem-'+slug,mm);
      var pm=LS.get('tp-pool-'+slug,{}), pi=p.pool; if(pi){ ['card','cash'].forEach(function(k){ var t=pi[k+'T']??pi.t??0, prev=pm[k+'T']??pm.t??0; if(pi[k]!=null&&(t>prev||(t===prev&&pi[k]>(pm[k]||0)))){ pm[k]=pi[k]; pm[k+'T']=t; } }); stage(POOLK,pm); }
      // 내 좌석: 보낸 사람 자리는 그 사람 것으로, 다른 자리·기종은 내가 비워 둔 것만
      var sm=LS.get('tp-seat-'+slug,{f:{},x:[]}), si=p.seat||{}; sm.f=sm.f||{}; sm.x=sm.x||[];
      Object.keys(si.f||{}).forEach(function(k){ var o=si.f[k]||{}, r=sm.f[k]=sm.f[k]||{s:{}}; r.s=r.s||{}; if(!r.ac&&o.ac) r.ac=String(o.ac).slice(0,20);
        Object.keys(o.s||{}).forEach(function(n){ var v=String(o.s[n]||'').slice(0,3); if(v&&(n===p.from||!r.s[n])) r.s[n]=v; }); });
      (si.x||[]).forEach(function(f){ if(f&&f.no&&!sm.x.some(function(y){return y.no===f.no&&y.date===f.date})) sm.x.push({no:String(f.no).slice(0,8),date:String(f.date||'').slice(0,10),route:String(f.route||'').slice(0,30)}); });
      if(p.seat) stage('tp-seat-'+slug,sm);
      // 고친 일정: 체크한 날짜만 보낸 사람 것으로 하루씩 바꾼다
      var takeDays=[].slice.call(syncIn.querySelectorAll('.sync-days input:checked')).map(function(x){return +x.value});
      if(p.ed&&takeDays.length&&window.TPPlanShare) stage('tp-ed-'+slug,window.TPPlanShare.merge(p.ed,takeDays));
      if(!commitRecords(writes)) return;
      try{sessionStorage.setItem('tp-toast',(p.from||'일행')+'의 기록과 합쳤어요.')}catch(e){}
      history.replaceState(null,'',location.pathname+location.search); location.reload(); }
  });
  var syncIn=document.getElementById('sync-in');
  if(syncIn) syncIn.addEventListener('close',function(){ if(/^#sync=/.test(location.hash)) history.replaceState(null,'',location.pathname+location.search); });
  function planDiffHtml(p){
    var list=window.TPPlanShare?window.TPPlanShare.diff(p.ed):[]; if(!list.length) return '';
    var from=esc(p.from||'일행'), nm=function(a){ return a.slice(0,2).map(esc).join(', ')+(a.length>2?' 외 '+(a.length-2)+'곳':''); };
    return '<fieldset class="sync-days"><legend>고친 일정</legend><p>체크한 날은 '+from+' 님 일정으로 바뀌어요.</p>'+list.map(function(x){
      var w=x.what, t=[]; if(w.add.length) t.push('추가: '+nm(w.add)); if(w.gone.length) t.push('빠짐: '+nm(w.gone));
      if(w.time) t.push('시간 '+w.time+'곳'); if(w.edit) t.push('내용 '+w.edit+'곳'); if(w.order) t.push('순서 바뀜'); if(!t.length) t.push('고정 표시나 코스만 달라요');
      var note=!x.ok?'원래 일정이 서로 달라 합칠 수 없어요. 두 휴대폰 모두 페이지를 새로 열고 다시 보내 주세요.':x.own?(x.take?'내가 고친 것보다 나중이에요. 내가 고친 내용은 사라져요.':'내가 더 나중에 고친 날이에요. 체크하면 내가 고친 내용은 사라져요.'):'';
      return '<label><input type="checkbox" value="'+x.day+'"'+(x.ok&&x.take?' checked':'')+(x.ok?'':' disabled')+'><span><b>'+x.day+'일차</b>'+t.join(' · ')+(note?'<small>'+note+'</small>':'')+'</span></label>'; }).join('')+'</fieldset>';
  }
  function readSync(){ incoming=null; var hash=location.hash; var m=location.hash.match(/^#sync=([jze][\w-]+)$/), d=syncIn; if(!m||!d) return;
    openShare(m[1]).then(function(p){ if(location.hash!==hash||p===null) return; if(!validateSync(p)) throw new Error('invalid record'); incoming=p;
      var np=Object.keys(p.picks||{}).filter(function(k){return !p.from||(p.picks[k]||[]).indexOf(p.from)>=0}).length, nc2=Object.keys(p.ck||{}).filter(function(k){return p.ck[k]}).length;
      var sm=d.querySelector('.sheet-h small'); if(sm) sm.textContent=(p.from||'일행')+' 님이 보냈어요';
      d.querySelector('.sync-body').innerHTML='<ul class="sync-sum"><li><b>'+np+'</b><span>픽</span></li><li><b>'+(p.ex||[]).length+'</b><span>지출</span></li><li><b>'+nc2+'</b><span>출발 전 체크</span></li></ul><p class="lead" style="margin:12px 0 0;font-size:14px">합치면 '+esc(p.from||'일행')+' 님의 픽이 최신으로 바뀌고, 지출은 양쪽 기록을 모으고, 체크와 예약은 최근 변경을 반영해요. 내 픽은 그대로예요.</p>'+planDiffHtml(p);
      if(d.showModal){ d.showModal(); document.body.classList.add('sheet-open'); }
    }).catch(function(){ if(location.hash!==hash) return; say('기록을 열 수 없어요. 링크, 여행 또는 기록 비밀번호를 확인해 주세요.'); history.replaceState(null,'',location.pathname+location.search); });
   }
  readSync(); window.addEventListener('hashchange',readSync);
  try{ var tmsg=sessionStorage.getItem('tp-toast'); if(tmsg){ sessionStorage.removeItem('tp-toast'); setTimeout(function(){say(tmsg)},400); } }catch(e){}

  // 장소 찾기: 후보 전체에서 이름·종류·메모로 찾는다
  var cq=document.querySelector('.cand-q'), cres=document.querySelector('.cand-res');
  if(cq&&cres){ var cands=[].slice.call(document.querySelectorAll('dialog[id^="cg-"] .cand')), candLimit=40;
    function renderCandidates(){ var v=cq.value.trim().toLowerCase(); cres.textContent='';
      if(!v){ cres.hidden=true; return; }
      var hit=cands.filter(function(c){return c.textContent.toLowerCase().indexOf(v)>=0});
      hit.slice(0,candLimit).forEach(function(c){cres.appendChild(c.cloneNode(true))});
      var note=document.createElement('p'); note.className='empty'; note.setAttribute('role','status');
      note.textContent=hit.length?('총 '+hit.length+'곳 · '+Math.min(candLimit,hit.length)+'곳 표시'):'찾는 곳이 없어요. 다른 검색어를 사용해 보세요.'; cres.prepend(note);
      if(hit.length>candLimit||!hit.length){ var btn=document.createElement('button'); btn.type='button'; btn.className='btn ux-more'; btn.dataset.candAction=hit.length?'more':'reset'; btn.textContent=hit.length?'후보 더 보기':'검색 초기화'; cres.appendChild(btn); }
      cres.hidden=false; document.dispatchEvent(new Event('tp-picks')); }
    cq.addEventListener('input',function(){candLimit=40;renderCandidates();});
    cres.addEventListener('click',function(ev){var b=ev.target.closest('[data-cand-action]');if(!b)return;
      if(b.dataset.candAction==='reset'){cq.value='';candLimit=40;renderCandidates();cq.focus();return;}
      var old=candLimit;candLimit+=40;renderCandidates();var next=cres.querySelectorAll('.cand')[old]; if(next){var target=next.matches('button,a,[tabindex]')?next:next.querySelector('button,a,[tabindex]');if(target)target.focus();else next.scrollIntoView({block:'nearest'});}
    }); }
})();

// 오프라인: 한 번 열어 본 페이지는 인터넷이 없어도 열린다
(function(){
  if(!('serviceWorker' in navigator)) return;
  var m=document.querySelector('link[rel=manifest]'); if(!m) return;
  var sw=m.href.replace(/assets\/manifest\.webmanifest$/,'sw.js');
  window.addEventListener('load',function(){ navigator.serviceWorker.register(sw).catch(function(){}); });
})();

// ---------------------------------------------------------------- 내려받기·연동: 수식 복사, 내 지출 CSV
(function(){
  var say=function(m){window.TPNotify(m,3600);};
  document.addEventListener('click',function(ev){
    var c=ev.target.closest('[data-copy]');
    if(c){ var txt=c.dataset.copy, then=c.dataset.then, win=then?window.open('about:blank','_blank'):null;
      var done=function(){ say('수식을 복사했어요. 새 시트의 A1 칸에 붙여 넣으세요.'); if(win){ try{ win.opener=null; win.location.href=then; }catch(e){} } };
      if(navigator.clipboard&&navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(done,function(){ prompt('아래 수식을 복사하세요',txt); });
      else { prompt('아래 수식을 복사하세요',txt); }
      return; }
    var a=ev.target.closest('[data-act="ex-csv"]'); if(!a) return;
    var cfg=document.getElementById('trip-cfg'); if(!cfg) return; var C=JSON.parse(cfg.textContent), ex=[];
    try{ ex=JSON.parse(localStorage.getItem('tp-exp-'+C.trip)||'[]'); }catch(e){}
    if(!ex.length){ say('아직 함께 쓴 돈 기록이 없어요. 여행 도구의 \'함께 쓴 돈\'에서 적어 보세요.'); return; }
    var q=function(v){ v=String(v==null?'':v); if(/^[=+\-@\t\r]/.test(v)) v="'"+v; return /[",\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v; };
    var sym=(C.currency&&C.currency.symbol)||'';
    var rows=[['날짜','내용','분류','낸 사람','금액('+sym+')','면세']].concat(ex.map(function(x){ return [x.date,x.what,x.cat||'기타',x.who==='공금카드'?'공금 카드':x.who==='공금현금'?'공금 현금':x.who,x.amt,x.tf?'면세':'']; }));
    var blob=new Blob(['﻿'+rows.map(function(r){return r.map(q).join(',')}).join('\r\n')],{type:'text/csv;charset=utf-8'});
    var u=URL.createObjectURL(blob), l=document.createElement('a'); l.href=u; l.download=C.trip+'-지출.csv'; document.body.appendChild(l); l.click(); l.remove(); setTimeout(function(){URL.revokeObjectURL(u)},4000);
    say('지출 '+ex.length+'건을 CSV로 저장했어요. 엑셀 일정표의 정산 시트에 붙여 넣어도 돼요.');
  });
})();

// ---------------------------------------------------------------- 여행 리포트: 이 휴대폰의 지출·픽·기록으로 차트를 그린다
(function(){
  var box=document.querySelector('.rep'), cfgEl=document.getElementById('trip-cfg'); if(!box||!cfgEl) return;
  var C=JSON.parse(cfgEl.textContent), slug=C.trip, sym=(C.currency&&C.currency.symbol)||'₩', rate=((C.currency||{}).fallback_krw_per_100||0)/100;
  var names=(C.travelers||[]).map(function(x){return x.name});
  var get=function(k,d){ try{ var v=localStorage.getItem(k); return v?JSON.parse(v):d; }catch(e){ return d; } };
  var fmt=function(n){ return Math.round(n).toLocaleString('ko-KR'); };
  var esc=function(s){ return String(s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]}); };
  var md=function(ds){ var p=ds.split('-'); return (+p[1])+'/'+(+p[2]); };
  var NS='http://www.w3.org/2000/svg';
  function tipOn(viz){ var tip=viz.querySelector('.tip');
    viz.addEventListener('pointerover',function(ev){ var h=ev.target.closest('[data-tip]'); if(!h) return; var r=viz.getBoundingClientRect(), b=h.getBoundingClientRect();
      tip.textContent=''; h.dataset.tip.split('|').forEach(function(t,i){ if(i) tip.appendChild(document.createElement('br')); tip.appendChild(document.createTextNode(t)); }); tip.style.left=Math.min(Math.max(b.left-r.left+b.width/2,70),r.width-70)+'px'; tip.style.top=(b.top-r.top)+'px'; tip.classList.add('on'); });
    viz.addEventListener('pointerout',function(ev){ if(ev.target.closest('[data-tip]')) tip.classList.remove('on'); }); }
  // 세로 막대 + 예상 범위(회색 띠). 1인 기준
  function dayChart(rows){
    var W=340,H=170,L=34,B=22,T=10, n=rows.length, max=1;
    rows.forEach(function(r){ max=Math.max(max,r.v,r.hi||0); });
    var step=Math.pow(10,Math.floor(Math.log10(max))), top=Math.ceil(max/step)*step; if(top/step<3) { step/=2; top=Math.ceil(max/step)*step; }
    var y=function(v){ return T+(H-T-B)*(1-v/top); }, bw=(W-L)/n, s='';
    for(var g=0; g<=top+1e-9; g+=step){ s+='<line class="grid" x1="'+L+'" x2="'+W+'" y1="'+y(g)+'" y2="'+y(g)+'"/><text x="'+(L-6)+'" y="'+(y(g)+4)+'" text-anchor="end">'+(g>=1000?(g/1000)+'k':g)+'</text>'; }
    rows.forEach(function(r,i){ var cx=L+bw*i+bw/2, w=Math.min(26,bw*.46);
      if(r.hi) s+='<rect x="'+(cx-w*.9)+'" y="'+y(r.hi)+'" width="'+(w*1.8)+'" height="'+Math.max(2,y(r.lo)-y(r.hi))+'" rx="4" fill="var(--fill)" stroke="var(--label3)" stroke-dasharray="3 2"/>';
      if(r.v>0) s+='<path d="M'+(cx-w/2)+','+y(0)+'V'+(y(r.v)+4)+'q0,-4 4,-4h'+(w-8)+'q4,0 4,4V'+y(0)+'z" fill="var(--viz-1)"/>';
      s+='<text x="'+cx+'" y="'+(H-6)+'" text-anchor="middle">'+r.label+'</text>';
      s+='<rect class="hit" x="'+(L+bw*i)+'" y="0" width="'+bw+'" height="'+(H-B)+'" data-tip="'+esc(r.label)+'|실제 1인 '+sym+fmt(r.v)+(r.hi?'|예상 '+sym+fmt(r.lo)+'~'+fmt(r.hi):'')+'"/>'; });
    return '<div class="viz"><svg viewBox="0 0 '+W+' '+H+'" role="img" aria-label="날짜별 1인 지출과 예상 범위">'+s+'</svg><div class="tip"></div></div>'
      +'<div class="viz-leg"><span><i style="background:var(--viz-1)"></i>실제 지출 (1인)</span><span><i class="rng"></i>예상 범위</span></div>';
  }
  // 가로 막대 (한 가지 색, 값은 막대 끝에)
  function hbars(rows,unit){
    var W=340,rh=28,L=78,max=1; rows.forEach(function(r){max=Math.max(max,r.v)}); var H=rows.length*rh, s='';
    rows.forEach(function(r,i){ var w=r.v>0?Math.max(8,(W-L-70)*r.v/max):0, yy=i*rh+6;
      s+='<text class="lab" x="0" y="'+(yy+12)+'">'+esc(r.label)+'</text>'+(w?'<path d="M'+L+','+yy+'h'+(w-4)+'q4,0 4,4v8q0,4 -4,4h-'+(w-4)+'z" fill="'+(r.c||'var(--viz-1)')+'"/>':'')
        +'<text x="'+(L+w+6)+'" y="'+(yy+12)+'">'+unit+fmt(r.v)+'</text><rect class="hit" x="0" y="'+(i*rh)+'" width="'+W+'" height="'+rh+'" data-tip="'+esc(r.label)+' '+unit+fmt(r.v)+(r.sub?'|'+esc(r.sub):'')+'"/>'; });
    return '<div class="viz"><svg viewBox="0 0 '+W+' '+H+'" role="img">'+s+'</svg><div class="tip"></div></div>';
  }
  // 100% 가로 띠 (3칸까지, 칸 사이 2px 틈)
  function stack(parts){
    var tot=0; parts.forEach(function(p){tot+=p.v}); if(!tot) return '';
    var W=340,x=0,s='';
    parts.forEach(function(p){ if(!p.v) return; var w=(W-2*(parts.length-1))*p.v/tot;
      s+='<rect x="'+x+'" y="0" width="'+Math.max(w,2)+'" height="22" rx="4" fill="'+p.c+'" data-tip="'+esc(p.label)+' '+p.v+'곳"/>'; x+=w+2; });
    return '<div class="viz"><svg viewBox="0 0 '+W+' 22" role="img" aria-label="픽 나눔">'+s+'</svg><div class="tip"></div></div>'
      +'<div class="viz-leg">'+parts.map(function(p){return '<span><i style="background:'+p.c+'"></i>'+esc(p.label)+' '+p.v+'곳</span>'}).join('')+'</div>';
  }
  function render(){
    var ex=get('tp-exp-'+slug,[]), picks=get('tp-picks-'+slug,{}), jr=get('tp-log-'+slug,{d:{},s:{},m:{}});
    var tot=0, byDay={}, byCat={}, paid={}; names.forEach(function(n){paid[n]=0});
    ex.forEach(function(x){ tot+=x.amt; byDay[x.date]=(byDay[x.date]||0)+x.amt; byCat[x.cat||'기타']=(byCat[x.cat||'기타']||0)+x.amt; paid[x.who]=(paid[x.who]||0)+x.amt; });
    var per=names.length?tot/names.length:tot;
    var visited=Object.keys(jr.d||{}).filter(function(k){return jr.d[k]}), stars=Object.keys(jr.s||{}).map(function(k){return jr.s[k]}).filter(Boolean);
    var avg=stars.length?stars.reduce(function(a,b){return a+b},0)/stars.length:0, nblk=0; (C.days||[]).forEach(function(d){nblk+=d.blocks.length});
    var both=0, solo={}; names.forEach(function(n){solo[n]=0});
    Object.keys(picks).forEach(function(p){ var w=picks[p]||[]; if(w.length>1) both++; else if(w.length===1) solo[w[0]]=(solo[w[0]]||0)+1; });
    var npick=Object.keys(picks).filter(function(p){return (picks[p]||[]).length}).length;
    var aiHit=0; document.querySelectorAll('.pickbar[data-pick]').forEach(function(b){ if(b.querySelector('.ai')&&(picks[b.dataset.pick]||[]).length) aiHit++; });
    var h='<div class="rep-tiles">'
      +'<div class="rep-tile"><small>함께 쓴 돈</small><b>'+sym+fmt(tot)+'</b><span>'+(rate&&tot?'₩'+fmt(tot*rate):ex.length+'건')+'</span></div>'
      +'<div class="rep-tile"><small>1인당</small><b>'+sym+fmt(per)+'</b><span>'+(rate&&per?'₩'+fmt(per*rate):names.length+'명 기준')+'</span></div>'
      +'<div class="rep-tile"><small>다녀온 곳</small><b>'+visited.length+'<span> / '+nblk+'</span></b><span>'+(avg?'평균 ★'+avg.toFixed(1):'별점 없음')+'</span></div>'
      +'<div class="rep-tile"><small>우리의 픽</small><b>'+npick+'곳</b><span>둘 다 '+both+' · AI 추천과 겹침 '+aiHit+'</span></div></div>';
    // 날짜별
    var rows=(C.days||[]).map(function(d,i){ var k=md(d.date), b=(C.budget||[])[i]||[]; return {label:k, v:(byDay[k]||0)/(names.length||1), lo:b[0]||0, hi:b[1]||0}; });
    h+='<div><h4>날짜별 1인 지출</h4><p class="cap">회색 띠는 계획한 1인 식비·입장료 범위예요. 막대를 누르면 금액이 보여요.</p>'+dayChart(rows)+'</div>';
    var cats=Object.keys(byCat).sort(function(a,b){return byCat[b]-byCat[a]});
    h+='<div><h4>어디에 썼나</h4>'+(cats.length?hbars(cats.map(function(c){return {label:c,v:byCat[c],sub:Math.round(byCat[c]/tot*100)+'%'}}),sym):'<p class="empty">함께 쓴 돈을 기록하면 분류별로 보여요.</p>')+'</div>';
    var pv=(paid['공금카드']||0)+(paid['공금현금']||0); if(names.length>1&&tot) h+='<div><h4>누가 냈나</h4>'+hbars((pv?[{label:'공금',v:pv,c:'var(--viz-3)'}]:[]).concat(names.map(function(n,i){return {label:n,v:paid[n]||0,c:i?'var(--viz-2)':'var(--viz-1)'}})),sym)+'</div>';
    var tones=['var(--viz-3)','var(--viz-1)','var(--viz-2)'];
    var parts=[{label:'둘 다',v:both,c:tones[0]}].concat(names.slice(0,2).map(function(n,i){return {label:n+'만',v:solo[n]||0,c:tones[i+1]}}));
    h+='<div><h4>픽 나눔</h4>'+(npick?stack(parts):'<p class="empty">장소 탭에서 하트를 누르면 누가 고른 곳인지 나뉘어 보여요.</p>')+'</div>';
    var dv=(C.days||[]).map(function(d,i){ var n=0; d.blocks.forEach(function(b,j){ if(jr.d[b.id||'blk-'+(i+1)+'-'+(j+1)]) n++; }); return {label:(i+1)+'일차 '+md(d.date), v:n, sub:d.blocks.length+'줄 중'}; });
    h+='<div><h4>날짜별 다녀온 곳</h4>'+(visited.length?hbars(dv,''):'<p class="empty">시간표 한 줄을 누르고 \'다녀왔어요\'를 누르면 쌓여요.</p>')+'</div>';
    h+='<details><summary>표로 보기</summary><table><thead><tr><th>날짜</th><th>1인 실제</th><th>1인 예상</th></tr></thead><tbody>'+rows.map(function(r){return '<tr><td>'+r.label+'</td><td class="n">'+sym+fmt(r.v)+'</td><td class="n">'+(r.hi?sym+fmt(r.lo)+'~'+fmt(r.hi):'-')+'</td></tr>'}).join('')+'</tbody></table></details>';
    box.innerHTML=h; box.querySelectorAll('.viz').forEach(tipOn);
  }
  document.addEventListener('click',function(ev){ if(ev.target.closest('[data-open="tool-rep"]')) render(); });
  if(location.hash==='#report') render();
})();

// ---------------------------------------------------------------- 네컷 사진: 사진관 스티커 사진처럼 네 칸 프레임. 칸은 비워 두고, 아래 사진 목록에서 골라 넣고, 끌어서 위치·핀치로 크기를 맞춘다. 사진은 휴대폰 밖으로 나가지 않음
(function(){
  var root=document.querySelector('.cut'), cfgEl=document.getElementById('trip-cfg'); if(!root||!cfgEl) return;
  var C=JSON.parse(cfgEl.textContent), slug=C.trip, F=C.frame||{}, cv=root.querySelector('canvas'), ctx=cv.getContext('2d');
  var note=root.querySelector('.cut-note'), fin=root.querySelector('.cut-in'), tray=root.querySelector('.cut-tray'), bar=root.querySelector('.cut-bar');
  var frame='trip', lay='strip', stk=true, seed=0, pool=[], slots=[null,null,null,null], rects=[], cur=0, art=null, gen=0, exporting=false, loaded=false;
  var FONT='-apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Pretendard Variable","Noto Sans KR",sans-serif';
  var PRI=F.pri||'#24346b', ACC=F.acc||'#c13d69', YEL='#f2c230', NAME=F.name||document.title.replace(/ 여행$/,'');
  if(F.art){ var ai=new Image(); ai.onload=function(){ art=ai; if(root.closest('dialog[open]')) draw(); }; ai.src=F.art; }
  function rng(s){ return function(){ s=(s*16807)%2147483647; return (s-1)/2147483646; }; }
  function load(){ return new Promise(function(ok){ if(!window.indexedDB) return ok([]); var r=indexedDB.open('tp-photos',1);
    r.onupgradeneeded=function(){ r.result.createObjectStore('p',{keyPath:'id'}); };
    r.onsuccess=function(){ try{ var q=r.result.transaction('p','readonly').objectStore('p').getAll(); q.onsuccess=function(){ ok((q.result||[]).filter(function(p){return p.trip===slug})); }; q.onerror=function(){ok([])}; }catch(e){ ok([]); } };
    r.onerror=function(){ok([])}; }); }
  function fileImg(b){ return new Promise(function(ok){ var i=new Image(), u=URL.createObjectURL(b); i.onload=function(){ok({img:i,url:u})}; i.onerror=function(){ok(null)}; i.src=u; }); }
  // 사진 목록(인생네컷의 '찍은 사진들'): 여행 기록 사진 + 휴대폰 앨범에서 고른 사진. 칸에는 직접 골라 넣는다
  function addPool(list){ list.filter(Boolean).forEach(function(p){ pool.push(p); }); paintTray(); }
  function used(p){ return slots.some(function(s){ return s&&s.p===p; }); }
  function paintTray(){
    tray.innerHTML='<button type="button" class="cut-add" data-cut="pick"><b>+</b><span>사진 추가</span></button>'+pool.map(function(p,i){
      return '<button type="button" class="cut-th'+(used(p)?' on':'')+'" data-pool="'+i+'" aria-label="사진 '+(i+1)+(used(p)?', 칸에 들어감':'')+'"><img src="'+p.url+'" alt=""></button>'; }).join('');
  }
  function put(p,k){ // 같은 사진이 다른 칸에 있으면 자리를 맞바꾼다
    var was=slots.map(function(s){return s&&s.p}).indexOf(p);
    if(was>=0&&was!==k){ var t=slots[k]; slots[k]=slots[was]; slots[was]=t; }
    else if(was<0) slots[k]={p:p,img:p.img,fx:.5,fy:.5,z:1};
    var nx=[0,1,2,3].map(function(d){return (k+1+d)%4}).filter(function(j){return !slots[j]})[0]; cur=nx==null?k:nx;
    paintTray(); draw(); }
  function cover(i,x,y,w,h,fx,fy,z){ var k=Math.max(w/i.width,h/i.height)*(z||1), iw=i.width*k, ih=i.height*k;
    ctx.drawImage(i,x+(w-iw)*(fx==null?.5:fx),y+(h-ih)*(fy==null?.5:fy),iw,ih); }
  // 떨리는 검정 펜선: 같은 선을 두 번, 조금씩 다르게 긋는다
  function pen(pts,close,col,lw,r){ ctx.save(); ctx.strokeStyle=col; ctx.lineWidth=lw; ctx.lineCap='round'; ctx.lineJoin='round';
    for(var pass=0;pass<2;pass++){ ctx.globalAlpha=pass?.55:.95; ctx.beginPath(); var all=close?pts.concat([pts[0]]):pts;
      for(var i=0;i<all.length-1;i++){ var a=all[i], b=all[i+1], n=Math.max(2,Math.round(Math.hypot(b[0]-a[0],b[1]-a[1])/(lw*9)));
        for(var s=0;s<=n;s++){ var t=s/n, j=lw*(pass?1.1:.6); var x=a[0]+(b[0]-a[0])*t+(r()-.5)*j, y=a[1]+(b[1]-a[1])*t+(r()-.5)*j; if(i===0&&s===0) ctx.moveTo(x,y); else ctx.lineTo(x,y); } }
      ctx.stroke(); } ctx.restore(); }
  function box(x,y,w,h,col,lw,r){ var o=lw*.8; pen([[x-o*r(),y-o],[x+w+o,y-o*r()],[x+w+o*r(),y+h+o],[x-o,y+h+o*r()]],true,col,lw,r); }
  // 색연필 빗금 칠하기
  function hatch(path,col,lw,bare){ if(!bare){ ctx.save(); path(); ctx.strokeStyle='#fff'; ctx.lineWidth=lw*7; ctx.lineJoin='round'; ctx.stroke(); ctx.fillStyle='#fff'; ctx.fill(); ctx.restore(); } // 스티커처럼 흰 테두리
    ctx.save(); path(); ctx.clip(); ctx.fillStyle=col; ctx.globalAlpha=.4; ctx.fill(); ctx.globalAlpha=.9; ctx.strokeStyle=col; ctx.lineWidth=lw*.8;
    var b=ctx.canvas.width+ctx.canvas.height; ctx.beginPath(); for(var d=-b;d<b*2;d+=lw*2.6){ ctx.moveTo(d,0); ctx.lineTo(d-b*3,b*3); } ctx.stroke(); ctx.restore(); }
  // 낙서 스티커: 반짝 선, 하트, 매화 같은 꽃, 별
  function spark(x,y,s,col,lw,r){ [-.9,-.45,0].forEach(function(a){ var c=Math.cos(a-1.57), d=Math.sin(a-1.57); pen([[x+c*s*.45,y+d*s*.45],[x+c*s,y+d*s]],false,col,lw,r); }); }
  function heart(x,y,s,col,ink,lw,r){ var P=function(){ ctx.beginPath(); ctx.moveTo(x,y+s*.35); ctx.bezierCurveTo(x-s*.9,y-s*.25,x-s*.35,y-s*.85,x,y-s*.3); ctx.bezierCurveTo(x+s*.35,y-s*.85,x+s*.9,y-s*.25,x,y+s*.35); };
    hatch(P,col,lw); var pts=[]; for(var k=0;k<=24;k++){ var t=k/24*Math.PI*2, hx=16*Math.pow(Math.sin(t),3), hy=-(13*Math.cos(t)-5*Math.cos(2*t)-2*Math.cos(3*t)-Math.cos(4*t)); pts.push([x+hx*s/30,y+hy*s/30-s*.05]); } pen(pts,true,ink,lw,r); }
  function flower(x,y,s,col,ink,lw,r){ ctx.save(); ctx.fillStyle='#fff'; ctx.beginPath(); ctx.arc(x,y,s*.74+lw*3,0,7); ctx.fill(); ctx.restore(); for(var k=0;k<5;k++){ var a=k/5*Math.PI*2-1.57, px=x+Math.cos(a)*s*.42, py=y+Math.sin(a)*s*.42, rr=s*.32;
      hatch(function(){ ctx.beginPath(); ctx.arc(px,py,rr,0,7); },col,lw,true); var pts=[]; for(var q=0;q<=14;q++){ var b=q/14*Math.PI*2; pts.push([px+Math.cos(b)*rr,py+Math.sin(b)*rr]); } pen(pts,true,ink,lw*.8,r); }
    ctx.save(); ctx.fillStyle=YEL; ctx.beginPath(); ctx.arc(x,y,s*.13,0,7); ctx.fill(); ctx.restore(); }
  function star(x,y,s,col,ink,lw,r){ var pts=[]; for(var k=0;k<10;k++){ var a=k/10*Math.PI*2-1.57, rr=k%2?s*.42:s; pts.push([x+Math.cos(a)*rr,y+Math.sin(a)*rr]); }
    hatch(function(){ ctx.beginPath(); pts.forEach(function(p,i){ i?ctx.lineTo(p[0],p[1]):ctx.moveTo(p[0],p[1]); }); ctx.closePath(); },col,lw); pen(pts,true,ink,lw,r); }
  function line(t,x,y,size,weight,col,align,maxW){ ctx.save(); ctx.fillStyle=col; ctx.font=weight+' '+Math.round(size)+'px '+FONT; ctx.textAlign=align||'left'; ctx.textBaseline='alphabetic';
    var s=String(t); if(maxW) while(s.length>1&&ctx.measureText(s).width>maxW) s=s.slice(0,-2)+'…'; ctx.fillText(s,x,y); var w=ctx.measureText(s).width; ctx.restore(); return w; }
  function when(){ var n=Math.round((new Date(C.end)-new Date(C.start))/864e5); return C.start.replace(/-/g,'.')+' — '+C.end.slice(5).replace('-','.')+' · '+(n?n+'박 '+(n+1)+'일':'당일치기'); }
  // 프레임 --------------------------------------------------------------------------------------------
  // 기본: 여행지 그림(손그림)·흰색·검정·파스텔·테마. 모양: 필름·체크·다이어리·우표. 요즘: 폴라로이드·매거진·구름 하늘·체커보드·리본·영수증·디카 날짜·캠코더·스크랩북 (브랜드 그림 없음)
  // 여행지 모티프: trip.json frames.motifs 로 고른다 — 야타이·매화·탑승권·온천·도자기·눈·드라이브·바다·산
  // 그림은 모두 떨리는 검정 펜선 + 색연필 빗금 + 흰 여백 (사이트 손그림 지침)
  var INK='#1b1b1b', ROUTE=F.route&&F.route.length>1?F.route:[['출발','우리 집'],['도착',NAME]];
  function wavy(x0,x1,y,amp,len,ph){ var pts=[]; for(var x=x0;x<=x1+1;x+=len/8) pts.push([x,y+Math.sin((x-x0)/len*Math.PI*2+(ph||0))*amp]); return pts; }
  function ellPts(x,y,rx,ry,a0,a1,n){ var pts=[]; n=n||28; for(var k=0;k<=n;k++){ var t=a0+(a1-a0)*k/n; pts.push([x+Math.cos(t)*rx,y+Math.sin(t)*ry]); } return pts; }
  function poly(pts){ return function(){ ctx.beginPath(); pts.forEach(function(p,i){ i?ctx.lineTo(p[0],p[1]):ctx.moveTo(p[0],p[1]); }); ctx.closePath(); }; }
  function fillRect(x,y,w,h,col,a){ ctx.save(); ctx.globalAlpha=a==null?1:a; ctx.fillStyle=col; ctx.fillRect(x,y,w,h); ctx.restore(); }
  function lantern(x,y,s,col,lw,r){ var w=s*.42,h=s*.56, cy=y+s*.08+h;
    pen([[x,y-s*.45],[x,y+s*.08]],false,INK,lw,r);
    hatch(function(){ ctx.beginPath(); ctx.ellipse(x,cy,w,h,0,0,7); },col,lw); pen(ellPts(x,cy,w,h,0,Math.PI*2),true,INK,lw,r);
    [-.5,0,.5].forEach(function(o){ var ww=w*Math.sqrt(1-o*o); pen(ellPts(x,cy+o*h,ww,h*.12,0,Math.PI,10),false,INK,lw*.6,r); });
    fillRect(x-w*.5,cy-h-s*.06,w,s*.1,INK); fillRect(x-w*.5,cy+h-s*.04,w,s*.1,INK); }
  function flake(x,y,s,col,lw,r){ for(var k=0;k<3;k++){ var a=k*Math.PI/3+.2, c=Math.cos(a), d=Math.sin(a); pen([[x-c*s,y-d*s],[x+c*s,y+d*s]],false,col,lw,r);
      [-1,1].forEach(function(sg){ var bx=x+c*s*.55*sg, by=y+d*s*.55*sg; [-.7,.7].forEach(function(t){ var e=a+(sg>0?Math.PI:0)+t; pen([[bx,by],[bx+Math.cos(e)*s*.3,by+Math.sin(e)*s*.3]],false,col,lw*.8,r); }); }); } }
  function pine(x,base,s,lw,r,snow){ fillRect(x-s*.05,base-s*.22,s*.1,s*.22,'#5b4334');
    [[.0,.62],[.32,.5],[.6,.36]].forEach(function(t){ var y0=base-s*.18-s*t[0], P=[[x-s*t[1],y0],[x+s*t[1],y0],[x,y0-s*.5]]; hatch(poly(P),'#2f6a45',lw); pen(P,true,INK,lw,r);
      if(snow) pen([[x-s*t[1]*.55,y0-s*.18],[x,y0-s*.46],[x+s*t[1]*.5,y0-s*.2]],false,'#ffffff',lw*2.2,r); }); }
  function car(x,y,s,col,lw,r){ var B=[[x-s*.62,y],[x+s*.62,y],[x+s*.6,y-s*.3],[x+s*.32,y-s*.34],[x+s*.18,y-s*.6],[x-s*.3,y-s*.6],[x-s*.46,y-s*.34],[x-s*.62,y-s*.3]];
    hatch(poly(B),col,lw); pen(B,true,INK,lw,r); pen([[x-s*.24,y-s*.36],[x-s*.18,y-s*.54],[x+s*.12,y-s*.54],[x+s*.2,y-s*.36]],true,INK,lw*.8,r);
    [-.34,.34].forEach(function(o){ ctx.save(); ctx.fillStyle=INK; ctx.beginPath(); ctx.arc(x+o*s,y,s*.15,0,7); ctx.fill(); ctx.fillStyle='#fff'; ctx.beginPath(); ctx.arc(x+o*s,y,s*.05,0,7); ctx.fill(); ctx.restore(); }); }
  function pin(x,y,s,col,lw,r){ var P=[]; for(var k=0;k<=20;k++){ var t=Math.PI*.8+k/20*Math.PI*1.4; P.push([x+Math.cos(t)*s*.5,y-s*1.05+Math.sin(t)*s*.5]); } P.push([x,y]);
    hatch(poly(P),col,lw); pen(P,true,INK,lw,r); ctx.save(); ctx.fillStyle='#fff'; ctx.beginPath(); ctx.arc(x,y-s*1.05,s*.17,0,7); ctx.fill(); ctx.restore(); }
  function onsenMark(x,y,s,col,lw,r){ hatch(function(){ ctx.beginPath(); ctx.ellipse(x,y,s*.62,s*.34,0,0,7); },col,lw); pen(ellPts(x,y,s*.62,s*.34,-.35,Math.PI+.35),false,INK,lw*1.2,r);
    [-.3,0,.3].forEach(function(o){ var P=[]; for(var k=0;k<=10;k++){ var t=k/10; P.push([x+o*s+Math.sin(t*Math.PI*2)*s*.08,y-s*.12-t*s*.85]); } pen(P,false,INK,lw*1.2,r); }); }
  function vessel(x,base,s,kind,col,lw,r){ var prof=kind==='jar'?[[.12,0],[.32,.06],[.48,.3],[.5,.5],[.44,.72],[.26,.86],[.18,.9],[.2,.98]]
      :kind==='bottle'?[[.15,0],[.17,.12],[.24,.4],[.36,.66],[.4,.8],[.34,.9],[.14,.97],[.1,1.02],[.13,1.08]]
      :[[.18,0],[.2,.06],[.36,.18],[.42,.36]];
    var R=prof.map(function(p){ return [x+p[0]*s,base-p[1]*s]; }), L=prof.slice().reverse().map(function(p){ return [x-p[0]*s,base-p[1]*s]; }), P=R.concat(L);
    hatch(poly(P),col,lw); pen(P,true,INK,lw,r);
    if(kind==='bottle'){ [.5,.68].forEach(function(t){ ctx.save(); ctx.strokeStyle=INK; ctx.lineWidth=lw*.7; ctx.beginPath(); ctx.arc(x,base-t*s,s*.06,0,7); ctx.stroke(); ctx.restore(); }); } }
  function barcode(x,y,w,h,r){ ctx.save(); ctx.fillStyle=INK; for(var cx=x;cx<x+w;){ var bw=(1+Math.floor(r()*3))*w/120; if(r()>.35) ctx.fillRect(cx,y,bw,h); cx+=bw+w/150; } ctx.restore(); }
  function twig(x,y,a,len,d,lw,r,out){ var pts=[[x,y]], cx=x, cy=y; for(var i=1;i<=4;i++){ a+=(r()-.5)*.45; cx+=Math.cos(a)*len/4; cy+=Math.sin(a)*len/4; pts.push([cx,cy]); }
    pen(pts,false,'#3a2a22',lw*(1.1+d*.9),r); out.push([cx,cy,d]); if(d>0){ out.push([pts[1][0],pts[1][1],-1]); twig(pts[2][0],pts[2][1],a-.75,len*.55,d-1,lw,r,out); twig(pts[3][0],pts[3][1],a+.65,len*.45,d-1,lw,r,out); } }
  function ume(x,y,a,len,G){ var out=[]; twig(x,y,a,len,2,G.lw,G.r,out); out.forEach(function(p,i){ var s=G.W*(p[2]<0?.022:.034);
      if(p[2]<0||i%3===2){ ctx.save(); ctx.fillStyle='#e0577f'; ctx.beginPath(); ctx.arc(p[0],p[1],s*.35,0,7); ctx.fill(); ctx.restore(); }
      else flower(p[0],p[1],s,i%2?'#f19db5':'#fbd0dc',INK,G.lw*.8,G.r); }); }
  function stdFoot(G,pad){ var f=G.f, x=G.mx+G.lw+(pad||0), by=G.top+G.fh*.42, big=G.W*(G.strip?.064:.05);
    var nw=line(NAME,x,by,big,800,f.ink,'left',G.W*.55);
    if(f.pen) pen([[x,by+G.W*.016],[x+nw*.6,by+G.W*.022],[x+nw+G.W*.015,by+G.W*.012]],false,f.uline||ACC,G.lw*2,G.r);
    line(when(),x,by+G.W*(G.strip?.058:.044),G.W*(G.strip?.03:.024),600,f.sub,'left',G.W*.55);
    return by; }
  function dots(G,by){ var d=G.W*(G.strip?.022:.017); ctx.save(); ctx.fillStyle=G.f.dot||ACC; ctx.beginPath(); ctx.arc(G.W-G.mx-d,by-d*1.2,d,0,7); ctx.fill(); ctx.globalAlpha=.55; ctx.beginPath(); ctx.arc(G.W-G.mx-d*3.4,by-d*1.2,d,0,7); ctx.fill(); ctx.restore(); }
  // 요즘 스타일 프레임용 도구
  var SERIF='"AppleMyungjo","Noto Serif KR","Nanum Myeongjo",Georgia,serif', MONO='ui-monospace,Menlo,"Courier New",monospace', HAND='"Nanum Pen Script","Gaegu",'+FONT;
  function withFont(fnt,fn){ var o=FONT; FONT=fnt; try{ fn(); } finally{ FONT=o; } }
  function nDays(){ return Math.max(0,Math.round((new Date(C.end)-new Date(C.start))/864e5)); }
  function nights(){ var n=nDays(); return n?n+'박 '+(n+1)+'일':'당일치기'; }
  function who(){ var t=(C.travelers||[]).map(function(v){ return v.name; }); return t.length?t.join(' · '):'우리'; }
  function dayOf(k,raw){ var d=new Date(C.start+'T00:00:00'); d.setDate(d.getDate()+Math.min(nDays(),Math.round(k*nDays()/3)));
    var iso=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); return raw?iso:(d.getMonth()+1)+'월 '+d.getDate()+'일'; }
  function dash(x0,x1,y,lw){ ctx.save(); ctx.setLineDash([lw*3,lw*2.5]); ctx.strokeStyle='rgba(0,0,0,.55)'; ctx.lineWidth=lw*.9; ctx.beginPath(); ctx.moveTo(x0,y); ctx.lineTo(x1,y); ctx.stroke(); ctx.restore(); }
  // 구름: 같은 동그라미를 굵게 긋고 흰색으로 덮어 바깥 선만 남긴다
  function cloud(x,y,s,lw){ var B=[[-.5,.02,.3],[-.18,-.16,.38],[.2,-.08,.33],[.5,.06,.24]], sh=function(){ B.forEach(function(b){ ctx.moveTo(x+b[0]*s+b[2]*s,y+b[1]*s); ctx.arc(x+b[0]*s,y+b[1]*s,b[2]*s,0,7); }); ctx.rect(x-s*.5,y,s,s*.26); };
    ctx.save(); ctx.beginPath(); sh(); ctx.lineWidth=lw*2.4; ctx.strokeStyle=INK; ctx.lineJoin='round'; ctx.stroke(); ctx.fillStyle='#fff'; ctx.fill(); ctx.restore(); }
  function bow(x,y,s,col,lw,r){ [-1,1].forEach(function(d){ var L=[[x,y],[x+d*s*.3,y-s*.36],[x+d*s*.56,y-s*.42],[x+d*s*.66,y-s*.18],[x+d*s*.6,y+s*.12],[x+d*s*.36,y+s*.2]]; hatch(poly(L),col,lw); pen(L,true,INK,lw,r);
      var T=[[x+d*s*.06,y+s*.08],[x+d*s*.4,y+s*.8],[x+d*s*.24,y+s*.72],[x+d*s*.14,y+s*.86],[x-d*s*.04,y+s*.12]]; hatch(poly(T),col,lw); pen(T,true,INK,lw,r); });
    hatch(function(){ ctx.beginPath(); ctx.ellipse(x,y,s*.13,s*.16,0,0,7); },col,lw); pen(ellPts(x,y,s*.13,s*.16,0,Math.PI*2,14),true,INK,lw,r); }
  // 흑백 사진 (영수증): canvas filter 가 없는 사파리에서도 되도록 픽셀을 직접 바꾼다
  function mono(q){ try{ var x=Math.round(q[0]), y=Math.round(q[1]), d=ctx.getImageData(x,y,Math.round(q[2]),Math.round(q[3])), a=d.data;
    for(var i=0;i<a.length;i+=4){ var v=a[i]*.3+a[i+1]*.59+a[i+2]*.11; v=Math.min(255,(v-128)*1.12+132); a[i]=a[i+1]=a[i+2]=v; } ctx.putImageData(d,x,y); }catch(e){} }
  var FR={
    trip:{t:'여행지 그림',sw:'#fffdf8',bg:'#fffdf8',ink:INK,sub:PRI,empty:'#f1efe9',r:0,pen:true},
    // ── 여행지 모티프
    yatai:{t:'야타이',sw:PRI,bg:'#fbf4e8',ink:INK,sub:'#8a3b2a',empty:'#eee5d4',r:0,pen:true,uline:'#d4442c',hd:[.19,.13],
      head:function(G){ var y=G.m*.72, x0=G.mx-G.lw*4, x1=G.W-G.mx+G.lw*4, hh=G.y0-G.g*1.1-y, txt=NAME.replace(/\s/g,''), n=Math.min(Math.max(txt.length,4),6), pw=(x1-x0)/n, gap=G.lw*2.4;
        for(var i=0;i<n;i++){ var px=x0+i*pw+gap/2, w=pw-gap, ph=hh*(i%2?.95:1), j=i-Math.floor((n-txt.length)/2), ch=txt.length<=n?(txt[j]||''):'';
          fillRect(px,y,w,ph,PRI); pen([[px,y],[px,y+ph],[px+w,y+ph],[px+w,y]],false,INK,G.lw,G.r);
          if(ch){ var S=Math.min(w*.6,ph*.5); line(ch,px+w/2,y+ph*.55+S*.36,S,800,'#fffaf0','center'); } }
        if(txt.length>n) line(NAME,G.W/2,y+hh*.62,hh*.36,800,'#fffaf0','center',x1-x0-G.lw*10);
        pen([[x0-G.lw*8,y],[x1+G.lw*8,y]],false,'#5b4334',G.lw*3,G.r); },
      side:function(G){ var s=G.W*(G.strip?.085:.065); lantern(G.W-G.mx-s*.5,G.top+s*.3,s,'#d4442c',G.lw,G.r); lantern(G.W-G.mx-s*1.6,G.top+s*.55,s*.85,'#d4442c',G.lw,G.r); }},
    ume:{t:'매화',sw:'#f19db5',bg:'#fffdf8',ink:INK,sub:'#b23a5b',empty:'#f3eee8',r:0,pen:true,uline:'#e0577f',side:function(){},
      deco:function(G){ var q0=G.rects[0]; ume(-G.lw*2,q0[1]+q0[3]*.04,.42,G.W*(G.strip?.36:.26),G); ume(G.W+G.lw*2,G.H-G.m*.3,Math.PI+.62,G.W*(G.strip?.42:.3),G); }},
    ticket:{t:F.intl?'탑승권':'승차권',sw:'#f2ede1',bg:'#f2ede1',ink:INK,sub:PRI,empty:'#e4ddcc',r:.01,hd:[.12,.09],fh:[330,230],
      head:function(G){ fillRect(0,0,G.W,G.y0-G.g*.9,PRI); var y=(G.y0-G.g*.9)*.62;
        line(F.intl?'BOARDING PASS':'TICKET',G.mx,y,G.W*.034,800,'#fffaf0','left'); line(F.intl?'탑승권':'승차권',G.W-G.mx,y,G.W*.034,700,'rgba(255,250,240,.8)','right'); },
      foot:function(G){ var t=G.top, fh=G.fh, W=G.W, x0=G.mx, x1=W-G.mx; ctx.save(); ctx.setLineDash([G.lw*3,G.lw*3]); ctx.strokeStyle='rgba(0,0,0,.35)'; ctx.lineWidth=G.lw; ctx.beginPath(); ctx.moveTo(0,t+fh*.06); ctx.lineTo(W,t+fh*.06); ctx.stroke(); ctx.restore();
        var big=W*(G.strip?.1:.075), cy=t+fh*(G.strip?.42:.44), a=ROUTE[0], b=ROUTE[ROUTE.length-1];
        var aw=line(a[0],x0,cy,big,800,INK,'left'), bw=line(b[0],x1*.62+x0*.38,cy,big,800,INK,'left'), ax=x0+aw+W*.03, bx=x1*.62+x0*.38-W*.03;
        pen([[ax,cy-big*.35],[bx,cy-big*.35]],false,INK,G.lw*1.6,G.r); pen([[bx-W*.025,cy-big*.35-W*.018],[bx,cy-big*.35],[bx-W*.025,cy-big*.35+W*.018]],false,INK,G.lw*1.6,G.r);
        line(a[1],x0,cy+W*.04,W*.026,600,PRI,'left'); line(b[1],x1*.62+x0*.38,cy+W*.04,W*.026,600,PRI,'left');
        var iy=t+fh*(G.strip?.74:.78), tr=(C.travelers||[]).map(function(v){return v.name}).join(' · ')||'둘이서', cols=[['날짜',C.start.replace(/-/g,'.')],['승객',tr],['일정',when().split(' · ')[1]||'']];
        cols.forEach(function(c,i){ var x=x0+i*(x1-x0)*.2; line(c[0],x,iy,W*.02,600,'rgba(0,0,0,.5)','left'); line(c[1],x,iy+W*.036,W*.026,700,INK,'left',(x1-x0)*.19); });
        barcode(x1-W*(G.strip?.3:.24),iy-W*.03,W*(G.strip?.3:.24),W*.075,G.r); }},
    onsen:{t:'온천',sw:'#bfe0dc',bg:'#f1f7f6',ink:INK,sub:'#2e7480',empty:'#e1ecea',r:0,pen:true,uline:'#3f9aa6',fh:[250,190],
      side:function(G,by){ var s=G.W*(G.strip?.1:.075); onsenMark(G.W-G.mx-s*.7,by-s*.05,s,'#d4442c',G.lw,G.r); },
      deco:function(G){ var y=G.H-G.m*.55, P=wavy(-10,G.W+10,y,G.lw*3,G.W/6); hatch(poly(P.concat([[G.W+10,G.H+5],[-10,G.H+5]])),'#3f9aa6',G.lw,true); pen(P,false,INK,G.lw,G.r);
        pen(wavy(G.W*.08,G.W*.42,y-G.lw*9,G.lw*1.6,G.W/9,1),false,'#3f9aa6',G.lw*.9,G.r); }},
    pottery:{t:'도자기',sw:'#9cc3b5',bg:'#f6f3ea',ink:INK,sub:'#3f6f62',empty:'#e9e4d6',r:0,pen:true,uline:'#7fa99b',side:function(){},fh:[260,200],
      deco:function(G){ var i=G.m*.4; [0,G.lw*3.5].forEach(function(o){ box(i+o,i+o,G.W-2*(i+o),G.H-2*(i+o),'#7fa99b',G.lw*.8,G.r); });
        var s=G.W*(G.strip?.13:.1), base=G.H-G.m*.75; vessel(G.W-G.mx-s*.45,base,s,'jar','#ffffff',G.lw,G.r); vessel(G.W-G.mx-s*1.25,base,s*1.15,'bottle','#9cc3b5',G.lw,G.r); vessel(G.W-G.mx-s*1.95,base,s*.9,'cup','#e7c9a5',G.lw,G.r); }},
    snow:{t:'눈 오는 날',sw:'#dde7f1',bg:'#fbfcfe',ink:INK,sub:'#3a5a8c',empty:'#edf1f6',r:0,pen:true,uline:'#5b8fd0',side:function(){},
      deco:function(G){ var s=G.W*.022, R=rng(5); for(var k=0;k<16;k++){ var x=R()*G.W, y=R()*G.H; if(G.rects.some(function(q){ return x>q[0]-s&&x<q[0]+q[2]+s&&y>q[1]-s&&y<q[1]+q[3]+s; })) continue; if(y>G.top&&x<G.W*.6) continue; flake(x,y,s*(.6+R()*.6),'#5b8fd0',G.lw*.8,G.r); }
        var base=G.H-G.m*.6, ps=G.W*(G.strip?.14:.1); pen(wavy(G.W*.55,G.W-G.mx*.3,base,G.lw,G.W/5),false,INK,G.lw,G.r); pine(G.W-G.mx-ps*.4,base,ps,G.lw,G.r,true); pine(G.W-G.mx-ps*1.05,base,ps*.75,G.lw,G.r,true); }},
    road:{t:'드라이브',sw:'#f6dd8a',bg:'#fffdf8',ink:INK,sub:PRI,empty:'#f1efe9',r:0,pen:true,side:function(){},fh:[300,230],
      deco:function(G){ var y=G.H-G.m*.5-G.fh*.18, x0=G.mx, x1=G.W-G.mx, P=wavy(x0,x1,y,G.fh*.06,(x1-x0)*.9);
        ctx.save(); ctx.strokeStyle='#d8d4ca'; ctx.lineWidth=G.W*.035; ctx.lineCap='round'; ctx.beginPath(); P.forEach(function(p,i){ i?ctx.lineTo(p[0],p[1]):ctx.moveTo(p[0],p[1]); }); ctx.stroke();
        ctx.setLineDash([G.W*.018,G.W*.018]); ctx.strokeStyle=YEL; ctx.lineWidth=G.lw*1.3; ctx.stroke(); ctx.restore();
        var n=ROUTE.length; ROUTE.forEach(function(s,i){ var t=n>1?i/(n-1):0, p=P[Math.round(t*(P.length-1))]; pin(p[0],p[1]-G.W*.01,G.W*.04,i===n-1?ACC:PRI,G.lw,G.r); line(s[1],p[0],p[1]+G.W*.05,G.W*.022,700,G.f.sub,i===0?'left':i===n-1?'right':'center'); });
        var c=P[Math.round(P.length*.68)]; car(c[0],c[1]-G.W*.004,G.W*.075,ACC,G.lw,G.r); }},
    sea:{t:'바다',sw:'#bcd9ea',bg:'#f5f9fb',ink:INK,sub:'#1f5f7a',empty:'#e5eef2',r:0,pen:true,uline:'#3b8fbf',side:function(){},fh:[260,200],
      deco:function(G){ var lx=G.W-G.mx-G.W*.06, lb=G.H-G.m*.5-G.W*.03, lh=G.W*(G.strip?.17:.12), lwid=G.W*.035;
        var L=[[lx-lwid,lb],[lx+lwid,lb],[lx+lwid*.6,lb-lh],[lx-lwid*.6,lb-lh]]; ctx.save(); poly(L)(); ctx.fillStyle='#fff'; ctx.fill(); ctx.clip(); for(var k=0;k<3;k++) fillRect(lx-lwid,lb-lh*(k*2+1)/6,lwid*2,lh/6,'#d4442c',.85); ctx.restore(); pen(L,true,INK,G.lw,G.r);
        pen([[lx-lwid*.8,lb-lh],[lx,lb-lh-lwid*.9],[lx+lwid*.8,lb-lh]],true,INK,G.lw,G.r);
        [0,1].forEach(function(k){ var y=G.H-G.m*.55+k*G.lw*6, P=wavy(-10,G.W+10,y,G.lw*3.2,G.W/7,k*2); hatch(poly(P.concat([[G.W+10,G.H+5],[-10,G.H+5]])),k?'#1f5f7a':'#3b8fbf',G.lw,true); pen(P,false,INK,G.lw,G.r); });
        [[.55,.3],[.63,.18],[.7,.36]].forEach(function(b){ var x=G.W*b[0], y=G.top+G.fh*b[1], s=G.W*.018; pen([[x-s,y],[x-s*.4,y-s*.5],[x,y]],false,INK,G.lw,G.r); pen([[x,y],[x+s*.4,y-s*.5],[x+s,y]],false,INK,G.lw,G.r); }); }},
    mountain:{t:'산',sw:'#cfe0c9',bg:'#fbfbf6',ink:INK,sub:'#2c5536',empty:'#ecece4',r:0,pen:true,uline:'#4f7a4f',side:function(){},fh:[280,210],
      deco:function(G){ var base=G.H-G.m*.35, x0=G.W*.42, h=G.fh*.55;
        var back=[[x0,base],[x0+G.W*.12,base-h*.55],[x0+G.W*.2,base-h*.4],[x0+G.W*.33,base-h],[x0+G.W*.45,base-h*.5],[G.W+5,base-h*.7],[G.W+5,base]];
        hatch(poly(back),'#8fa6b8',G.lw,true); pen(back.slice(0,6),false,INK,G.lw,G.r);
        pen([[x0+G.W*.29,base-h*.82],[x0+G.W*.33,base-h],[x0+G.W*.37,base-h*.8]],false,'#fff',G.lw*3,G.r);
        var front=[[x0-G.W*.05,base],[x0+G.W*.18,base-h*.35],[x0+G.W*.3,base-h*.22],[G.W+5,base-h*.42],[G.W+5,base]]; hatch(poly(front),'#4f7a4f',G.lw); pen(front.slice(0,4),false,INK,G.lw,G.r);
        pine(G.W-G.mx-G.W*.03,base-h*.3,G.W*.06,G.lw,G.r); pine(G.W-G.mx-G.W*.09,base-h*.26,G.W*.05,G.lw,G.r); }},
    // ── 모양 (네컷 시안에서 흔한 스타일)
    film:{t:'필름',sw:'#151515',bg:'#151515',ink:'#f4f1ea',sub:'#f0a33c',empty:'#262626',r:0,mx:[.12,.09],dot:'#f0a33c',
      bgfn:function(G){ var hw=G.mx*.36, hh=G.W*.024, step=G.W*.055; ctx.save(); ctx.fillStyle='#efebe2';
        for(var y=G.m*.35;y<G.H-hh;y+=step){ [G.mx*.32,G.W-G.mx*.32-hw].forEach(function(x){ rr(x,y,hw,hh,hh*.25); ctx.fill(); }); } ctx.restore(); },
      over:function(q,k,G){ ctx.save(); ctx.translate(G.W-G.mx*.18,q[1]+q[3]*.5); ctx.rotate(Math.PI/2); line(((k*6+12)%36)+(k%2?'A':'')+'  ▸',0,0,G.W*.02,700,'#f0a33c','center'); ctx.restore(); }},
    check:{t:'체크',sw:ACC,bg:'#ffffff',ink:INK,sub:PRI,empty:'#f3f1ee',r:0,fpad:24,
      bgfn:function(G){ var s=G.W*.09, w=G.W*.045; for(var x=0;x<G.W;x+=s) fillRect(x,0,w,G.H,ACC,.16); for(var y=0;y<G.H;y+=s) fillRect(0,y,G.W,w,ACC,.16); },
      under:function(q,k,G){ var p=G.lw*5; fillRect(q[0]-p,q[1]-p,q[2]+2*p,q[3]+2*p,'#fff'); },
      foot:function(G){ var y=G.top+G.fh*.1, h=G.fh*.72; fillRect(G.mx,y,G.W-2*G.mx,h,'#fff'); box(G.mx,y,G.W-2*G.mx,h,INK,G.lw,G.r); var by=stdFoot(G,G.W*.03); dots(G,by); }},
    tape:{t:'다이어리',sw:'#f6dd8a',bg:'#fdfcf7',ink:INK,sub:PRI,empty:'#efede6',r:0,pen:true,side:function(G,by){ heart(G.W-G.mx-G.W*.05,by-G.W*.03,G.W*.05,ACC,INK,G.lw,G.r); },
      bgfn:function(G){ var s=G.W*.04; ctx.save(); ctx.strokeStyle='#dde5ee'; ctx.lineWidth=G.lw*.6; ctx.beginPath(); for(var x=s/2;x<G.W;x+=s){ ctx.moveTo(x,0); ctx.lineTo(x,G.H); } for(var y=s/2;y<G.H;y+=s){ ctx.moveTo(0,y); ctx.lineTo(G.W,y); } ctx.stroke(); ctx.restore(); },
      over:function(q,k,G){ var cols=['#f6c3cf','#f6dd8a','#c9d3ec','#cfe6d3'], tw=G.W*.16, th=G.W*.042;
        [[q[0]+G.lw*4,q[1]+G.lw*2,-.5],[q[0]+q[2]-G.lw*4,q[1]+q[3]-G.lw*2,-.5]].forEach(function(t,i){ if(i&&k%2===0) return; ctx.save(); ctx.translate(t[0],t[1]); ctx.rotate(t[2]); ctx.globalAlpha=.82; ctx.fillStyle=cols[(k+i)%4];
          ctx.beginPath(); ctx.moveTo(-tw/2,-th/2); for(var z=0;z<=6;z++) ctx.lineTo(tw/2+(z%2?G.lw*1.5:0),-th/2+th*z/6); for(z=0;z<=6;z++) ctx.lineTo(-tw/2-(z%2?G.lw*1.5:0),th/2-th*z/6); ctx.closePath(); ctx.fill();
          ctx.globalAlpha=.35; ctx.strokeStyle='#fff'; ctx.lineWidth=G.lw*.8; ctx.beginPath(); for(var x=-tw/2+G.lw*4;x<tw/2;x+=G.lw*5){ ctx.moveTo(x,-th/2); ctx.lineTo(x,th/2); } ctx.stroke(); ctx.restore(); }); }},
    stamp:{t:'우표',sw:'#efe9dc',bg:'#efe9dc',ink:INK,sub:'#8a3b2a',empty:'#f4f1ea',r:0,
      under:function(q,k,G){ var p=G.lw*7, x=q[0]-p, y=q[1]-p, w=q[2]+2*p, h=q[3]+2*p, d=G.lw*7, rad=G.lw*2.2; fillRect(x,y,w,h,'#fff'); ctx.save(); ctx.fillStyle=G.f.bg;
        for(var i=x;i<=x+w;i+=d){ ctx.beginPath(); ctx.arc(i,y,rad,0,7); ctx.arc(i,y+h,rad,0,7); ctx.fill(); } for(var j=y;j<=y+h;j+=d){ ctx.beginPath(); ctx.arc(x,j,rad,0,7); ctx.arc(x+w,j,rad,0,7); ctx.fill(); } ctx.restore(); },
      side:function(G,by){ var R=G.W*(G.strip?.09:.07), cx=G.W-G.mx-R*1.1, cy=G.top+G.fh*.42; ctx.save(); ctx.globalAlpha=.72;
        pen(ellPts(cx,cy,R,R,0,Math.PI*2,36),true,'#3b3b46',G.lw*1.2,G.r); pen(ellPts(cx,cy,R*.78,R*.78,0,Math.PI*2,32),true,'#3b3b46',G.lw*.8,G.r);
        line(NAME,cx,cy-R*.12,R*.28,800,'#3b3b46','center',R*1.4); line(C.start.replace(/-/g,'.'),cx,cy+R*.3,R*.2,700,'#3b3b46','center');
        for(var k=0;k<3;k++) pen(wavy(cx-R*3.4,cx-R*1.15,cy-R*.4+k*R*.4,R*.08,R*.7),false,'#3b3b46',G.lw,G.r); ctx.restore(); }},
    // ── 요즘 (사진관·SNS에서 많이 보이는 네컷 스타일. 브랜드 로고·그림은 넣지 않음)
    polaroid:{t:'폴라로이드',sw:'#ffffff',bg:'#ece7de',ink:INK,sub:'#6b6257',empty:'#e4dfd5',r:0,gp:[96,104],fh:[200,170],
      under:function(q,k,G){ var p=G.lw*6, bm=G.g-p-G.lw*4; ctx.save(); ctx.shadowColor='rgba(0,0,0,.18)'; ctx.shadowBlur=G.lw*6; ctx.shadowOffsetY=G.lw*2; fillRect(q[0]-p,q[1]-p,q[2]+2*p,q[3]+p+bm,'#fff'); ctx.restore();
        withFont(HAND,function(){ line(k===0?NAME:dayOf(k),q[0]+G.lw*2,q[1]+q[3]+bm*.68,G.W*(G.strip?.034:.028),700,'#4a4540','left',q[2]*.7); line((k+1)+'/4',q[0]+q[2],q[1]+q[3]+bm*.68,G.W*.024,600,'#8b8378','right'); }); }},
    magazine:{t:'매거진',sw:'#d7263d',bg:'#ffffff',ink:INK,sub:'#d7263d',empty:'#f1f1f1',r:0,hd:[.23,.17],fh:[250,200],
      head:function(G){ var x0=G.mx, x1=G.W-G.mx, y=G.y0-G.g*1.2;
        line('SPECIAL ISSUE · '+C.start.slice(0,7).replace('-','.'),x0,G.m*.95,G.W*.022,700,'#d7263d','left'); line('VOL. '+(Number(C.start.slice(5,7))),x1,G.m*.95,G.W*.022,700,INK,'right');
        withFont(SERIF,function(){ line(NAME,x0-G.lw,y-G.W*.022,G.W*(G.strip?.17:.12),900,INK,'left',x1-x0); });
        fillRect(x0,y,x1-x0,G.lw*1.4,INK); fillRect(x0,y+G.lw*3,x1-x0,G.lw*.6,INK); },
      foot:function(G){ var x0=G.mx, x1=G.W-G.mx, t=G.top, big=G.W*(G.strip?.052:.04);
        withFont(SERIF,function(){ line(who()+'의',x0,t+G.fh*.32,big*.62,700,'#d7263d','left'); line(nights()+' 여행 기록',x0,t+G.fh*.32+big*1.1,big,900,INK,'left',(x1-x0)*.62); });
        line(when().split(' · ')[0],x0,t+G.fh*.32+big*1.9,G.W*.024,600,'#555','left');
        barcode(x1-G.W*.2,t+G.fh*.2,G.W*.2,G.fh*.36,G.r); line('₩0 · 추억은 무료',x1,t+G.fh*.2+G.fh*.36+G.W*.03,G.W*.02,700,INK,'right'); }},
    sky:{t:'구름 하늘',sw:'#a9d4f5',bg:'#a9d4f5',ink:'#123b6b',sub:'#1d4f86',empty:'#d6ebfa',r:.01,uline:'#ffffff',
      under:function(q){ var p=q[2]*.018; fillRect(q[0]-p,q[1]-p,q[2]+2*p,q[3]+2*p,'#fff'); },
      side:function(G,by){ cloud(G.W-G.mx-G.W*.1,by-G.W*.03,G.W*.15,G.lw); },
      deco:function(G){ G.rects.forEach(function(q,k){ var s=G.W*(G.strip?.13:.1); if(k%2===0) cloud(q[0]+s*.2,q[1]+q[3]-s*.1,s,G.lw); else cloud(q[0]+q[2]-s*.15,q[1]+s*.15,s*.85,G.lw); }); }},
    checker:{t:'체커보드',sw:'#cdbff0',bg:'#ffffff',ink:INK,sub:'#5a4a9c',empty:'#f3f1fa',r:0,pen:true,
      bgfn:function(G){ var s=G.W/15; for(var y=0,i=0;y<G.H;y+=s,i++) for(var x=(i%2)*s;x<G.W;x+=2*s) fillRect(x,y,s,s,'#cdbff0'); },
      under:function(q,k,G){ var p=G.lw*5; fillRect(q[0]-p,q[1]-p,q[2]+2*p,q[3]+2*p,'#fff'); },
      foot:function(G){ var y=G.top+G.fh*.1, h=G.fh*.72; fillRect(G.mx,y,G.W-2*G.mx,h,'#fff'); box(G.mx,y,G.W-2*G.mx,h,INK,G.lw,G.r); var by=stdFoot(G,G.W*.03); heart(G.W-G.mx-G.W*.06,by-G.W*.025,G.W*.045,'#9b87e0',INK,G.lw,G.r); }},
    ribbon:{t:'리본',sw:'#f6c3cf',bg:'#fdf0f3',ink:'#4a2330',sub:'#c2416a',empty:'#f8e3e9',r:.012,pen:true,uline:'#e8829f',
      over:function(q,k,G){ var s=G.W*(G.strip?.12:.09); bow(k%2?q[0]+q[2]-s*.25:q[0]+s*.25,q[1]+s*.1,s,'#f39ab5',G.lw,G.r); },
      side:function(G,by){ bow(G.W-G.mx-G.W*.07,by-G.W*.04,G.W*.07,'#f39ab5',G.lw,G.r); }},
    receipt:{t:'영수증',sw:'#fbfaf6',bg:'#d9d6cf',ink:INK,sub:'#555',empty:'#ecebe6',r:0,hd:[.15,.11],fh:[420,400],mono:true,
      bgfn:function(G){ var i=G.W*.025, z=G.W*.02, P=[]; for(var x=i;x<=G.W-i+.1;x+=z) P.push([x,(Math.round((x-i)/z)%2)?z*.6:0]); var Q=P.map(function(p){ return [p[0],G.H-p[1]]; }).reverse();
        ctx.save(); poly(P.concat(Q))(); ctx.fillStyle='#fbfaf6'; ctx.shadowColor='rgba(0,0,0,.12)'; ctx.shadowBlur=G.lw*4; ctx.fill(); ctx.restore(); },
      head:function(G){ withFont(MONO,function(){ var c=G.W/2; line('*** TRAVEL RECEIPT ***',c,G.m*1.15,G.W*(G.strip?.042:.032),800,INK,'center');
        line('NO.'+C.start.replace(/-/g,'').slice(2)+'  '+C.start.replace(/-/g,'.')+'  '+(C.travelers||[]).length+'명',c,G.m*1.15+G.W*.045,G.W*.022,600,'#555','center'); dash(G.mx,G.W-G.mx,G.y0-G.g*.6,G.lw); }); },
      foot:function(G){ withFont(MONO,function(){ var x0=G.mx, x1=G.W-G.mx, y=G.top+G.W*.035, step=G.W*(G.strip?.046:.036), fs=G.W*(G.strip?.026:.021);
        dash(x0,x1,G.top,G.lw);
        [['여행지',NAME],['기간',when().split(' · ')[0]],['일정',nights()],['함께',who()]].forEach(function(row,i){ line(row[0],x0,y+step*(i+.6),fs,600,INK,'left'); line(row[1],x1,y+step*(i+.6),fs,700,INK,'right',(x1-x0)*.6); });
        var ty=y+step*4.6; dash(x0,x1,ty-step*.55,G.lw); line('TOTAL',x0,ty+step*.2,fs*1.3,800,INK,'left'); line('추억 ∞',x1,ty+step*.2,fs*1.3,800,INK,'right');
        barcode(G.W/2-G.W*.22,ty+step*.75,G.W*.44,G.W*.05,G.r); line('THANK YOU · 또 와요',G.W/2,ty+step*.75+G.W*.085,fs*.85,600,'#555','center'); }); }},
    digicam:{t:'디카 날짜',sw:'#ff8a1f',bg:'#f7f5f0',ink:INK,sub:'#7a6a55',empty:'#ebe7df',r:0,dot:'#ff8a1f',
      over:function(q,k,G){ if(!slots[k]) return; withFont(MONO,function(){ ctx.save(); ctx.shadowColor='rgba(255,120,20,.85)'; ctx.shadowBlur=G.lw*3; var d=dayOf(k,1);
        line("'"+d.slice(2,4)+' '+d.slice(5,7)+' '+d.slice(8,10),q[0]+q[2]-G.lw*5,q[1]+q[3]-G.lw*5,G.W*(G.strip?.042:.034),700,'#ff9a2e','right'); ctx.restore(); }); }},
    camcorder:{t:'캠코더',sw:'#0e0e0e',bg:'#0e0e0e',ink:'#f5f5f7',sub:'rgba(235,235,245,.62)',empty:'#1e1e1e',r:0,dot:'#ff3b30',
      over:function(q,k,G){ var c=G.lw*7, L=G.W*.045, x0=q[0]+c, y0=q[1]+c, x1=q[0]+q[2]-c, y1=q[1]+q[3]-c, fs=G.W*(G.strip?.03:.024);
        ctx.save(); ctx.strokeStyle='rgba(255,255,255,.9)'; ctx.lineWidth=G.lw*1.2; ctx.beginPath();
        [[x0,y0,1,1],[x1,y0,-1,1],[x0,y1,1,-1],[x1,y1,-1,-1]].forEach(function(a){ ctx.moveTo(a[0]+a[2]*L,a[1]); ctx.lineTo(a[0],a[1]); ctx.lineTo(a[0],a[1]+a[3]*L); }); ctx.stroke();
        withFont(MONO,function(){ var ty=y0+fs*1.5; ctx.fillStyle='#ff3b30'; ctx.beginPath(); ctx.arc(x0+fs*.9,ty-fs*.35,fs*.34,0,7); ctx.fill(); line('REC',x0+fs*1.5,ty,fs,800,'#fff','left');
          ctx.strokeStyle='#fff'; ctx.lineWidth=G.lw; ctx.strokeRect(x1-fs*2.6,ty-fs*.8,fs*2.2,fs*.9); fillRect(x1-fs*.4,ty-fs*.55,fs*.2,fs*.4,'#fff'); fillRect(x1-fs*2.4,ty-fs*.62,fs*1.3,fs*.55,'#fff');
          line('00:0'+k+':'+String(12+k*7)+':0'+(k*3%10),x0+fs*.4,y1-fs*.6,fs*.9,700,'#fff','left'); line(dayOf(k,1).replace(/-/g,'.'),x1-fs*.4,y1-fs*.6,fs*.8,600,'rgba(255,255,255,.85)','right'); });
        ctx.restore(); }},
    scrap:{t:'스크랩북',sw:'#d8c4a0',bg:'#d8c4a0',ink:'#3b2a1a',sub:'#6b4f2f',empty:'#efe6d6',r:0,gp:[64,70],mx:[.08,.06],uline:'#b5522f',
      bgfn:function(G){ var R=rng(9); ctx.save(); ctx.fillStyle='rgba(90,60,30,.07)'; for(var k=0;k<500;k++){ ctx.fillRect(R()*G.W,R()*G.H,G.lw*.8,G.lw*.8); } ctx.restore(); },
      under:function(q,k,G){ var p=G.lw*(G.strip?9:7), R=rng(31+k), P=[], st=G.lw*5, x, y;
        for(x=q[0]-p;x<q[0]+q[2]+p;x+=st) P.push([x,q[1]-p+(R()-.5)*G.lw*6]); for(y=q[1]-p;y<q[1]+q[3]+p;y+=st) P.push([q[0]+q[2]+p+(R()-.5)*G.lw*6,y]);
        for(x=q[0]+q[2]+p;x>q[0]-p;x-=st) P.push([x,q[1]+q[3]+p+(R()-.5)*G.lw*6]); for(y=q[1]+q[3]+p;y>q[1]-p;y-=st) P.push([q[0]-p+(R()-.5)*G.lw*6,y]);
        ctx.save(); ctx.shadowColor='rgba(60,40,20,.25)'; ctx.shadowBlur=G.lw*3; ctx.shadowOffsetY=G.lw; poly(P)(); ctx.fillStyle='#fffdf7'; ctx.fill(); ctx.restore(); },
      over:function(q,k,G){ var tw=G.W*.15, th=G.W*.04; ctx.save(); ctx.translate(q[0]+q[2]*(k%2?.7:.3),q[1]-G.lw*2); ctx.rotate(k%2?.06:-.08); ctx.globalAlpha=.78; ctx.fillStyle=['#e9b44c','#9cc3b5','#e8829f','#a7b7e6'][k]; ctx.fillRect(-tw/2,-th/2,tw,th); ctx.restore(); }},
    // ── 기본
    white:{t:'흰색',sw:'#ffffff',bg:'#ffffff',ink:INK,sub:'rgba(60,60,67,.78)',empty:'#f2f2f7',r:.016,dot:PRI},
    black:{t:'검정',sw:'#111111',bg:'#111111',ink:'#f5f5f7',sub:'rgba(235,235,245,.62)',empty:'#1c1c1e',r:.016},
    pastel:{t:'파스텔',sw:F.pri_soft||'#e2e6f3',bg:'soft',ink:PRI,sub:'rgba(60,60,67,.78)',empty:'rgba(255,255,255,.6)',r:.024,dot:PRI},
    theme:{t:'테마',sw:PRI,bg:'grad',ink:'#ffffff',sub:'rgba(255,255,255,.72)',empty:'rgba(255,255,255,.1)',r:.024}
  };
  var MOT=(F.motifs||[]).filter(function(k){ return FR[k]; }), DARK={black:1,theme:1,film:1,camcorder:1};
  // 프레임 고르기 칩: 여행지 → 모양 → 기본
  (function(){ var box0=root.querySelector('.cut-frames'); if(!box0) return; var chip=function(k){ return '<button type="button" data-frame="'+k+'" aria-pressed="'+(k===frame)+'"><i style="background:'+FR[k].sw+'"></i>'+FR[k].t+'</button>'; };
    box0.innerHTML='<span class="cf-l">'+NAME+'</span>'+['trip'].concat(MOT).map(chip).join('')+'<span class="cf-l">모양</span>'+['film','check','tape','stamp'].map(chip).join('')+'<span class="cf-l">요즘</span>'+['polaroid','magazine','sky','checker','ribbon','receipt','digicam','camcorder','scrap'].map(chip).join('')+'<span class="cf-l">기본</span>'+['white','black','pastel','theme'].map(chip).join(''); })();
  function rr(x,y,w,h,rad){ ctx.beginPath(); if(rad&&ctx.roundRect) ctx.roundRect(x,y,w,h,rad); else ctx.rect(x,y,w,h); }
  function draw(){
    var my=++gen, strip=lay==='strip', f=FR[frame], W=strip?900:1200, m=48, g=f.gp?f.gp[strip?0:1]:24, sw, sh=strip?520:720, r=rng(11+seed), lw=W/300;
    var mx=f.mx?W*f.mx[strip?0:1]:m, y0=m+(f.hd?W*f.hd[strip?0:1]:0);
    sw=strip?W-2*mx:(W-2*mx-g)/2;
    // 아래 칸 높이: 흰색·검정 등은 이름·날짜만이라 짧게, 여행지는 손그림이 크게 보이도록 넉넉히
    var fh=frame==='trip'&&art?(strip?(sw/1.5)*.82+150:sw/1.5*.95+g):f.fh?f.fh[strip?0:1]:(strip?210:170);
    // 미니 네컷: 지갑 사진 크기(2×3인치) 카드. 2×2 칸을 세로 2:3 카드에 맞춰 칸 높이를 줄인다
    if(lay==='mini') sh=Math.max(320,(W*1.5-y0-2*g-fh-m*.5)/2);
    var photosH=y0+(strip?4*sh+3*g:2*sh+g);
    var H=Math.round(photosH+g+fh+m*.5); cv.width=W; cv.height=H;
    if(f.bg==='grad'){ var gr=ctx.createLinearGradient(0,0,W*.4,H); gr.addColorStop(0,PRI); gr.addColorStop(1,'#0b0f1c'); ctx.fillStyle=gr; ctx.fillRect(0,0,W,H);
      var rg=ctx.createRadialGradient(W*.9,H*.04,0,W*.9,H*.04,W*.9); rg.addColorStop(0,ACC+'88'); rg.addColorStop(1,'rgba(0,0,0,0)'); ctx.fillStyle=rg; ctx.fillRect(0,0,W,H); }
    else if(f.bg==='soft'){ var gs=ctx.createLinearGradient(0,0,0,H); gs.addColorStop(0,F.pri_soft||'#e2e6f3'); gs.addColorStop(1,F.acc_soft||'#f7e2ea'); ctx.fillStyle=gs; ctx.fillRect(0,0,W,H); }
    else { ctx.fillStyle=f.bg; ctx.fillRect(0,0,W,H); }
    rects=[]; for(var k=0;k<4;k++) rects.push(strip?[mx,y0+k*(sh+g),sw,sh]:[mx+(k%2)*(sw+g),y0+Math.floor(k/2)*(sh+g),sw,sh]);
    var top=photosH+g, G={W:W,H:H,m:m,mx:mx,g:g,y0:y0,lw:lw,r:r,strip:strip,top:top,fh:fh,rects:rects,f:f};
    if(f.bgfn) f.bgfn(G);
    if(f.head) f.head(G);
    var rad=W*f.r;
    rects.forEach(function(q,k){ var s=slots[k]; if(f.under) f.under(q,k,G);
      if(s&&s.img){ ctx.save(); rr(q[0],q[1],q[2],q[3],rad); ctx.clip(); cover(s.img,q[0],q[1],q[2],q[3],s.fx,s.fy,s.z); ctx.restore(); if(f.mono) mono(q); }
      else { ctx.save(); ctx.fillStyle=f.empty; rr(q[0],q[1],q[2],q[3],rad); ctx.fill(); if(!exporting){ ctx.setLineDash([lw*4,lw*4]); ctx.strokeStyle=f.sub; ctx.globalAlpha=.6; ctx.lineWidth=lw; rr(q[0]+lw*6,q[1]+lw*6,q[2]-lw*12,q[3]-lw*12,Math.max(0,rad-lw*6)); ctx.stroke(); } ctx.restore();
        line(exporting?'':(k+1)+'',q[0]+q[2]/2,q[1]+q[3]/2+W*.005,W*.07,700,f.sub,'center'); if(!exporting) line('여기에 사진',q[0]+q[2]/2,q[1]+q[3]/2+W*.07,W*.034,600,f.sub,'center'); }
      if(f.pen) box(q[0],q[1],q[2],q[3],INK,lw,r);
      if(f.over) f.over(q,k,G);
    });
    if(frame==='trip'&&art){
      if(strip){ var ah=fh-150, ax=m, aw=W-2*m;
        ctx.save(); ctx.beginPath(); ctx.rect(ax,top,aw,ah); ctx.clip(); cover(art,ax,top,aw,ah,.45,.55); ctx.restore(); box(ax,top,aw,ah,INK,lw,r);
        var ty=top+ah+W*.1, nw=line(NAME,m,ty,W*.072,800,f.ink,'left',W*.5);
        pen([[m,ty+W*.02],[m+nw*.55,ty+W*.026],[m+nw+W*.02,ty+W*.016]],false,ACC,lw*2.2,r);
        line(when(),W-m,ty,W*.03,600,f.sub,'right',W*.45); }
      else { var aw2=sw, ah2=fh-g;
        ctx.save(); ctx.beginPath(); ctx.rect(m,top,aw2,ah2); ctx.clip(); cover(art,m,top,aw2,ah2,.45,.55); ctx.restore(); box(m,top,aw2,ah2,INK,lw,r);
        var tx=m+sw+g, ty2=top+ah2*.45, nw2=line(NAME,tx,ty2,W*.06,800,f.ink,'left',sw);
        pen([[tx,ty2+W*.018],[tx+nw2*.55,ty2+W*.024],[tx+nw2+W*.02,ty2+W*.014]],false,ACC,lw*2.2,r);
        line(when(),tx,ty2+W*.07,W*.026,600,f.sub,'left',sw); }
    } else if(f.foot) f.foot(G);
    else { var by=stdFoot(G); if(f.side) f.side(G,by); else dots(G,by); }
    if(f.deco) f.deco(G);
    if(stk){ var sc=W*(strip?.075:.06), dark=DARK[frame], sink=dark?'#f5f5f7':INK, q0=rects[0], q1=rects[1], q2=rects[2], q3=rects[3];
      spark(q0[0]+q0[2]-sc*.4,q0[1]+sc*1.1,sc*1.1,dark?YEL:INK,lw,r);
      heart(q1[0]+sc*.9,q1[1]+q1[3]-sc*.5,sc,ACC,sink,lw,r);
      if(frame==='snow'||frame==='onsen') flake(q2[0]+q2[2]-sc*.9,q2[1]+sc*.9,sc*.7,frame==='snow'?'#5b8fd0':'#ffffff',lw*1.2,r);
      else flower(q2[0]+q2[2]-sc*.9,q2[1]+sc*.9,sc*.9,frame==='trip'||frame==='pastel'||frame==='ume'?ACC:'#f39ab5',sink,lw,r);
      star(q3[0]+sc*.9,q3[1]+q3[3]-sc*.85,sc*.7,YEL,sink,lw,r);
      if(frame==='trip'&&art) spark(W-m-sc*.3,top+sc*.2,sc*.9,YEL,lw,r);
    }
    if(!exporting&&rects[cur]){ var q=rects[cur]; ctx.save(); ctx.strokeStyle='#0a84ff'; ctx.lineWidth=lw*3; rr(q[0]-lw*2,q[1]-lw*2,q[2]+lw*4,q[3]+lw*4,rad?rad+lw*2:0); ctx.stroke(); ctx.restore(); }
    var n=slots.filter(Boolean).length;
    note.textContent=!pool.length?'\'사진 추가\'로 사진을 고른 뒤, 칸을 고르고 아래 사진을 눌러 넣어요.':(n<4?(cur+1)+'번 칸이 골라져 있어요. 아래 사진을 누르면 이 칸에 들어가요.':'사진을 끌어서 위치를, 두 손가락으로 크기를 맞춰요. 들어간 사진을 다른 칸에서 누르면 자리가 바뀌어요.');
    var s0=slots[cur]; bar.hidden=!s0; if(s0) bar.querySelector('.cut-n').textContent=(cur+1)+'번 칸';
  }
  var name=function(sheet){ return slug+'-'+(lay==='mini'?'미니':'')+'네컷-'+FR[frame].t.replace(/\s/g,'')+(sheet?'-4장':'')+'.jpg'; };
  // 미니 4장 인쇄용: 4×6인치(1200×1800) 한 장에 미니 카드 넷, 잘라서 나눠 갖기 좋게 자르는 선만 옅게
  function sheet4(){ var c=document.createElement('canvas'), x=c.getContext('2d'); c.width=1200; c.height=1800; x.fillStyle='#fff'; x.fillRect(0,0,1200,1800);
    for(var k=0;k<4;k++) x.drawImage(cv,(k%2)*600,Math.floor(k/2)*900,600,900);
    x.strokeStyle='rgba(0,0,0,.18)'; x.lineWidth=2; x.setLineDash([10,10]); x.beginPath(); x.moveTo(600,0); x.lineTo(600,1800); x.moveTo(0,900); x.lineTo(1200,900); x.stroke(); return c; }
  function press(sel1,b){ root.querySelectorAll(sel1).forEach(function(x){ x.setAttribute('aria-pressed',x===b); }); }
  function out(){ exporting=true; draw(); return new Promise(function(ok){ cv.toBlob(function(b){ exporting=false; draw(); ok(b); },'image/jpeg',.94); }); }
  function slotAt(ev){ var b=cv.getBoundingClientRect(), x=(ev.clientX-b.left)*cv.width/b.width, y=(ev.clientY-b.top)*cv.height/b.height, hit=-1;
    rects.forEach(function(q,k){ if(x>=q[0]&&x<=q[0]+q[2]&&y>=q[1]&&y<=q[1]+q[3]) hit=k; }); return {k:hit,x:x,y:y}; }
  function clampS(s){ s.z=Math.min(4,Math.max(1,s.z)); s.fx=Math.min(1,Math.max(0,s.fx)); s.fy=Math.min(1,Math.max(0,s.fy)); }
  // 끌기: 사진 위치, 두 손가락: 크기. 움직이지 않고 떼면 칸 고르기
  var pts={}, drag=null;
  cv.addEventListener('pointerdown',function(ev){ var h=slotAt(ev); pts[ev.pointerId]={x:ev.clientX,y:ev.clientY}; try{ cv.setPointerCapture(ev.pointerId); }catch(e){}
    if(Object.keys(pts).length===1) drag={k:h.k,x:ev.clientX,y:ev.clientY,moved:false};
    else if(drag&&slots[drag.k]){ var ids=Object.keys(pts), a=pts[ids[0]], b=pts[ids[1]]; drag.pinch=Math.hypot(a.x-b.x,a.y-b.y); drag.z0=slots[drag.k].z; drag.moved=true; } });
  cv.addEventListener('pointermove',function(ev){ if(!pts[ev.pointerId]||!drag) return; pts[ev.pointerId]={x:ev.clientX,y:ev.clientY}; var s=slots[drag.k]; if(!s) return;
    var ids=Object.keys(pts);
    if(ids.length>1&&drag.pinch){ var a=pts[ids[0]], b=pts[ids[1]]; s.z=drag.z0*Math.hypot(a.x-b.x,a.y-b.y)/drag.pinch; clampS(s); draw(); return; }
    var dx=ev.clientX-drag.x, dy=ev.clientY-drag.y; if(!drag.moved&&Math.hypot(dx,dy)<6) return; drag.moved=true; drag.x=ev.clientX; drag.y=ev.clientY;
    var bb=cv.getBoundingClientRect(), sc=cv.width/bb.width, q=rects[drag.k], k0=Math.max(q[2]/s.img.width,q[3]/s.img.height)*s.z, ex=s.img.width*k0-q[2], ey=s.img.height*k0-q[3];
    if(ex>1) s.fx-=dx*sc/ex; if(ey>1) s.fy-=dy*sc/ey; clampS(s); cur=drag.k; draw(); });
  function up(ev){ delete pts[ev.pointerId]; if(Object.keys(pts).length) return; var d=drag; drag=null; if(!d||d.moved||d.k<0) return;
    cur=d.k; draw(); if(!slots[d.k]&&!pool.length){ fin.click(); } }
  cv.addEventListener('pointerup',up); cv.addEventListener('pointercancel',function(ev){ delete pts[ev.pointerId]; drag=null; });
  cv.addEventListener('wheel',function(ev){ var h=slotAt(ev), s=slots[h.k]; if(!s) return; ev.preventDefault(); s.z*=ev.deltaY<0?1.08:1/1.08; clampS(s); cur=h.k; draw(); },{passive:false});
  root.addEventListener('click',function(ev){
    var f=ev.target.closest('[data-frame]'); if(f){ frame=f.dataset.frame; press('[data-frame]',f); draw(); return; }
    var l=ev.target.closest('[data-lay]'); if(l){ lay=l.dataset.lay; press('[data-lay]',l); var sb4=root.querySelector('[data-cut="sheet"]'); if(sb4) sb4.hidden=lay!=='mini'; draw(); return; }
    var st=ev.target.closest('[data-stk]'); if(st){ stk=!stk; st.setAttribute('aria-pressed',stk); draw(); return; }
    var pb=ev.target.closest('[data-pool]'); if(pb){ put(pool[+pb.dataset.pool],cur); return; }
    var sb=ev.target.closest('[data-slot]'); if(sb){ var s=slots[cur], op=sb.dataset.slot;
      if(op==='in'&&s){ s.z*=1.2; clampS(s); } else if(op==='outz'&&s){ s.z/=1.2; clampS(s); }
      else if(op==='fit'&&s){ s.z=1; s.fx=.5; s.fy=.5; }
      else if(op==='up'||op==='down'){ var j=(cur+(op==='up'?3:1))%4, t=slots[j]; slots[j]=slots[cur]; slots[cur]=t; cur=j; }
      else if(op==='clear'){ slots[cur]=null; paintTray(); }
      draw(); return; }
    var a=ev.target.closest('[data-cut]'); if(!a) return;
    if(a.dataset.cut==='pick'){ fin.click(); return; }
    if(a.dataset.cut==='auto'){ var free=pool.filter(function(p){return !used(p)}); [0,1,2,3].forEach(function(k){ if(!slots[k]&&free.length){ var p=free.shift(); slots[k]={p:p,img:p.img,fx:.5,fy:.5,z:1}; } }); paintTray(); draw(); return; }
    if(a.dataset.cut==='sheet'){ exporting=true; draw(); var sh4=sheet4(); exporting=false; draw();
      return sh4.toBlob(function(bb){ if(!bb) return; var u=URL.createObjectURL(bb), k=document.createElement('a'); k.href=u; k.download=name(1); document.body.appendChild(k); k.click(); k.remove(); setTimeout(function(){URL.revokeObjectURL(u)},4000); },'image/jpeg',.94); }
    out().then(function(bb){ if(!bb) return; var file=new File([bb],name(),{type:'image/jpeg'});
      if(a.dataset.cut==='share'&&navigator.canShare&&navigator.canShare({files:[file]})) return navigator.share({files:[file],title:NAME+' 네컷'}).catch(function(){});
      var u=URL.createObjectURL(bb), k=document.createElement('a'); k.href=u; k.download=name(); document.body.appendChild(k); k.click(); k.remove(); setTimeout(function(){URL.revokeObjectURL(u)},4000); });
  });
  fin.addEventListener('change',function(){ var fs=[].slice.call(fin.files||[]); fin.value=''; if(!fs.length) return;
    Promise.all(fs.slice(0,12).map(fileImg)).then(function(ps){ var empty=!slots[cur]; addPool(ps); if(empty&&ps[0]) put(ps[0],cur); else draw(); }); });
  document.addEventListener('click',function(ev){ if(ev.target.closest('[data-open="tool-cut"]')){ paintTray(); draw();
    if(!loaded){ loaded=true; load().then(function(rs){ return Promise.all(rs.sort(function(a,b){return a.t-b.t}).map(function(r){ return fileImg(r.blob); })); }).then(function(ps){ addPool(ps); draw(); }); } } });
})();

// ---------------------------------------------------------------- 쇼핑 리스트: 분류 걸러 보기, 담기·합계 (이 휴대폰에 저장)
(function(){
  var cfgEl=document.getElementById('shop-cfg'); if(!cfgEl) return;
  var C=JSON.parse(cfgEl.textContent), K='tp-shop-'+C.trip, mine={};
  try{ mine=JSON.parse(localStorage.getItem(K)||'{}'); }catch(e){}
  var cards=[].slice.call(document.querySelectorAll('.shop')), f='all';
  var fmt=function(n){ return Math.round(n).toLocaleString('ko-KR'); };
  function paint(){ var n=0, y=0;
    cards.forEach(function(c){ var on=!!mine[c.dataset.id], b=c.querySelector('.shop-add'); b.setAttribute('aria-pressed',on); b.textContent=on?'담았어요 ✓':'담기';
      if(on){ n++; y+=+c.dataset.yen||0; } c.hidden=!(f==='all'||(f==='mine'?on:f==='top'?+c.dataset.stars>=5:c.dataset.cat===f)); });
    document.querySelector('.ss-n').textContent=n+'개'; document.querySelector('.ss-y').textContent='¥'+fmt(y);
    document.querySelector('.ss-w').textContent=C.rate&&y?'≈ ₩'+fmt(y*C.rate):''; }
  // 정렬: 기본 순서·별점 높은 순·싼 순·비싼 순 (값 모르는 물건은 뒤로)
  var box=document.querySelector('.shops'), so=document.querySelector('.shop-sort select'), SK='tp-shop-sort';
  function sortBy(k){ var y=function(c){ return +c.dataset.yen||0; };
    var cmp={ n:function(a,b){ return a.dataset.n-b.dataset.n; },
      stars:function(a,b){ return (b.dataset.stars-a.dataset.stars)||(a.dataset.n-b.dataset.n); },
      cheap:function(a,b){ return (!y(a))-(!y(b))||(y(a)-y(b)); },
      pricey:function(a,b){ return (!y(a))-(!y(b))||(y(b)-y(a)); } }[k]||null;
    if(!cmp||!box) return; cards.slice().sort(cmp).forEach(function(c){ c.style.animation='none'; box.appendChild(c); }); }
  if(so){ try{ var sv=localStorage.getItem(SK); if(sv&&so.querySelector('option[value="'+sv+'"]')){ so.value=sv; sortBy(sv); } }catch(e){}
    so.addEventListener('change',function(){ sortBy(so.value); try{localStorage.setItem(SK,so.value)}catch(e){} }); }
  document.addEventListener('click',function(ev){
    var b=ev.target.closest('[data-f]'); if(b){ f=b.dataset.f; document.querySelectorAll('[data-f]').forEach(function(x){x.setAttribute('aria-pressed',x===b)}); paint(); return; }
    var a=ev.target.closest('.shop-add'); if(a){ var id=a.closest('.shop').dataset.id; if(mine[id]) delete mine[id]; else mine[id]=1; try{localStorage.setItem(K,JSON.stringify(mine))}catch(e){} paint(); return; }
    var zm=document.querySelector('.shop-zoom'), z=ev.target.closest('[data-zoom]');
    if(z&&zm){ var im=zm.querySelector('img'); im.src=z.dataset.zoom; im.alt=z.getAttribute('aria-label')||''; zm.showModal(); return; }
    if(zm&&zm.open&&ev.target.closest('.shop-zoom')){ zm.close(); return; }
    var big=document.querySelector('.bigshow'), s=ev.target.closest('[data-big]');
    if(s&&big){ big.querySelector('b').textContent=s.dataset.big; big.querySelector('small').textContent=s.dataset.bigko+' 있나요? · これはありますか?'; big.showModal(); return; }
    if(big&&big.open&&ev.target.closest('.bigshow')) big.close();
  });
  paint();
})();

// ---------------------------------------------------------------- 디자인 2탄: 팝업 시트 다듬기
// 1) 휴대폰 뒤로 가기(안드로이드 버튼·아이폰 쓸어 넘기기)로 열린 팝업만 닫힌다
// 2) 닫힐 때도 아래로 내려가며 사라진다 (Esc·✕·바깥·뒤로 가기 모두 같은 움직임)
// 3) 휴대폰에서 팝업 윗부분을 아래로 끌어내리면 닫힌다
(function(){
  var P=window.HTMLDialogElement&&HTMLDialogElement.prototype; if(!P||!P.showModal) return;
  var still=function(){ return matchMedia('(prefers-reduced-motion: reduce)').matches; };
  var nativeClose=P.close, popping=false;
  P.close=function(rv){
    var d=this;
    if(!d.classList.contains('sheet')||!d.open||still()||d.dataset.phase==='closing') return nativeClose.call(d,rv);
    d.dataset.phase='closing';
    var done=false, fin=function(){ if(done) return; done=true; delete d.dataset.phase; d.style.transform=''; d.style.transition=''; nativeClose.call(d,rv); };
    d.addEventListener('animationend',function h(e){ if(e.target===d){ d.removeEventListener('animationend',h); fin(); } });
    setTimeout(fin,320);
  };
  function openSheets(){ return [].slice.call(document.querySelectorAll('dialog.sheet[open]')).filter(function(d){return d.dataset.phase!=='closing'}); }
  // 뒤로 가기용 기록: 팝업이 처음 열릴 때 한 칸, 모두 닫히면 그 칸을 되돌린다
  function onOpen(d){
    if(history.state&&history.state.tpSheet) return;
    if(/^#sync=/.test(location.hash)) return;
    try{ history.pushState({tpSheet:1},'',location.href); }catch(e){}
  }
  function onClose(){
    setTimeout(function(){
      if(openSheets().length||popping){ popping=false; return; }
      if(history.state&&history.state.tpSheet){ popping=true; history.back(); }
    },0);
  }
  window.addEventListener('popstate',function(){
    if(popping){ popping=false; return; }
    var o=openSheets(); if(o.length){ popping=true; o.forEach(function(d){ d.close(); }); }
  });
  var mo=new MutationObserver(function(list){ list.forEach(function(m){ var d=m.target; if(!d.classList.contains('sheet')) return; if(d.open) onOpen(d); else onClose(d); }); });
  document.querySelectorAll('dialog.sheet').forEach(function(d){
    mo.observe(d,{attributes:true,attributeFilter:['open']});
    // Esc도 닫힘 움직임을 거치도록 기본 동작 대신 close()를 부른다
    d.addEventListener('cancel',function(ev){ if(still()) return; ev.preventDefault(); d.close(); });
  });
  // 끌어내려 닫기 (손가락 화면에서만)
  if(!matchMedia('(pointer: coarse)').matches) return;
  var drag=null;
  document.addEventListener('touchstart',function(ev){
    var d=ev.target.closest&&ev.target.closest('dialog.sheet[open]'); if(!d||ev.touches.length!==1) return;
    if(ev.target.closest('input,textarea,select,canvas,.seg,[data-noswipe]')) return;
    if(d.id==='tool-near'&&ev.target.closest('.sheet-h'))return;
    var body=d.querySelector('.sheet-b'), inHead=!!ev.target.closest('.sheet-h');
    if(!inHead&&body&&body.scrollTop>0) return;
    drag={d:d,y0:ev.touches[0].clientY,x0:ev.touches[0].clientX,t0:Date.now(),dy:0,head:inHead,on:false};
  },{passive:true});
  document.addEventListener('touchmove',function(ev){
    if(!drag) return; var t=ev.touches[0], dy=t.clientY-drag.y0, dx=t.clientX-drag.x0;
    if(!drag.on){ if(Math.abs(dy)<8) return; if(dy<0||Math.abs(dx)>Math.abs(dy)){ drag=null; return; } drag.on=true; drag.d.style.transition='none'; }
    drag.dy=Math.max(0,dy); drag.d.style.transform='translateY('+drag.dy+'px)';
    if(ev.cancelable) ev.preventDefault();
  },{passive:false});
  document.addEventListener('touchend',function(){
    if(!drag) return; var g=drag; drag=null; if(!g.on) return;
    var v=g.dy/Math.max(1,Date.now()-g.t0);
    if(g.dy>110||v>.6){ g.d.classList.add('dragged'); g.d.close(); setTimeout(function(){g.d.classList.remove('dragged')},400); }
    else { g.d.style.transition='transform .3s var(--ease)'; g.d.style.transform=''; setTimeout(function(){ g.d.style.transition=''; },320); }
  });
})();

// 일정 탭: 휴대폰에서 날짜 화면을 옆으로 밀면 앞뒤 날로 넘어간다
(function(){
  var sec=document.getElementById('detail'); if(!sec||!matchMedia('(pointer: coarse)').matches) return;
  var tabs=[].slice.call(sec.querySelectorAll('.daytabs button')); if(tabs.length<2) return;
  var s=null;
  function scrollsX(el){ for(;el&&el!==sec;el=el.parentElement){ if(el.scrollWidth>el.clientWidth+2&&/(auto|scroll)/.test(getComputedStyle(el).overflowX)) return true; if(el.tagName==='IFRAME') return true; } return false; }
  sec.addEventListener('touchstart',function(ev){ if(ev.touches.length!==1||ev.target.closest('.daytabs')||scrollsX(ev.target)){ s=null; return; } s={x:ev.touches[0].clientX,y:ev.touches[0].clientY,t:Date.now()}; },{passive:true});
  sec.addEventListener('touchend',function(ev){
    if(!s) return; var t=ev.changedTouches[0], dx=t.clientX-s.x, dy=t.clientY-s.y, dt=Date.now()-s.t; s=null;
    if(Math.abs(dx)<70||Math.abs(dx)<Math.abs(dy)*1.8||dt>700) return;
    var i=tabs.findIndex(function(b){return b.getAttribute('aria-selected')==='true'}), j=i+(dx<0?1:-1);
    if(j<0||j>=tabs.length) return;
    sec.dataset.swipe=dx<0?'next':'prev'; tabs[j].click(); tabs[j].focus({preventScroll:true});
    var top=sec.getBoundingClientRect().top; if(top<0) sec.scrollIntoView();
    setTimeout(function(){ delete sec.dataset.swipe; },400);
  },{passive:true});
})();

// ---------------------------------------------------------------- 1인 비용 카드: 막대에 마우스를 올리거나(데스크톱) 누르면(휴대폰) 종류별 상세
(function(){
  document.querySelectorAll('.bcard').forEach(function(card){
    var tip=card.querySelector('.btip'), wrap=card.querySelector('.sbars'), cur=null, pinned=false;
    if(!tip||!wrap) return;
    var bars=[].slice.call(card.querySelectorAll('.sbar')), rows=[].slice.call(card.querySelectorAll('.bud2 li'));
    bars.forEach(function(b,i){ var s=b.querySelector('.stk'); if(s) s.style.setProperty('--i',i); });
    function place(bar){
      var c=card.getBoundingClientRect(), r=bar.getBoundingClientRect(), t=bar.querySelector('.track').getBoundingClientRect();
      var w=tip.offsetWidth, h=tip.offsetHeight, left=Math.min(Math.max(t.left-c.left,12),c.width-w-12);
      var below=r.bottom-c.top+6, above=r.top-c.top-h-6;
      // 누른 경우(휴대폰)는 다른 막대를 가리지 않게 차트 아래에, 마우스는 막대 바로 아래에
      if(pinned){ var wr=wrap.getBoundingClientRect(); tip.style.left=Math.min(Math.max(t.left-c.left,12),c.width-w-12)+'px'; tip.style.top=(wr.bottom-c.top+8)+'px'; return; }
      var room=window.innerHeight-r.bottom-80;
      tip.style.left=left+'px'; tip.style.top=(h>room&&above>0?above:below)+'px';
    }
    function show(bar){
      if(cur!==bar){ tip.innerHTML=bar.querySelector('template').innerHTML; }
      cur=bar; bars.forEach(function(x){ x.classList.toggle('on',x===bar); x.setAttribute('aria-expanded',x===bar?'true':'false'); });
      wrap.classList.add('hl'); tip.hidden=false; place(bar);
      requestAnimationFrame(function(){ tip.classList.add('on'); });
    }
    function hide(){
      cur=null; pinned=false; wrap.classList.remove('hl'); tip.classList.remove('on');
      bars.forEach(function(x){ x.classList.remove('on'); x.setAttribute('aria-expanded','false'); });
      rows.forEach(function(x){ x.classList.remove('flash'); });
      setTimeout(function(){ if(!cur) tip.hidden=true; },200);
    }
    function mark(cat){ tip.querySelectorAll('li').forEach(function(li){ li.classList.toggle('hit',!!cat&&li.dataset.cat===cat); }); }
    function flash(i){ rows.forEach(function(x){ x.classList.toggle('flash',x.dataset.row===String(i)); }); }
    bars.forEach(function(bar){
      bar.addEventListener('pointerenter',function(ev){ if(ev.pointerType==='mouse'&&!pinned){ show(bar); flash(bar.dataset.row); } });
      bar.addEventListener('pointermove',function(ev){ if(ev.pointerType!=='mouse'||cur!==bar) return; var sg=ev.target.closest('.sg'); mark(sg&&sg.dataset.cat); });
      bar.addEventListener('focus',function(){ if(!pinned) show(bar); });
      bar.addEventListener('click',function(ev){ ev.stopPropagation();
        if(pinned&&cur===bar){ hide(); return; }
        pinned=true; show(bar); flash(bar.dataset.row); });
    });
    wrap.addEventListener('pointerleave',function(ev){ if(ev.pointerType==='mouse'&&!pinned) hide(); });
    wrap.addEventListener('focusout',function(ev){ if(!pinned&&!wrap.contains(ev.relatedTarget)) hide(); });
    // 날짜별 구성 줄에 올리면 위 막대도 함께 표시
    rows.forEach(function(li){
      li.addEventListener('pointerenter',function(ev){ if(ev.pointerType==='mouse'&&!pinned){ var b=bars[+li.dataset.row]; if(b){ b.classList.add('on'); wrap.classList.add('hl'); } } });
      li.addEventListener('pointerleave',function(ev){ if(ev.pointerType==='mouse'&&!pinned&&!cur){ bars.forEach(function(x){x.classList.remove('on')}); wrap.classList.remove('hl'); } });
    });
    document.addEventListener('click',function(){ if(cur) hide(); });
    document.addEventListener('keydown',function(ev){ if(ev.key==='Escape'&&cur) hide(); });
    window.addEventListener('resize',function(){ if(cur) place(cur); });
  });
})();


// 여행 도구 묶음: 출발 전에는 '떠나기 전', 여행 중에는 '현지에서', 다녀온 뒤에는 '함께·기록'을 맨 앞에
(function(){
  var box=document.querySelector('.tgroups'), cf=document.getElementById('trip-cfg'); if(!box||!cf) return; var C=JSON.parse(cf.textContent);
  var q=new URLSearchParams(location.search).get('now'), n=q?new Date(q):new Date(), p=function(d){return String(d).padStart(2,'0')};
  var ds=n.getFullYear()+'-'+p(n.getMonth()+1)+'-'+p(n.getDate()), ph=!C.start||C.held||ds<C.start?'prep':(ds>C.end?'share':'local');
  var order={prep:['prep','local','share'],local:['local','share','prep'],share:['share','local','prep']}[ph];
  order.forEach(function(g){ var el=box.querySelector('[data-g="'+g+'"]'); if(el) box.appendChild(el); });
  var first=box.querySelector('[data-g="'+ph+'"] .tg-now'); if(first) first.hidden=false;
  // 홈 맨 위 '지금 쓰는 도구': 지금 묶음의 앞 6개를 복사해 한 줄로. 누르면 원래 타일과 같은 팝업·링크(클릭은 문서에서 받음)
  var tq=document.querySelector('.tquick'), lead=box.querySelector('[data-g="'+ph+'"]')||box.querySelector('.tgrp');
  if(tq&&lead){ var row=tq.querySelector('.tq-row');
    [].slice.call(lead.querySelectorAll('.tools > .tool')).slice(0,6).forEach(function(t,i){ var c=t.cloneNode(true); c.classList.remove('tool-filtered'); c.style.setProperty('--i',i); row.appendChild(c);
      // 환율·짐 개수·길찾기 주소처럼 나중에 바뀌는 것도 원래 도구와 같게
      if(window.MutationObserver) new MutationObserver(function(){ c.innerHTML=t.innerHTML; if(t.href) c.href=t.href; }).observe(t,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['href']}); });
    tq.hidden=!row.children.length; }
})();

// 이 여행에서 찾기: 팝업(장소·시간표·후보·도구)과 화면 제목을 한 번에 찾아 바로 연다
(function(){
  var dlg=document.getElementById('find'); if(!dlg) return;
  var inp=dlg.querySelector('.find-q'), out=dlg.querySelector('.find-r'), count=dlg.querySelector('.find-count'), category=dlg.querySelector('.find-kind'), idx=null, findLimit=40, composing=false;
  var esc=function(x){ return String(x||'').replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]}); };
  var norm=tpFindNormalize;
  var KIND={blk:'일정',pl:'장소',cg:'후보',alt:'플랜 B',tool:'도구',ov:'준비',shop:'소품샵'};
  function build(){
    idx=[];
    document.querySelectorAll('dialog.sheet[id]').forEach(function(d){
      if(/^(find|welcome|sync-in|picks-all)$/.test(d.id)) return;
      var t=d.querySelector('.sheet-h b'), sub=d.querySelector('.sheet-h small'); if(!t) return;
      var k=d.id.split('-')[0];
      idx.push({open:d.id,kind:KIND[k]||'보기',t:t.textContent.trim(),s:sub?sub.textContent.trim():'',b:norm(d.querySelector('.sheet-b')?.textContent||'').slice(0,1500)});
    });
    document.querySelectorAll('main section[id] > h2, main section[id] .card > h3').forEach(function(h){
      var sec=h.closest('section[id]'); idx.push({go:sec.id,kind:'화면',t:h.textContent.trim(),s:'',b:''});
    });
    document.querySelectorAll('.daytabs button[data-pane]').forEach(function(b){ idx.push({go:b.dataset.pane,kind:'날짜',t:b.textContent.replace(/\s+/g,' ').trim(),s:'',b:''}); });
    // 팝업이 없는 도구(택시 카드·길찾기·쇼핑 리스트)는 타일을 대신 눌러 준다
    document.querySelectorAll('.tools .tool:not([data-open])').forEach(function(el,i){ var b=el.querySelector('b'), sm=el.querySelector('small'); el.dataset.fi=i; idx.push({tile:i,kind:'도구',t:b?b.textContent:'',s:sm?sm.textContent:'',b:''}); });
  }
  function run(){
    if(!idx) build();
    var finish=window.TPReflow(out,'[data-reflow-key]',function(el){return el.dataset.reflowKey;});
    var q=norm(inp.value), kind=category.value, hits=tpFindRank(idx,q,kind);
    if(!q&&!kind){out.innerHTML='<li class="find-empty">장소 이름, 음식, 도구 이름, "2일차"처럼 써 보세요.</li>';count.textContent='검색어 또는 분류를 선택하세요.';return;}
    count.textContent=hits.length?'총 '+hits.length+'개 · '+Math.min(findLimit,hits.length)+'개 표시':'일치하는 결과가 없습니다.';
    out.innerHTML=hits.length?hits.slice(0,findLimit).map(function(h){var x=h,
      attr=x.open?'data-open="'+esc(x.open)+'"':x.go?'data-goto="'+esc(x.go)+'"':'data-tile="'+x.tile+'"';
      return '<li data-reflow-key="'+esc(JSON.stringify([x.open||'',x.go||'',x.tile??'',x.t,x.kind]))+'"><button type="button" data-find-result '+attr+'><em>'+esc(x.kind)+'</em><b>'+esc(x.t)+'</b>'+(x.s?'<small>'+esc(x.s)+'</small>':'')+'</button></li>';}).join('')
      :'<li class="find-empty">찾는 게 없어요. 다른 말로 써 보세요.</li>';
    if(!hits.length||hits.length>findLimit){var li=document.createElement('li'),action=document.createElement('button');action.type='button';action.className='ux-more';action.dataset.findAction=hits.length?'more':'reset';action.textContent=hits.length?'검색 결과 더 보기':'검색 초기화';li.appendChild(action);out.appendChild(li);}
    finish();
  }
  function results(){return Array.from(out.querySelectorAll('button[data-find-result]'));}
  inp.addEventListener('compositionstart',function(){composing=true;});
  inp.addEventListener('compositionend',function(){composing=false;findLimit=40;run();});
  inp.addEventListener('input',function(){if(composing)return;findLimit=40;run();});
  category.addEventListener('change',function(){findLimit=40;run();});
  inp.addEventListener('keydown',function(ev){if(composing||ev.isComposing||ev.keyCode===229)return;var list=results();if(!list.length)return;if(ev.key==='ArrowDown'||ev.key==='ArrowUp'){ev.preventDefault();list[ev.key==='ArrowDown'?0:list.length-1].focus();}else if(ev.key==='Enter'){ev.preventDefault();list[0].click();}});
  out.addEventListener('keydown',function(ev){var list=results(),i=list.indexOf(ev.target);if(i<0)return;var next=tpFindNext(i,ev.key,list.length);if(next===null)return;ev.preventDefault();if(next<0)inp.focus();else list[next].focus();});
  out.addEventListener('click',function(ev){ var a=ev.target.closest('[data-find-action]');if(a){if(a.dataset.findAction==='reset'){inp.value='';category.value='';findLimit=40;run();inp.focus();}else{var old=findLimit;findLimit+=40;run();var next=out.querySelectorAll('button:not([data-find-action])')[old];if(next)next.focus();}return;}
    var b=ev.target.closest('[data-tile]'); if(!b) return; dlg.close(); document.body.classList.remove('sheet-open');
    var el=document.querySelector('.tools .tool[data-fi="'+b.dataset.tile+'"]'); if(el) el.click(); });
  new MutationObserver(function(){ if(dlg.open){ idx=null;findLimit=40;run(); setTimeout(function(){if(dlg.open)inp.focus()},60); } }).observe(dlg,{attributes:true,attributeFilter:['open']});
})();

// 첫 화면 검색에서 넘어올 때: ?open=blk-2-3 은 그 팝업을, ?find=라멘 은 '이 여행에서 찾기'를 그 말로 연다
(function(){
  if(!document.querySelector('.tabbar'))return;
  var p=new URLSearchParams(location.search), o=p.get('open'), f=p.get('find'); if(!o&&!f)return;
  p.delete('open');p.delete('find');
  var rest=p.toString(); try{history.replaceState(null,'',location.pathname+(rest?'?'+rest:'')+location.hash);}catch(_){}
  setTimeout(function(){
    if(o&&/^[a-z]+-[\w-]+$/.test(o)){
      var d=document.getElementById(o);
      if(d&&d.matches('dialog.sheet')){var b=document.querySelector('main [data-open="'+o+'"]')||document.querySelector('[data-open="'+o+'"]');
        // 그 팝업을 여는 줄이 있는 탭(시간표면 홈, 장소면 일정)으로 먼저 옮겨, 닫았을 때 제자리에 있게
        var sec=b&&b.closest('[data-view]'), tb=sec&&document.querySelector('.tabbar [data-tab="'+sec.dataset.view+'"]'); if(tb&&document.body.dataset.view!==sec.dataset.view)tb.click();
        if(b)b.click(); else if(d.showModal){d.showModal();document.body.classList.add('sheet-open');} return;}
    }
    var fb=document.querySelector('.find-btn[data-open="find"]'), dlg=document.getElementById('find'); if(!fb||!dlg)return;
    var home=document.querySelector('.tabbar [data-tab="home"]'); if(home&&document.body.dataset.view!=='home')home.click();
    fb.click();
    setTimeout(function(){var i=dlg.querySelector('.find-q'); if(i){i.value=f||'';i.dispatchEvent(new Event('input'));}},90);
  },250);
})();

// Lucian 019/027/039/049/092: travel library, inclusive dates and hold priority.
function tpTripStatus(start,end,held,today){
  if(held)return 'hold';
  if(end<today)return 'past';
  if(start>today)return 'upcoming';
  return 'active';
}
(function(){
  var root=document.getElementById('trip-library');if(!root)return;
  var controls=root.querySelector('.trip-controls'), q=document.querySelector('.trip-q'), count=root.querySelector('.trip-results'), empty=root.querySelector('.trip-empty');
  // 지역 고르기(국내·해외)는 단추 묶음. 예전 select와 같은 값을 쓴다
  var region={value:'all'}, regionBtns=[].slice.call(root.querySelectorAll('[data-region-filter]'));
  // 통합 검색 목록: 여행마다 일정·장소·후보 이름 (build.py search_index). 여행 카드는 이 글에도 맞으면 보인다
  var SIDX={trips:[],items:[]}; try{SIDX=JSON.parse(document.getElementById('trip-index').textContent);}catch(_){}
  var tripBlob={}; SIDX.items.forEach(function(it){var sl=(SIDX.trips[it[0]]||[])[0]; if(sl) tripBlob[sl]=(tripBlob[sl]||'')+' '+it[2]+' '+it[4];});
  var cards=[].slice.call(root.querySelectorAll('.trips > a.trip')), buttons=[].slice.call(root.querySelectorAll('[data-trip-filter]')), filter='all';
  // 여행 정리: 목록에서 숨기기(이 기기에만 저장, 언제든 되돌리기). 저장소의 여행 파일 자체는 지워지지 않는다.
  var HKEY='tp-hidden-trips', manage=false, manageBtn=root.querySelector('.trip-manage');
  function hiddenList(){try{var a=JSON.parse(localStorage.getItem(HKEY)||'[]');return Array.isArray(a)?a.filter(function(x){return typeof x==='string';}):[];}catch(_){return [];}}
  function setHidden(a){try{localStorage.setItem(HKEY,JSON.stringify(a));}catch(_){}}
  function slugOf(card){var m=(card.getAttribute('href')||'').match(/trips\/([^/]+)\//);return m?m[1]:'';}
  function title(card){var t=card.querySelector('.ttl');return t?t.textContent.trim():'이 여행';}
  function normalize(v){return String(v||'').normalize('NFKC').toLowerCase().trim();}
  function paint(){
    var finish=window.TPReflow(root,'.trips > a.trip',function(el){return el.getAttribute('href');});
    var now=window.TPNow(),today=now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0')+'-'+String(now.getDate()).padStart(2,'0');
    var terms=normalize(q.value).split(/\s+/).filter(Boolean), counts={all:cards.length,active:0,upcoming:0,past:0,hold:0}, shown=0, next=null;
    var hid=hiddenList(), nHid=0;
    cards.forEach(function(card){
      var d=card.dataset,status=tpTripStatus(d.tripStart,d.tripEnd,d.tripHeld==='1',today);
      var isHid=hid.indexOf(slugOf(card))>=0;if(isHid)nHid++;
      card.classList.toggle('is-hidden-trip',isHid);d.tripStatus=status;
      if(isHid&&!manage){card.hidden=true;counts.all--;return;}
      counts[status]++;card.removeAttribute('data-trip-next');
      var hay=card._hay||(card._hay=normalize(card.textContent+' '+d.tripStart+' '+d.tripEnd+' '+(tripBlob[slugOf(card)]||'')));
      var matches=(filter==='all'||status===filter)&&(region.value==='all'||region.value===d.tripRegion)&&terms.every(function(word){return hay.indexOf(word)>=0;});
      card.hidden=!matches;if(matches){shown++;if((status==='active'||status==='upcoming')&&(!next||d.tripStart<next.dataset.tripStart))next=card;}
    });
    if(next)next.dataset.tripNext='1';
    if(manageBtn){manageBtn.hidden=false;manageBtn.setAttribute('aria-pressed',String(manage));manageBtn.textContent=manage?'정리 끝내기':'여행 정리'+(nHid?' ('+nHid+'개 숨김)':'');}
    root.classList.toggle('is-managing',manage);
    var dl=document.querySelector('.dlhome');
    if(dl)[].slice.call(dl.querySelectorAll('li')).forEach(function(li){var a=li.querySelector('a[href*="trips/"]'),m=a&&a.getAttribute('href').match(/trips\/([^/]+)\//);li.hidden=!!(m&&hid.indexOf(m[1])>=0);});
    buttons.forEach(function(b){var k=b.dataset.tripFilter, label=b.dataset.label||b.textContent;b.dataset.label=label;b.textContent=label+' '+counts[k];b.setAttribute('aria-pressed',String(filter===k));});
    regionBtns.forEach(function(b){b.setAttribute('aria-pressed',String(region.value===b.dataset.regionFilter));});
    var narrowed=terms.length||filter!=='all'||region.value!=='all';
    count.textContent=narrowed?shown+'개 여행이 맞아요':'';count.hidden=!narrowed;empty.hidden=shown!==0;finish();
    hits(terms,hid);
  }
  // 첫 화면 검색 결과: 여행 안의 일정·장소·후보. 누르면 그 여행 페이지에서 바로 그 팝업이 열린다
  var box=document.querySelector('.gs-hits'), clear=document.querySelector('.gs-clear'), more=false, KIND=['일정','장소','후보'];
  function esc(x){return String(x||'').replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
  // 검색창에 쓴 말을 그대로 AI에게 묻기: 여행 중이거나 가장 가까운 여행(없으면 마지막 여행)의 질문 칸으로 넘긴다
  function askRow(hid){
    var c=cards.filter(function(x){return hid.indexOf(slugOf(x))<0;}), by=function(x){return x.dataset.tripStart;},
      soon=c.filter(function(x){return /^(active|upcoming)$/.test(x.dataset.tripStatus);}).sort(function(a,b){return by(a)<by(b)?-1:1;})[0], t=soon||c.slice().sort(function(a,b){return by(a)<by(b)?1:-1;})[0];
    return t?'<a class="gs-ask" href="trips/'+encodeURIComponent(slugOf(t))+'/?open=tool-ask"><em class="gs-kind">AI</em><span class="gs-t"><b>‘'+esc(q.value.trim())+'’ AI에게 묻기</b><small>'+esc(title(t))+' 일정을 담아 ChatGPT·Claude로</small></span><span class="gs-go" aria-hidden="true">›</span></a>':'';
  }
  function hits(terms,hid){
    if(clear)clear.hidden=!q.value;
    if(!box)return;
    if(!terms.length){box.hidden=true;box.innerHTML='';more=false;return;}
    var list=[];
    SIDX.items.forEach(function(it){
      var tr=SIDX.trips[it[0]]||[]; if(hid.indexOf(tr[0])>=0)return;
      var name=normalize(it[2]), hay=name+' '+normalize(it[3]+' '+it[4]+' '+tr[1]);
      if(!terms.every(function(w){return hay.indexOf(w)>=0;}))return;
      var sc=name.indexOf(terms[0])===0?0:name.indexOf(terms[0])>0?1:2; list.push([sc,it[1],it]);
    });
    list.sort(function(a,b){return a[0]-b[0]||a[1]-b[1];});
    if(!list.length){box.hidden=false;box.innerHTML=askRow(hid)+'<p class="gs-none">여행 안 일정·장소에는 맞는 게 없어요.</p>';return;}
    var lim=more?40:6, base=(document.querySelector('base')||{}).href||'';
    box.innerHTML=askRow(hid)+'<p class="gs-k">여행 안 일정·장소 '+list.length+'곳</p><ul>'+list.slice(0,lim).map(function(x){var it=x[2], tr=SIDX.trips[it[0]]||[];
      var href='trips/'+encodeURIComponent(tr[0])+'/?'+(it[5]?'open='+encodeURIComponent(it[5]):'find='+encodeURIComponent(it[2]));
      return '<li><a href="'+href+'"><em class="gs-kind k'+it[1]+'">'+KIND[it[1]]+'</em><span class="gs-t"><b>'+esc(it[2])+'</b><small>'+esc(tr[1])+(it[3]?' · '+esc(it[3]):'')+'</small></span><span class="gs-go" aria-hidden="true">›</span></a></li>';}).join('')+'</ul>'
      +(list.length>lim?'<button type="button" class="gs-more">'+(list.length-lim)+'곳 더 보기</button>':'');
    box.hidden=false;
  }
  if(box)box.addEventListener('click',function(ev){if(ev.target.closest('.gs-more')){more=true;paint();}
    if(ev.target.closest('.gs-ask'))try{sessionStorage.setItem('tp-ask-q',q.value.trim());}catch(_){}});
  if(clear)clear.addEventListener('click',function(){q.value='';more=false;paint();q.focus();});
  var gsNow=window.TPNow(); gsNow.setHours(0,0,0,0);
  [].slice.call(document.querySelectorAll('[data-gs]')).forEach(function(b){ if(b.dataset.gsEnd&&new Date(b.dataset.gsEnd+'T00:00:00')<gsNow) b.hidden=true;b.addEventListener('click',function(){q.value=b.dataset.gs;more=false;paint();q.focus();});});
  q.addEventListener('keydown',function(ev){if(ev.key==='Enter'&&!ev.isComposing){ev.preventDefault();var a=box&&box.querySelector('a');var lib=document.getElementById('trip-library');if(a&&!box.hidden){a.focus();}else if(lib){lib.scrollIntoView({behavior:'smooth'});}}else if(ev.key==='Escape'&&q.value){q.value='';paint();}});
  if(manageBtn)manageBtn.addEventListener('click',function(){manage=!manage;paint();if(manage&&window.TPNotify)window.TPNotify('정리할 여행을 눌러 보세요. 숨긴 여행은 다시 눌러 되살려요.',4000);});
  root.addEventListener('click',function(ev){
    var card=ev.target.closest('.trips > a.trip');if(!card||!manage)return;
    ev.preventDefault();ev.stopPropagation();
    var slug=slugOf(card),hid=hiddenList(),name=title(card);
    if(hid.indexOf(slug)>=0){setHidden(hid.filter(function(x){return x!==slug;}));paint();window.TPNotify('「'+name+'」을 목록에 되살렸어요.',3500);return;}
    window.TPConfirm({title:'여행 숨기기',message:'「'+name+'」을 이 기기의 여행 목록에서 숨깁니다. 여행 자료는 지워지지 않고, 언제든 되살릴 수 있어요.',accept:'숨기기'}).then(function(ok){
      if(!ok)return;setHidden(hid.concat([slug]));paint();
      window.TPNotify('「'+name+'」을 숨겼어요.',6000,{label:'실행 취소',run:function(){setHidden(hiddenList().filter(function(x){return x!==slug;}));paint();}});
    });
  },true);
  controls.hidden=false;q.addEventListener('input',function(){more=false;paint();});
  root.addEventListener('click',function(ev){var b=ev.target.closest('[data-trip-filter]'),r=ev.target.closest('[data-region-filter]');if(b){filter=b.dataset.tripFilter;paint();}else if(r){region.value=r.dataset.regionFilter;paint();}else if(ev.target.closest('.trip-reset')){filter='all';q.value='';region.value='all';paint();q.focus();}});
  document.addEventListener('visibilitychange',function(){if(!document.hidden)paint();});paint();
})();


/* Phase 6: find existing travel tools without changing their handlers or trip data. */
function tpToolNormalize(value){
  return String(value||'').normalize('NFKC').toLowerCase().replace(/\s+/g,'');
}
function tpToolMatch(text,query){
  return String(query||'').trim().split(/\s+/).every(function(word){
    return tpToolNormalize(text).indexOf(tpToolNormalize(word))!==-1;
  });
}
(function(){
  var root=document.querySelector('#tools .tgroups');
  if(!root)return;
  var groups=Array.from(root.querySelectorAll(':scope > .tgrp'));
  if(!groups.length)return;
  var entries=groups.map(function(group){
    return {group:group,label:group.querySelector('h3').firstChild.textContent.trim(),items:Array.from(group.querySelectorAll('.tools > .tool'))};
  });
  var panel=document.createElement('div');panel.className='tool-finder';
  panel.innerHTML='<label class="tool-query-label">여행 도구 검색<input type="search" placeholder="예: 환율, 길찾기, 짐, 예약" enterkeyhint="search"></label><label class="tool-group-label">분류<select><option value="">전체 도구</option></select></label><div class="tool-finder-foot"><span role="status" aria-live="polite" class="tool-finder-count"></span><button class="btn" type="button">초기화</button></div>';
  root.before(panel);
  var input=panel.querySelector('input'), select=panel.querySelector('select'), count=panel.querySelector('[role=status]'), reset=panel.querySelector('button');
  entries.forEach(function(entry,i){var op=document.createElement('option');op.value=String(i);op.textContent=entry.label;select.appendChild(op);});
  var empty=document.createElement('p');empty.className='tool-finder-empty';empty.textContent='일치하는 도구가 없습니다. 다른 검색어 또는 전체 분류를 선택해 주세요.';empty.hidden=true;root.after(empty);
  var aliases={'t-bag':'짐 준비물 캐리어 체크리스트','t-ex':'돈 비용 예산 지출 정산 공금','t-go':'길찾기 지도 교통 이동','t-qr':'예약 바우처 티켓 QR','t-fx':'환율 환전 계산 엔화','t-sos':'긴급 응급 비상 도움','t-ph':'번역 회화 언어','t-near':'대안 장소 주변 검색 맛집 카페','t-sync':'공유 백업 기록','t-seat':'항공 비행기 좌석'};
  var total=entries.reduce(function(n,e){return n+e.items.length;},0);
  function paint(){
    var finish=window.TPReflow(root,'.tgrp .tools > .tool',function(el){return el;});
    var shown=0;
    entries.forEach(function(entry,i){
      var n=0;
      entry.items.forEach(function(item){
        var extra=Object.keys(aliases).filter(function(k){return item.classList.contains(k);}).map(function(k){return aliases[k];}).join(' ');
        var match=(!select.value||select.value===String(i))&&tpToolMatch(item.textContent+' '+entry.label+' '+extra,input.value);
        item.classList.toggle('tool-filtered',!match);if(match)n++;
      });
      entry.group.classList.toggle('tool-filtered',n===0);shown+=n;
    });
    count.textContent=shown+' / '+total+'개 도구';empty.hidden=shown!==0;
    reset.disabled=!input.value&&!select.value;finish();
  }
  input.addEventListener('input',paint);select.addEventListener('change',paint);
  reset.addEventListener('click',function(){input.value='';select.value='';paint();input.focus();});
  paint();
})();


/* Phase 7: preparation dashboard, inspired by Lucian #444.
   Read existing checklist state; do not create a second storage schema. */
function tpPrepProgress(total,done){
  return {total:total,done:done,left:total-done,percent:total?Math.round(100*done/total):null};
}
function tpPrepDeadlineState(at,allDay,open,done,now){
  if(done)return 'done';
  if(!Number.isFinite(at)||!Number.isFinite(now))return 'unknown';
  if(now<at)return 'scheduled';
  var end=at+(allDay?864e5:0);
  if(now<end)return 'action';
  if(!open)return 'elapsed';
  return now-end<=7*864e5?'action':'review';
}
(function(){
  var before=document.getElementById('before'), grid=before&&before.querySelector('.grid2');
  if(!grid)return;
  var bag=document.getElementById('tool-bag'), deadlines=document.querySelector('#brief .dlcard');
  var panel=document.createElement('div');panel.className='card prep-overview';
  panel.innerHTML='<h3>출발 준비 현황</h3><p class="prep-note">이 기기에 기록한 체크 상태입니다. 실제 예약 확정 여부와는 다릅니다. 각 항목은 중복될 수 있어 합산하지 않습니다.</p><div class="prep-metrics"></div><div class="prep-filter" role="group" aria-label="출발 전 확인 필터"><button type="button" class="btn" aria-pressed="true" data-prep-filter="all">전체</button><button type="button" class="btn" aria-pressed="false" data-prep-filter="left">미완료</button><span class="prep-count" role="status"></span></div>';
  grid.before(panel);
  var metrics=panel.querySelector('.prep-metrics'), count=panel.querySelector('.prep-count'), filter='all';
  var specs=[{label:'출발 전 확인',items:function(){return Array.from(grid.querySelectorAll('li[data-ck]'));},done:function(li){return li.getAttribute('aria-checked')==='true';}}];
  if(bag)specs.push({label:'캐리어 짐',items:function(){return Array.from(bag.querySelectorAll('li[data-bag]'));},done:function(li){return li.classList.contains('done');},open:'tool-bag'});
  if(deadlines)specs.push({label:'예약 알림 확인',reservation:true,items:function(){return Array.from(deadlines.querySelectorAll('li.dl[data-store][data-id]'));},done:function(li){try{return !!(JSON.parse(localStorage.getItem(li.dataset.store)||'{}')||{})[li.dataset.id];}catch(e){return false;}}});
  specs.forEach(function(spec){
    var node=document.createElement('div');node.className='prep-metric';
    node.innerHTML='<div class="prep-metric-top"><b></b><span class="prep-value"></span></div><progress max="100" value="0"></progress><small></small>';
    node.querySelector('b').textContent=spec.label;node.querySelector('progress').setAttribute('aria-label',spec.label+' 체크 진행률');
    if(spec.reservation){var btn=document.createElement('button');btn.type='button';btn.className='btn';btn.dataset.goto='brief';btn.textContent='예약 알림 보기';node.appendChild(btn);}
    if(spec.open){var btn=document.createElement('button');btn.type='button';btn.className='btn';btn.dataset.open=spec.open;btn.textContent='짐 목록 열기';node.appendChild(btn);}
    metrics.appendChild(node);spec.node=node;
  });
  var cards=Array.from(grid.children).filter(function(card){return card.querySelector('ul.todo');});
  cards.forEach(function(card){var el=document.createElement('p');el.className='prep-group-count';var h=card.querySelector('h3');if(h)h.after(el);card.prepCount=el;});
  var pending=false;
  function paint(){
    pending=false;
    specs.forEach(function(spec){
      var items=spec.items(), p=tpPrepProgress(items.length,items.filter(spec.done).length), n=spec.node, bar=n.querySelector('progress');
      if(spec.reservation){
        var states={done:0,scheduled:0,action:0,elapsed:0,review:0,unknown:0}, now=window.TPNow().getTime();
        items.forEach(function(li){states[tpPrepDeadlineState(new Date(li.dataset.at).getTime(),li.dataset.allday==='1',!li.classList.contains('k-due'),spec.done(li),now)]++;});
        n.querySelector('.prep-value').textContent=states.done+'건 확인';bar.hidden=true;
        n.querySelector('small').textContent='예정 '+states.scheduled+' · 확인할 시기 '+states.action+' · 마감일 경과 '+states.elapsed+' · 재확인 '+states.review+' · 시각 미상 '+states.unknown+'건. 실제 예약 여부는 별도 확인.';return;
      }
      n.querySelector('.prep-value').textContent=p.percent===null?'항목 없음':p.percent+'%';
      bar.hidden=p.percent===null;bar.value=p.percent===null?0:p.percent;
      n.querySelector('small').textContent=p.total?p.done+' / '+p.total+'개 확인 · '+p.left+'개 남음':'등록된 항목이 없습니다.';
    });
    var visible=0, total=0;
    cards.forEach(function(card){
      var rows=Array.from(card.querySelectorAll('li[data-ck]')), done=rows.filter(specs[0].done).length, shown=0;
      rows.forEach(function(li){var hide=filter==='left'&&specs[0].done(li);li.classList.toggle('prep-filtered',hide);if(!hide)shown++;});
      card.classList.toggle('prep-filtered',shown===0&&filter==='left');card.prepCount.textContent=done+' / '+rows.length+'개 완료';
      visible+=shown;total+=rows.length;
    });
    count.textContent=total===0?'등록된 출발 전 체크 항목이 없습니다.':filter==='left'&&visible===0?'미완료 항목이 없습니다.':visible+' / '+total+'개 표시';
    panel.querySelectorAll('[data-prep-filter]').forEach(function(b){b.disabled=total===0;});
  }
  function schedule(){if(!pending){pending=true;requestAnimationFrame(paint);}}
  panel.querySelectorAll('[data-prep-filter]').forEach(function(btn){btn.addEventListener('click',function(){filter=btn.dataset.prepFilter;panel.querySelectorAll('[data-prep-filter]').forEach(function(b){b.setAttribute('aria-pressed',String(b===btn));});paint();});});
  var observer=new MutationObserver(schedule);
  observer.observe(grid,{subtree:true,attributes:true,attributeFilter:['aria-checked']});
  if(bag)observer.observe(bag,{subtree:true,childList:true,attributes:true,attributeFilter:['aria-checked']});
  ['tp-dl','tp-dl-set','tp-dl-painted','storage','pageshow'].forEach(function(ev){(ev==='storage'||ev==='pageshow'?window:document).addEventListener(ev,schedule);});
  paint();
})();

/* 10.2 album paging helper */
function tpAlbumPage(page,step,count){return Math.max(0,Math.min(Math.max(0,count-1),page+step));}

/* 11.1: actual indexed results, no generated suggestions or query storage. */
function tpFindNormalize(x){return String(x||'').normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();}
function tpFindRank(rows,q,kind){
  q=tpFindNormalize(q);var words=q?q.split(' '):[];
  return rows.map(function(x,i){if(kind&&x.kind!==kind)return null;var title=tpFindNormalize(x.t),txt=tpFindNormalize(x.t+' '+x.s),body=tpFindNormalize(x.b),score=q&&title===q?12:q&&title.indexOf(q)===0?5:0;
    for(var j=0;j<words.length;j++){var w=words[j];if(txt.indexOf(w)>=0)score+=txt.indexOf(w)===0?3:2;else if(body.indexOf(w)>=0)score+=1;else return null;}return {x:x,i:i,score:score};
  }).filter(Boolean).sort(function(a,b){return b.score-a.score||a.i-b.i;}).map(function(h){return h.x;});
}
function tpFindNext(i,key,count){if(!count)return null;if(key==='ArrowUp')return i-1;if(key==='ArrowDown')return Math.min(count-1,i+1);if(key==='Home')return 0;if(key==='End')return count-1;return null;}

// Lucian 품질 기준(키보드): 버튼이 없는 긴 안내 팝업도 키보드로 스크롤할 수 있게 본문에 초점을 둘 수 있게 한다.
(function(){
  if(typeof document==='undefined') return;
  document.querySelectorAll('dialog.sheet .sheet-b').forEach(function(b){
    if(b.querySelector('a[href],button,input,select,textarea,summary,[tabindex]')) return;
    var d=b.closest('dialog'), t=d&&d.getAttribute('aria-labelledby'), h=t&&document.getElementById(t);
    b.tabIndex=0; b.setAttribute('role','region'); b.setAttribute('aria-label',(h?h.textContent.trim():'안내')+' 내용');
  });
})();

// 다녀온 여행 홈의 '여행 마무리': 끝난 다음 날부터 30일 동안, 이 휴대폰 기록으로 남은 정리를 보여 준다
(function(){
  if(typeof document==='undefined') return;
  var box=document.querySelector('.wrapup'), cf=document.getElementById('trip-cfg'); if(!box||!cf) return;
  var slug=JSON.parse(cf.textContent).trip;
  var get=function(k,d){ try{ return JSON.parse(localStorage.getItem(k))||d; }catch(e){ return d; } };
  var size=function(o){ return Object.keys(o||{}).filter(function(k){ return o[k]; }).length; };
  function paint(){
    var end=new Date(box.dataset.end+'T00:00:00'), today=window.TPNow(); today.setHours(0,0,0,0);
    var days=Math.round((today-end)/864e5); box.hidden=days<1||days>30; if(box.hidden) return;
    var log=get('tp-log-'+slug,{}), ex=get('tp-exp-'+slug,[]), mem=get('tp-mem-'+slug,{}), les=get('tp-lessons',[]);
    var n={log:Math.max(size(log.d),size(log.m)), ex:ex.length, mem:size(mem.a), les:les.filter(function(x){ return x.trip===slug; }).length};
    var say={log:n.log+'곳 남겼어요', ex:n.ex+'건 적었어요', mem:n.mem+'일 답했어요', les:n.les+'개 적었어요'}, left=0;
    box.querySelectorAll('[data-wu]').forEach(function(b){ var k=b.dataset.wu, s=b.querySelector('small'); if(!s.dataset.hint) s.dataset.hint=s.textContent;
      b.classList.toggle('on',n[k]>0); s.textContent=n[k]?say[k]:s.dataset.hint; if(!n[k]) left++; });
    box.querySelector('.wu-n').textContent=left?left+'가지 남음':'모두 시작했어요';
  }
  paint();
  document.addEventListener('close',paint,true); // 팝업을 닫으면 방금 적은 것을 반영
})();
