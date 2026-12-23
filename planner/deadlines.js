// ================================================================ 예약 오픈·마감 알림 (planner/deadlines.py 가 그린 카드를 움직인다)
// 남은 시간을 세고, 24시간 안이면 시·분, 1시간 안이면 초까지 센다. '했어요'는 이 휴대폰(localStorage tp-dl-<여행>)에만 저장된다.
(function(){
  var boxes=[].slice.call(document.querySelectorAll('[data-dl]')); if(!boxes.length) return;
  var get=function(k){ try{ return JSON.parse(localStorage.getItem(k)||'{}')||{}; }catch(e){ return {}; } };
  var put=function(k,v){ try{ localStorage.setItem(k,JSON.stringify(v)); }catch(e){} };
  var DAY=864e5, HOLD_OPEN=7*DAY, HOLD_DUE=DAY; // 열린 예약은 했어요 누를 때까지 일주일, 마감은 하루 동안 보여 준다
  var p2=function(n){ return String(n).padStart(2,'0'); };
  function left(ms,allday){
    if(allday||ms>=DAY){ // 하루 넘게 남으면 달력 날짜 차이로 센다
      var a=window.TPNow(), z=new Date(a.getTime()+ms); a.setHours(0,0,0,0); z.setHours(0,0,0,0);
      var d=Math.round((z-a)/DAY); if(d>=1) return 'D-'+d; if(allday) return '오늘'; }
    var s=Math.floor(ms/1000), h=Math.floor(s/3600), m=Math.floor(s%3600/60);
    return h?h+'시간 '+p2(m)+'분':p2(m)+':'+p2(s%60);
  }
  function paint(){
    var now=window.TPNow().getTime(), fast=false;
    boxes.forEach(function(box){
      var shown=0, soon=null, pend=0, did=0;
      box.querySelectorAll('li.dl').forEach(function(li){
        var at=new Date(li.dataset.at).getTime(), allday=li.dataset.allday==='1', ms=at-now, done=!!get(li.dataset.store)[li.dataset.id];
        var end=allday?at+DAY:at, open=!li.classList.contains('k-due'), todo=li.classList.contains('k-do');
        var past=now>=end, hide=done?(past||box.classList.contains('dlhome')):(past&&now-end>(open?HOLD_OPEN:HOLD_DUE));
        if(li.dataset.until&&now>=new Date(li.dataset.until+'T00:00:00').getTime()) hide=true; // 챙길 일은 여행이 시작되면 뜻이 없다
        li.hidden=hide; if(hide) return; shown++;
        li.classList.toggle('done',done); li.querySelector('.dl-done').setAttribute('aria-pressed',done);
        li.querySelector('.dl-done').textContent=done?'했어요 ✓':'했어요';
        var lab=li.querySelector('.dl-left'), st='';
        if(done){ lab.textContent='완료'; }
        else if(allday&&now>=at&&!past){ lab.textContent='오늘'; st='now'; }
        else if(!past&&now<at){ lab.textContent=left(ms,allday); st=ms<DAY?'soon':''; if(ms<3600e3) fast=true; }
        else { lab.textContent=todo?'지금 해요':open?'열렸어요':'마감'; st=open?'now':'gone'; }
        li.dataset.st=st;
        if(done) did++; if(!done&&st!=='gone'){ pend++; if(!soon||at<soon.at) soon={at:at,st:st,li:li}; }
      });
      box.hidden=!shown;
      var sum=box.querySelector('.dl-sum'), dot=box.querySelector('.dl-dot');
      if(sum) sum.textContent=soon&&soon.st==='now'?'지금 해야 해요':pend>1?'남은 '+pend+'건':!pend&&did?'모두 했어요':'';
      if(dot) dot.classList.toggle('off',!soon||(soon.st!=='soon'&&soon.st!=='now'));
    });
    // 출발 전 확인의 같은 항목 옆에 남은 시간
    document.querySelectorAll('ul.todo li[data-dlid]').forEach(function(t){
      var src=document.querySelector('li.dl[data-id="'+t.dataset.dlid+'"]'), tag=t.querySelector('.dl-tag'); if(!src||!tag) return;
      var lab=src.querySelector('.dl-left').textContent; tag.hidden=src.classList.contains('done')||!lab; tag.textContent=(src.classList.contains('k-open')?'오픈 ':src.classList.contains('k-do')?'추천 ':'마감 ')+lab; tag.dataset.st=src.dataset.st||'';
    });
    document.dispatchEvent(new Event('tp-dl-painted'));
    clearTimeout(paint.t); paint.t=setTimeout(paint,fast?1000:30000);
  }
  document.addEventListener('click',function(ev){
    var b=ev.target.closest&&ev.target.closest('.dl-done'); if(!b) return;
    var li=b.closest('li.dl'), k=li.dataset.store, v=get(k); v[li.dataset.id]=!v[li.dataset.id]; put(k,v);
    li.classList.add('pop'); setTimeout(function(){ li.classList.remove('pop'); },450);
    document.dispatchEvent(new CustomEvent('tp-dl-set',{detail:{id:li.dataset.id,on:!!v[li.dataset.id]}}));
    paint();
  });
  document.addEventListener('tp-dl',paint);
  document.addEventListener('visibilitychange',function(){ if(!document.hidden) paint(); });
  paint();
})();

// 여행 목록: 다녀온 여행은 맨 아래로 (가까운 여행부터)
(function(){
  var list=document.querySelector('.trips'); if(!list) return;
  var today=window.TPNow(); today.setHours(0,0,0,0);
  [].slice.call(list.children).filter(function(a){ var d=a.querySelector('.dday[data-end]'); return d&&new Date(d.dataset.end+'T00:00:00')<today; })
    .reverse().forEach(function(a){ list.appendChild(a); });
})();

// 첫 화면 '다음 여행': 여행 중이면 그 여행, 아니면 가장 가까운 예정 여행을 표지 안에 크게 (보류·다녀온 여행 제외)
(function(){
  var box=document.querySelector('.next-trip'), list=document.querySelector('.trips'); if(!box||!list) return;
  var DAY=864e5, today=window.TPNow(); today.setHours(0,0,0,0);
  var day=function(s){ return new Date(s+'T00:00:00'); };
  var best=null;
  [].slice.call(list.querySelectorAll(':scope > a.trip[data-trip-start]')).forEach(function(a){
    if(a.dataset.tripHeld==='1'||a.hidden) return;
    var s=day(a.dataset.tripStart), z=day(a.dataset.tripEnd); if(z<today) return;
    if(!best||s<best.s) best={a:a,s:s,z:z};
  });
  if(!best) return;
  var a=best.a, on=best.s<=today, n=Math.round((best.s-today)/DAY);
  box.href=a.getAttribute('href');
  box.querySelector('.nt-k').textContent=on?'여행 중 · '+(Math.round((today-best.s)/DAY)+1)+'일차':(n===0?'오늘 출발':n===1?'내일 출발 · D-1':'다음 여행 · D-'+n);
  box.querySelector('.nt-t').textContent=(a.querySelector('.ttl')||a).textContent.trim();
  box.querySelector('.nt-w').textContent=((a.querySelector('.when')||{}).textContent||'').trim();
  var img=a.querySelector('img'); if(img){ var i=new Image(); i.src=img.getAttribute('src'); i.alt=''; i.decoding='async'; box.querySelector('.nt-art').appendChild(i); } else box.classList.add('no-art');
  box.setAttribute('aria-label',box.querySelector('.nt-k').textContent+', '+box.querySelector('.nt-t').textContent+' 열기');
  box.classList.toggle('soon',on||n<=3);
  box.hidden=false;
})();

// 첫 화면은 가까운 3건, 여행 홈은 2건만 먼저 보여 주고 나머지는 '더 보기'로 (했어요·지난 건 deadlines 가 이미 숨김)
[].slice.call(document.querySelectorAll('.dlhome,.dlcard')).forEach(function(sec){
  var LIMIT=sec.classList.contains('dlhome')?3:2, all=false, btn=document.createElement('button');
  btn.type='button'; btn.className='btn dl-more'; btn.hidden=true; sec.appendChild(btn);
  function fold(){
    var vis=[].slice.call(sec.querySelectorAll('li.dl')).filter(function(li){ return !li.hidden; });
    vis.forEach(function(li,i){ li.classList.toggle('dl-extra',!all&&i>=LIMIT); });
    var more=vis.length-LIMIT; btn.hidden=more<=0; btn.setAttribute('aria-expanded',String(all));
    btn.textContent=all?'접기':more+'건 더 보기';
  }
  btn.addEventListener('click',function(){ all=!all; fold(); });
  document.addEventListener('tp-dl-painted',fold); fold();
});

// 여행 카드 그림: 다 받으면 .ok (종이색 자리에서 부드럽게 나타남). 실패해도 자리 애니메이션은 멈춘다
(function(){
  [].slice.call(document.querySelectorAll('a.trip.lm .lm-ph img')).forEach(function(img){
    var ph=img.parentNode, ok=function(){ ph.classList.add('ok'); };
    if(img.complete) ok(); else { img.addEventListener('load',ok); img.addEventListener('error',ok); }
  });
})();
