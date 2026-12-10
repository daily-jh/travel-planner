// ================================================================ 소품샵 (planner/shops.py 가 그린 화면을 움직인다)
// 날짜를 고르면 그 날 동선 지도로 바꾸고, 목록을 그 날 가까운 순으로 다시 놓는다. 목록·팝업은 빌드 때 다 그려 두고 여기선 보이기만 바꾼다.
(function(){
  var sec=document.getElementById('shops'); if(!sec) return;
  var tabs=[].slice.call(sec.querySelectorAll('[data-shv]')), rows=[].slice.call(sec.querySelectorAll('.sh-row')), figs=[].slice.call(sec.querySelectorAll('[data-shm]'));
  var filter=sec.querySelector("[data-shfilter]"), search=sec.querySelector("[data-shsearch]"), count=sec.querySelector("[data-shcount]"), fold=sec.querySelector(".sh-fold");
  var still=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;
  function pick(v,focus){
    v=String(v);
    tabs.forEach(function(b){ var on=b.dataset.shv===v; b.setAttribute('aria-selected',on); b.tabIndex=on?0:-1; if(on&&focus) b.focus(); });
    figs.forEach(function(f){ var on=f.dataset.shm===v; f.hidden=!on; if(on&&!still){ f.classList.remove('play'); void f.getBoundingClientRect(); f.classList.add('play'); } });
    rows.forEach(function(r){
      var vs=(r.dataset.vs||"").split(" "), q=(search&&search.value||"").trim().toLowerCase(), show=vs.indexOf(v)>=0&&(!filter||filter.value==="all"||r.dataset.required===filter.value)&&(!q||r.textContent.toLowerCase().includes(q)); r.hidden=!show; if(!show) return;
      var ctx=null; r.querySelectorAll('.sh-ctx').forEach(function(c){ var on=c.dataset.v===v; c.hidden=!on; if(on) ctx=c; });
      if(ctx) r.style.order=ctx.dataset.pos;
      if(!still){ r.classList.remove('in'); void r.offsetWidth; r.style.setProperty('--d',(+(ctx&&ctx.dataset.pos)||1)); r.classList.add('in'); }
    });
    sec.dataset.v=v;
    if(count) count.textContent=rows.filter(function(r){return !r.hidden;}).length+"곳";
    var visible=new Set(rows.filter(function(r){return !r.hidden;}).map(function(r){return "shop-"+r.dataset.shop;}));
    sec.querySelectorAll(".sm-pin").forEach(function(p){p.style.display=visible.has(p.dataset.open)?"":"none";});
  }
  sec.addEventListener('click',function(ev){ var b=ev.target.closest('[data-shv]'); if(b) pick(b.dataset.shv); });
  sec.addEventListener('keydown',function(ev){ var b=ev.target.closest('[data-shv]'); if(!b) return; var i=tabs.indexOf(b), n=tabs.length;
    if(ev.key==='ArrowRight'||ev.key==='ArrowLeft'){ ev.preventDefault(); pick(tabs[(i+(ev.key==='ArrowRight'?1:n-1))%n].dataset.shv,true); }
    else if(ev.key==='Home'||ev.key==='End'){ ev.preventDefault(); pick(tabs[ev.key==='Home'?0:n-1].dataset.shv,true); } });
  // 일정 탭·홈의 '근처 소품샵'에서 오면 그 날로 맞춘다 (화면 이동은 app.js data-goto 가 한다)
  document.addEventListener('click',function(ev){ var g=ev.target.closest('[data-shday]'); if(g){ if(fold) fold.open=true; if(filter) filter.value="all"; if(search) search.value=""; pick(g.dataset.shday); } else if(ev.target.closest('[href="#shops"],[data-goto="shops"]')&&fold) fold.open=true; });
  // 지도 핀: 키보드로도 열 수 있게 (핀은 data-open 이라 누르면 app.js 가 팝업을 연다)
  sec.addEventListener('keydown',function(ev){ var p=ev.target.closest('.sm-pin'); if(p&&(ev.key==='Enter'||ev.key===' ')){ ev.preventDefault(); p.dispatchEvent(new MouseEvent('click',{bubbles:true})); } });
  sec.querySelectorAll('.sm-pin').forEach(function(p){ p.setAttribute('tabindex','0'); });
  if(filter) filter.addEventListener('change',function(){pick(sec.dataset.v||'0');});
  if(search) search.addEventListener('input',function(){pick(sec.dataset.v||'0');});
  function boardNear(){
    document.querySelectorAll('table.blocks [data-shblock]').forEach(function(src){
      var row=document.querySelector('.pbd-item[data-id="'+src.dataset.shblock+'"]');
      if(!row||row.querySelector('.sh-block-near'))return;
      var name=row.querySelector('.pbd-body b');
      if(!name||name.textContent.trim()!==src.dataset.shplace.trim())return;
      row.appendChild(src.cloneNode(true));
    });
  }
  document.addEventListener('tp-plan',boardNear); boardNear();
  pick('0');
})();
