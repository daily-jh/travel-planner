// ================================================================ 소품샵 (planner/shops.py 가 그린 화면을 움직인다)
// 날짜를 고르면 그 날 동선 지도로 바꾸고, 목록을 그 날 가까운 순으로 다시 놓는다. 목록·팝업은 빌드 때 다 그려 두고 여기선 보이기만 바꾼다.
(function(){
  var sec=document.getElementById('shops'); if(!sec) return;
  var tabs=[].slice.call(sec.querySelectorAll('.sh-seg [data-shv]')), rows=[].slice.call(sec.querySelectorAll('.sh-row')), figs=[].slice.call(sec.querySelectorAll('[data-shm]'));
  var filter=sec.querySelector("[data-shfilter]"), search=sec.querySelector("[data-shsearch]"), count=sec.querySelector("[data-shcount]"), fold=sec.querySelector(".sh-fold");
  var still=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;
  var mapFold=sec.querySelector('.sh-map'), activeShop=null;
  function loadBasemap(f){
    if(!f||!mapFold||!mapFold.open||(fold&&!fold.open))return;
    f.querySelectorAll('.sm-panel').forEach(function(panel){
      if(panel.dataset.tilesStarted)return;
      var art=panel.querySelector('image[data-art-src]');
      if(art){
        panel.dataset.tilesStarted='1';
        var st=panel.querySelector('.sm-tile-status');
        if(st)st.textContent='그림 지도 불러오는 중…';
        art.addEventListener('load',function(){panel.classList.add('sm-basemap-ready');if(st)st.textContent='선은 일정 순서대로 걷는 길이에요';},{once:true});
        art.addEventListener('error',function(){art.remove();if(st)st.textContent='그림 지도를 불러오지 못했어요. 핀과 일정은 볼 수 있어요.';},{once:true});
        art.setAttribute('href',art.dataset.artSrc);
        return;
      }
      var tiles=Array.from(panel.querySelectorAll('image[data-gsi-src]')),status=panel.querySelector('.sm-tile-status'),done=0,failed=0;
      if(!tiles.length)return;
      panel.dataset.tilesStarted='1';
      if(status)status.textContent='지도 배경 불러오는 중…';
      function finish(ok){
        done++;if(!ok)failed++;
        if(done===tiles.length){
          panel.classList.toggle('sm-basemap-ready',failed===0);
          if(status)status.textContent=failed?'일부 지도 배경을 불러오지 못했어요. 핀과 일정은 볼 수 있어요.':'실제 지형 · 일정 연결선은 개략 표시';
        }
      }
      tiles.forEach(function(tile){
        tile.addEventListener('load',function(){finish(true);},{once:true});
        tile.addEventListener('error',function(){tile.remove();finish(false);},{once:true});
        tile.setAttribute('href',tile.dataset.gsiSrc);
      });
    });
  }
  function replay(f){
    loadBasemap(f);
    if(!still&&f&&mapFold&&mapFold.open&&(!fold||fold.open)){
      f.classList.remove('play');void f.getBoundingClientRect();f.classList.add('play');
    }
  }
  function mark(id){
    activeShop=id||null;
    rows.forEach(function(r){r.classList.toggle('is-linked',!!id&&'shop-'+r.dataset.shop===id);});
    sec.querySelectorAll('.sm-pin').forEach(function(p){p.classList.toggle('is-linked',!!id&&p.dataset.open===id);});
    sec.querySelectorAll('.sm-pin-connector').forEach(function(p){p.classList.toggle('is-linked',!!id&&p.dataset.shopConnector===id);});
    sec.querySelectorAll('.sm-near').forEach(function(p){p.classList.toggle('is-linked',!!id&&p.dataset.near===id);});
    sec.querySelectorAll('.sm-hoverline').forEach(function(line){
      var panel=line.closest('.sm-panel'), pin=id&&Array.from(panel.querySelectorAll('.sm-pin')).find(function(p){return p.dataset.open===id&&p.style.display!=='none';});
      line.textContent=pin?pin.getAttribute('aria-label'):'번호를 선택하면 매장 상세가 열려요.';
    });
  }
  function shopId(el){var p=el&&el.closest&&el.closest('.sm-pin,.sh-row');return p?(p.dataset.open||'shop-'+p.dataset.shop):null;}
  sec.addEventListener('pointerover',function(ev){var id=shopId(ev.target);if(id&&id!==activeShop)mark(id);});
  sec.addEventListener('pointerout',function(ev){var id=shopId(ev.target);if(id&&id!==shopId(ev.relatedTarget))mark(shopId(ev.relatedTarget));});
  sec.addEventListener('focusin',function(ev){var id=shopId(ev.target);if(id)mark(id);});
  sec.addEventListener('focusout',function(ev){var id=shopId(ev.target);if(id&&id!==shopId(ev.relatedTarget))mark(shopId(ev.relatedTarget));});
  if(mapFold)mapFold.addEventListener('toggle',function(){if(mapFold.open)replay(figs.find(function(f){return !f.hidden;}));});
  if(fold)fold.addEventListener('toggle',function(){if(fold.open)replay(figs.find(function(f){return !f.hidden;}));});
  function pick(v,focus){
    v=String(v); var changed=sec.dataset.v!==v; mark(null);
    tabs.forEach(function(b){ var on=b.dataset.shv===v; b.setAttribute('aria-selected',on); b.tabIndex=on?0:-1; if(on&&focus) b.focus(); });
    sec.querySelectorAll('.sm-day-chips [data-shv]').forEach(function(b){ b.setAttribute('aria-pressed',b.dataset.shv===v); });
    figs.forEach(function(f){ var on=f.dataset.shm===v; f.hidden=!on; if(on&&changed)replay(f); });
    rows.forEach(function(r){
      var vs=(r.dataset.vs||"").split(" "), q=(search&&search.value||"").trim().toLowerCase(), show=vs.indexOf(v)>=0&&(!filter||filter.value==="all"||r.dataset.required===filter.value)&&(!q||r.textContent.toLowerCase().includes(q)); r.hidden=!show; if(!show) return;
      var ctx=null; r.querySelectorAll('.sh-ctx').forEach(function(c){ var on=c.dataset.v===v; c.hidden=!on; if(on) ctx=c; });
      if(ctx) r.style.order=ctx.dataset.pos;
      if(!still&&changed){ r.classList.remove('in'); void r.offsetWidth; r.style.setProperty('--d',Math.min(8,(+(ctx&&ctx.dataset.pos)||1))); r.classList.add('in'); }
    });
    sec.dataset.v=v;
    if(count) count.textContent=rows.filter(function(r){return !r.hidden;}).length+"곳";
    var visible=new Set(rows.filter(function(r){return !r.hidden;}).map(function(r){return "shop-"+r.dataset.shop;}));
    sec.querySelectorAll(".sm-pin").forEach(function(p){p.style.display=visible.has(p.dataset.open)?"":"none";});
    sec.querySelectorAll(".sm-pin-connector").forEach(function(p){p.style.display=visible.has(p.dataset.shopConnector)?"":"none";});
  }
  sec.addEventListener('click',function(ev){ var b=ev.target.closest('[data-shv]'); if(!b) return; var chip=b.closest('.sm-day-chips'); pick(b.dataset.shv); if(chip){ var nc=sec.querySelector('[data-shm="'+b.dataset.shv+'"] .sm-day-chips [data-shv="'+b.dataset.shv+'"]'); if(nc) nc.focus({preventScroll:true}); } });
  sec.addEventListener('keydown',function(ev){ var b=ev.target.closest('.sh-seg [data-shv]'); if(!b) return; var i=tabs.indexOf(b), n=tabs.length;
    if(ev.key==='ArrowRight'||ev.key==='ArrowLeft'){ ev.preventDefault(); pick(tabs[(i+(ev.key==='ArrowRight'?1:n-1))%n].dataset.shv,true); }
    else if(ev.key==='Home'||ev.key==='End'){ ev.preventDefault(); pick(tabs[ev.key==='Home'?0:n-1].dataset.shv,true); } });
  // 일정 탭·홈의 '근처 소품샵'에서 오면 그 날로 맞춘다 (화면 이동은 app.js data-goto 가 한다)
  // 일정 카드의 '근거리 소품샵'에서 오면: 그 일정 기준으로 가까운 가게를 위로, 지도엔 동선까지 걷는 길을 강조
  var fromBox=document.createElement('p'); fromBox.className='sh-from'; fromBox.hidden=true; fromBox.setAttribute('role','status');
  var list=sec.querySelector('.sh-list'); if(list) list.parentNode.insertBefore(fromBox,list);
  function fromBlock(btn){
    var ids=(btn&&btn.dataset.shbids||'').split(' ').filter(Boolean), hit=[];
    sec.querySelectorAll('.sm-near.is-from').forEach(function(n){n.classList.remove('is-from');});
    rows.forEach(function(r){ r.classList.remove('is-from'); if(!ids.length||r.hidden) return;
      var c=r.querySelector('.sh-ctx:not([hidden])'); if(c&&ids.indexOf(c.dataset.bid)>=0){ r.classList.add('is-from'); r.style.order=-100+(+c.dataset.pos||0); hit.push(r);
        sec.querySelectorAll('.sm-near[data-near="shop-'+r.dataset.shop+'"]').forEach(function(n){n.classList.add('is-from');}); } });
    if(!hit.length){ fromBox.hidden=true; return; }
    fromBox.innerHTML='<b></b> 근처 소품샵 '+hit.length+'곳을 위에 모았어요. 지도 점선은 그 일정까지 걷는 길이에요. <button type="button" class="linkbtn">전체 보기</button>';
    fromBox.querySelector('b').textContent='‘'+(btn.dataset.shplace||'').split('·')[0].trim()+'’';
    fromBox.querySelector('button').onclick=function(){ fromBlock(null); pick(sec.dataset.v||'0'); };
    fromBox.hidden=false;
  }
  document.addEventListener('click',function(ev){ var g=ev.target.closest('[data-shday]'); if(g){ if(fold) fold.open=true; if(filter) filter.value="all"; if(search) search.value=""; pick(g.dataset.shday); fromBlock(g.dataset.shbids?g:null); } else if(ev.target.closest('[href="#shops"],[data-goto="shops"]')&&fold) fold.open=true; });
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
  
  sec.addEventListener('change',function(ev){
    var dchk=ev.target.closest('[data-smday]');
    if(dchk){ var dp=dchk.closest('.sm-panel'); if(dp) dp.querySelectorAll('.sm-day-layer[data-day="'+dchk.dataset.smday+'"]').forEach(function(g){ g.classList.toggle('is-off',!dchk.checked); }); return; }
    var chk=ev.target.closest('[data-smlayer]'); if(!chk) return;
    var panel=chk.closest('.sm-panel'); if(!panel) return;
    var kind=chk.dataset.smlayer;
    if(kind==='routes'){ panel.querySelectorAll('.sm-layer-routes').forEach(function(rg){ rg.style.display=chk.checked?'':'none'; }); }
    else if(kind==='near'){ panel.querySelectorAll('.sm-layer-near').forEach(function(g){ g.style.display=chk.checked?'':'none'; }); }
    else if(kind==='landmarks'){ var lg=panel.querySelector('.sm-layer-landmarks'); if(lg) lg.style.display=chk.checked?'':'none'; }
    else if(kind==='required-only'){ if(filter){ filter.value=chk.checked?'1':'all'; pick(sec.dataset.v||'0'); } }
  });
  if(filter) filter.addEventListener('change',function(){
    sec.querySelectorAll('[data-smlayer="required-only"]').forEach(function(el){ el.checked=(filter.value==='1'); });
  });
  pick('0');
})();
