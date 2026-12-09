// 일정 직접 고치기: 시간표 항목의 시간·구분·장소·할 일·메모를 노션처럼 그 자리에서 고치고,
// 새 항목을 더하고, 대안 장소(플랜 B·후보·주변 대안·날짜별 장소)를 열어 일정에 추가하거나 기존 항목과 교체한다.
// 원본 trip.json과 캘린더(.ics)는 건드리지 않는다. 고친 내용은 이 휴대폰(localStorage tp-ed-<여행>)에만 저장한다.
// 번들에서 맨 앞에 두어, 다른 스크립트가 읽는 여행 정보(trip-cfg)를 고친 값으로 먼저 바꿔 둔다(지금 카드·다음 일정에 반영).
(function(){
  'use strict';
  var cfgEl=document.getElementById('trip-cfg'); if(!cfgEl) return;
  var C; try{ C=JSON.parse(cfgEl.textContent); }catch(e){ return; }
  var slug=C.trip, KEY='tp-ed-'+slug, days=C.days||[];
  var TYPES=['활동','점심','저녁','아침','카페','쇼핑','숙소','이동','밤'];
  var CLS={'아침':'meal','점심':'meal','저녁':'meal','밤':'cafe','카페':'cafe','이동':'move','숙소':'stay','활동':'act','쇼핑':'act'};
  var FIELDS=['time','type','place','what','move','note'];
  var LIM={time:40,type:8,place:80,what:200,move:120,note:400};
  function esc(x){ return String(x==null?'':x).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];}); }
  function clean(v,n){ return String(v==null?'':v).replace(/[\u0000-\u001f]/g,' ').trim().slice(0,n); }
  function load(){
    var s; try{ s=JSON.parse(localStorage.getItem(KEY)); }catch(e){ s=null; }
    if(!s||typeof s!=='object'||Array.isArray(s)) s={};
    var out={e:{},a:{},n:0}, bid=/^blk-(\d+)-(\d+)$/;
    Object.keys(s.e||{}).forEach(function(id){ var m=bid.exec(id), v=s.e[id]; if(!m||!days[+m[1]-1]||!days[+m[1]-1].blocks[+m[2]-1]||!v||typeof v!=='object') return;
      var o={}; FIELDS.forEach(function(f){ if(typeof v[f]==='string') o[f]=clean(v[f],LIM[f]); }); if(Object.keys(o).length) out.e[id]=o; });
    Object.keys(s.a||{}).forEach(function(k){ var d=+k; if(!(d>=1&&d<=days.length)||!Array.isArray(s.a[k])) return;
      out.a[d]=s.a[k].filter(function(x){ return x&&/^ex-\d+-\d+$/.test(x.id)&&typeof x.place==='string'&&x.place; }).slice(0,60).map(function(x){
        var o={id:x.id,q:clean(x.q,100)}; FIELDS.forEach(function(f){ o[f]=clean(x[f],LIM[f]); }); if(TYPES.indexOf(o.type)<0) o.type='활동'; return o; }); });
    out.n=Math.max(+s.n||0,0); Object.keys(out.a).forEach(function(d){ out.a[d].forEach(function(x){ var n=+x.id.split('-')[2]; if(n>out.n) out.n=n; }); });
    return out;
  }
  var S=load();
  function save(){ try{ localStorage.setItem(KEY,JSON.stringify(S)); return true; }catch(e){ say('저장 공간이 부족하거나 저장이 막혀서 고친 내용을 저장하지 못했어요.'); return false; } }
  function say(m,ms,act){ if(window.TPNotify) window.TPNotify(m,ms,act); }
  function snap(){ return JSON.stringify(S); }
  function restore(raw){ try{ S=JSON.parse(raw); }catch(e){ return; } save(); paint(); }
  function undoable(msg,before){ say(msg,6000,{label:'실행 취소',run:function(){ restore(before); say('되돌렸어요'); }}); }

  // 다른 스크립트(지금 카드·다음 일정·일지)가 읽는 정보에 고친 값을 먼저 반영한다.
  function applyCfg(){
    var changed=false;
    Object.keys(S.e).forEach(function(id){ var m=/^blk-(\d+)-(\d+)$/.exec(id), b=days[+m[1]-1].blocks[+m[2]-1];
      Object.keys(S.e[id]).forEach(function(f){ if(f==='type'||f==='time'||f==='place'||f==='what'||f==='note'){ b[f]=S.e[id][f]; changed=true; } }); });
    if(changed){ try{ cfgEl.textContent=JSON.stringify(C); }catch(e){} }
  }
  var BASE0={}; days.forEach(function(d,i){ d.blocks.forEach(function(b,j){ BASE0['blk-'+(i+1)+'-'+(j+1)]={time:b.time||'',type:b.type||'',place:b.place||'',what:b.what||'',note:b.note||''}; }); }); // 고치기 전 원본 값
  applyCfg();

  // ---------------------------------------------------------------- 화면 그리기
  var ready=false, orig={}; // 원본 칸의 HTML을 한 번 적어 두고, 고친 것을 취소하면 그대로 되돌린다
  function dayOf(id){ var m=/^(?:blk|ex)-(\d+)-/.exec(id); return m?+m[1]:0; }
  function startOf(t){ var m=/(\d{1,2}):(\d{2})/.exec(String(t||'')); return m?+m[1]*60+ +m[2]:null; }
  function timeCell(t){ var m=/^\s*(\d{1,2}:\d{2})\s*[–~-]\s*(\d{1,2}:\d{2})/.exec(t||''); return m?m[1]+'<small>~'+m[2]+'</small>':esc(t); }
  function mapHref(q){ return C.map==='naver'?'https://map.naver.com/p/search/'+encodeURIComponent(q):'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(q); }
  function current(id){ // 지금 보여 줄 값: 고친 값이 있으면 그것, 없으면 원본
    if(/^ex-/.test(id)){ var d=dayOf(id), r=(S.a[d]||[]).filter(function(x){return x.id===id;})[0]; return r||null; }
    var m=/^blk-(\d+)-(\d+)$/.exec(id); if(!m) return null; var o=orig[id]||{}, e=S.e[id]||{}, out={};
    FIELDS.forEach(function(f){ out[f]=e[f]!=null?e[f]:(o[f]!=null?o[f]:''); }); return out;
  }
  function snapshot(){
    days.forEach(function(d,i){ d.blocks.forEach(function(b,j){ var id='blk-'+(i+1)+'-'+(j+1), base=BASE0[id], tr=document.querySelector('table.blocks tr[data-open="'+id+'"]'), c=tr&&tr.children;
      orig[id]={time:base.time,type:base.type,place:base.place,what:base.what,note:base.note,move:c&&c[4]?c[4].textContent.trim():''}; }); });
    document.querySelectorAll('tr[data-open^="blk-"]').forEach(function(tr){ var id=tr.dataset.open, o=orig[id]; if(!o) return;
      var k=tr.closest('table.simple')?'s':'b'; o['row_'+k]=tr.innerHTML; });
    document.querySelectorAll('dialog[id^="blk-"]').forEach(function(dg){ var o=orig[dg.id]; if(!o) return; var t=dg.querySelector('.sheet-h b'), s=dg.querySelector('.sheet-h small'), dl=dg.querySelector('dl.kv');
      o.dlg={title:t?t.innerHTML:'',sub:s?s.innerHTML:'',dl:dl?dl.innerHTML:null}; });
  }
  function rowSimple(id,v){
    return '<td class="t">'+timeCell(v.time)+'</td><td class="place"><span class="tag '+(CLS[v.type]||'act')+'">'+esc(v.type)+'</span><b class="pl">'+esc(v.place)+'</b>'
      +(v.what?'<span class="wh">'+esc(v.what)+'</span>':'')+'<span class="ed-badge">'+(/^ex-/.test(id)?'추가':'고침')+'</span></td>';
  }
  function rowBlocks(id,v){
    return '<td class="time">'+esc(v.time)+'</td><td class="cat"><span class="tag '+(CLS[v.type]||'act')+'">'+esc(v.type)+'</span></td><td class="place">'+esc(v.place)
      +(/^ex-/.test(id)?' <span class="ed-badge">추가</span>':'')+'</td><td>'+esc(v.what)+'</td><td class="move">'+esc(v.move)+'</td><td class="note">'+esc(v.note)+'</td>';
  }
  function dlHtml(v){
    var rows=[['할 일',v.what],['이동·소요',v.move],['메모',v.note]].filter(function(r){ return r[1]&&r[1]!=='-'; });
    return rows.map(function(r){ return '<dt>'+r[0]+'</dt><dd>'+esc(r[1])+'</dd>'; }).join('');
  }
  function paintBlock(id){
    var e=S.e[id], o=orig[id]; if(!o) return; var v=current(id);
    document.querySelectorAll('tr[data-open="'+id+'"]').forEach(function(tr){ var simple=!!tr.closest('table.simple');
      if(e){ tr.innerHTML=simple?rowSimple(id,v):rowBlocks(id,v); } else { var h=o['row_'+(simple?'s':'b')]; if(h!=null) tr.innerHTML=h; }
      tr.classList.toggle('ed-done',!!e); });
    var dg=document.getElementById(id); if(!dg||!o.dlg) return; var t=dg.querySelector('.sheet-h b'), s=dg.querySelector('.sheet-h small'), dl=dg.querySelector('dl.kv');
    if(e){ if(t) t.textContent=v.place; if(s){ var day=dayOf(id); s.textContent=day+'일차 · '+v.time+' · '+v.type; } if(dl) dl.innerHTML=dlHtml(v); }
    else { if(t) t.innerHTML=o.dlg.title; if(s) s.innerHTML=o.dlg.sub; if(dl&&o.dlg.dl!=null) dl.innerHTML=o.dlg.dl; }
    var ctl=dg.querySelector('.ed-ctl'); if(ctl){ var rs=ctl.querySelector('[data-ed="reset"]'); if(rs) rs.hidden=!e; }
  }
  function addedRowInto(tbody,row,tr){ // 시작 시각 순서에 맞는 자리에 끼운다
    var st=startOf(row.time), rows=[].slice.call(tbody.querySelectorAll('tr[data-open]')), before=null;
    if(st!==null){ for(var i=0;i<rows.length;i++){ var rs=startOf(rows[i].children[0].textContent); if(rs!==null&&rs>st){ before=rows[i]; break; } } }
    tbody.insertBefore(tr,before);
  }
  function paintAdded(){
    document.querySelectorAll('tr[data-ed-added]').forEach(function(tr){ tr.remove(); });
    document.querySelectorAll('dialog[data-ed-added]').forEach(function(d){ d.remove(); });
    Object.keys(S.a).forEach(function(k){ var d=+k, date=days[d-1]&&days[d-1].date; if(!date) return;
      var simple=document.querySelector('details.day[data-date="'+date+'"] table.simple.tl tbody');
      var first=document.querySelector('table.blocks tr[data-open^="blk-'+d+'-"]'), blocks=first&&first.parentNode;
      S.a[k].forEach(function(row){
        if(simple){ var tr=document.createElement('tr'); tr.className='tap '+(row.type==='이동'?'mv':(CLS[row.type]==='meal'?'meal':''))+' ed-added'; tr.dataset.open=row.id; tr.dataset.edAdded='1'; tr.tabIndex=0; tr.setAttribute('role','button'); tr.innerHTML=rowSimple(row.id,row); addedRowInto(simple,row,tr); }
        if(blocks){ var tb=document.createElement('tr'); tb.className='tap ed-added'; tb.dataset.open=row.id; tb.dataset.edAdded='1'; tb.tabIndex=0; tb.setAttribute('role','button'); tb.innerHTML=rowBlocks(row.id,row); addedRowInto(blocks,row,tb); }
        document.body.appendChild(addedDialog(row,d));
      }); });
  }
  function addedDialog(row,d){
    var dg=document.createElement('dialog'); dg.className='sheet'; dg.id=row.id; dg.dataset.edAdded='1'; dg.setAttribute('aria-labelledby',row.id+'-t');
    var day=days[d-1], acc=document.querySelector('details.day[data-date="'+day.date+'"]'); if(acc) dg.style.setProperty('--accent',getComputedStyle(acc).getPropertyValue('--accent'));
    dg.innerHTML='<div class="sheet-h"><div><b id="'+row.id+'-t">'+esc(row.place)+'</b><small>'+d+'일차 · '+esc(row.time||'시간 미정')+' · '+esc(row.type)+' · 내가 추가</small></div><button class="x" type="button" data-close aria-label="닫기">✕</button></div>'
      +'<div class="sheet-b"><dl class="kv">'+dlHtml(row)+'</dl><div class="row">'+(row.place?'<a class="btn" href="'+mapHref(row.q||row.place)+'" target="_blank" rel="noopener">'+(C.map==='naver'?'네이버 지도':'구글 지도')+'</a>':'')+'</div>'
      +'<div class="ed-ctl" data-id="'+row.id+'"><button type="button" data-ed="edit" data-id="'+row.id+'">고치기</button><button type="button" data-ed="del" data-id="'+row.id+'">삭제</button></div></div>';
    return dg;
  }
  function paintDayButtons(){
    document.querySelectorAll('.ed-addrow').forEach(function(x){ x.remove(); });
    days.forEach(function(d,i){
      var det=document.querySelector('details.day[data-date="'+d.date+'"]'), tbl=det&&det.querySelector('table.simple.tl');
      var host=function(where){ var p=document.createElement('div'); p.className='ed-addrow'; p.innerHTML='<button type="button" class="day-go" data-ed="add" data-day="'+(i+1)+'">＋ 일정 추가</button>'; where(p); };
      if(tbl) host(function(p){ tbl.insertAdjacentElement('afterend',p); });
      var first=document.querySelector('table.blocks tr[data-open^="blk-'+(i+1)+'-"]'), card=first&&first.closest('.card');
      if(card) host(function(p){ card.insertAdjacentElement('afterend',p); });
    });
  }
  function paintCtl(){
    document.querySelectorAll('dialog[id^="blk-"]').forEach(function(dg){ if(dg.querySelector('.ed-ctl')) return; var id=dg.id, plan=dg.querySelector('.plan-ctl'), c=document.createElement('div'); c.className='ed-ctl'; c.dataset.id=id;
      c.innerHTML='<button type="button" data-ed="edit" data-id="'+id+'">고치기</button><button type="button" data-ed="reset" data-id="'+id+'" hidden>원래대로</button>';
      if(plan) plan.insertAdjacentElement('afterend',c); else dg.querySelector('.sheet-b').appendChild(c); });
  }
  function paint(){
    if(!ready) return;
    Object.keys(orig).forEach(paintBlock); paintAdded(); paintCtl(); paintDayButtons();
    document.dispatchEvent(new Event('tp-plan'));
  }

  // ---------------------------------------------------------------- 고치기·추가 시트
  var dlg=null, form=null, mode=null; // mode: {kind:'edit'|'add', id, day}
  function typeOptions(sel){ return TYPES.map(function(t){ return '<option'+(t===sel?' selected':'')+'>'+t+'</option>'; }).join(''); }
  function build(){
    if(dlg) return; dlg=document.createElement('dialog'); dlg.className='sheet ed-sheet'; dlg.id='ed-sheet'; dlg.setAttribute('aria-labelledby','ed-sheet-t');
    dlg.innerHTML='<div class="sheet-h"><div><b id="ed-sheet-t">일정 고치기</b><small class="ed-sub"></small></div><button class="x" type="button" data-close aria-label="닫기">✕</button></div>'
      +'<div class="sheet-b"><form class="ed-f" novalidate>'
      +'<label class="ed-day-l" hidden>일차<select name="day"></select></label>'
      +'<label>시간<input name="time" placeholder="예: 11:30–12:30" maxlength="40" autocomplete="off"></label>'
      +'<label>구분<select name="type">'+typeOptions('활동')+'</select></label>'
      +'<label>장소<input name="place" placeholder="장소나 할 일 이름" maxlength="80" required autocomplete="off"></label>'
      +'<label>할 일<input name="what" maxlength="200" autocomplete="off"></label>'
      +'<label>이동·소요<input name="move" maxlength="120" autocomplete="off"></label>'
      +'<label>메모<textarea name="note" rows="3" maxlength="400"></textarea></label>'
      +'<p class="ed-err" role="alert" hidden></p>'
      +'<div class="ed-btns"><button type="submit" class="btn primary">저장</button><button type="button" class="btn" data-ed="cancel">취소</button></div>'
      +'<p class="ed-note">이 휴대폰에만 저장돼요. 캘린더 파일과 일행 화면은 바뀌지 않아요.</p></form></div>';
    document.body.appendChild(dlg); form=dlg.querySelector('form');
    form.addEventListener('submit',function(ev){ ev.preventDefault(); submitForm(); });
    dlg.addEventListener('close',function(){ mode=null; });
  }
  function fillDays(sel,val){ var s=form.elements.day; s.innerHTML=days.map(function(d,i){ var p=d.date.split('-'); return '<option value="'+(i+1)+'"'+((i+1)===val?' selected':'')+'>'+(i+1)+'일차 · '+(+p[1])+'/'+(+p[2])+'</option>'; }).join(''); }
  function openForm(m,v){
    build(); mode=m; var edit=m.kind==='edit', dayL=dlg.querySelector('.ed-day-l');
    dlg.querySelector('#ed-sheet-t').textContent=edit?'일정 고치기':'일정 추가';
    dlg.querySelector('.ed-sub').textContent=edit?(dayOf(m.id)+'일차 · '+(v.place||'')):(m.day+'일차에 새 항목');
    dayL.hidden=true; if(!edit){ fillDays(null,m.day); dayL.hidden=false; }
    form.elements.time.value=v.time||''; form.elements.type.innerHTML=typeOptions(v.type||'활동'); form.elements.place.value=v.place||'';
    form.elements.what.value=v.what||''; form.elements.move.value=v.move||''; form.elements.note.value=v.note||'';
    var er=form.querySelector('.ed-err'); er.hidden=true; er.textContent='';
    document.querySelectorAll('dialog[open]').forEach(function(d){ if(d!==dlg&&d.close) d.close(); });
    if(!dlg.open) dlg.showModal(); document.body.classList.add('sheet-open');
    setTimeout(function(){ form.elements.place.focus(); },60);
  }
  function validTime(t){ if(!t) return true; return /^\s*\d{1,2}:\d{2}(\s*[–~-]\s*\d{1,2}:\d{2})?\s*$/.test(t)||/[가-힣]/.test(t); }
  function submitForm(){
    var f=form.elements, v={}, er=form.querySelector('.ed-err'); FIELDS.forEach(function(k){ v[k]=clean(f[k].value,LIM[k]); });
    v.time=v.time.replace(/\s*[~-]\s*/,'–').replace(/\s+/g,' ');
    var msg=!v.place?'장소나 할 일 이름을 적어 주세요.':!validTime(v.time)?'시간은 11:30 또는 11:30–12:30처럼 적어 주세요. (비워 둬도 돼요)':'';
    if(msg){ er.textContent=msg; er.hidden=false; (!v.place?f.place:f.time).focus(); return; }
    var before=snap();
    if(mode.kind==='edit'){
      var o=orig[mode.id], rec={}; if(/^ex-/.test(mode.id)){ var d=dayOf(mode.id), r=S.a[d].filter(function(x){return x.id===mode.id;})[0]; FIELDS.forEach(function(k){ r[k]=v[k]; }); }
      else { FIELDS.forEach(function(k){ if(v[k]!==(o[k]||'')) rec[k]=v[k]; }); if(Object.keys(rec).length) S.e[mode.id]=rec; else delete S.e[mode.id]; }
    } else {
      var day=+f.day.value||mode.day; S.n+=1; var id='ex-'+day+'-'+S.n; (S.a[day]=S.a[day]||[]).push({id:id,q:mode.q||'',time:v.time,type:v.type,place:v.place,what:v.what,move:v.move,note:v.note}); mode.newId=id;
    }
    if(!save()){ restore(before); return; }
    var id2=mode.kind==='edit'?mode.id:mode.newId, msg=mode.kind==='edit'?'고쳤어요':'일정에 추가했어요'; dlg.close(); paint();
    reopen(id2,msg,before);
  }
  // 바뀐 항목의 팝업을 다시 열어 결과를 보여 주고, 팝업 위에 '실행 취소' 알림을 띄운다(팝업 뒤에 가려지지 않게 열린 뒤에 띄운다).
  function reopen(id,msg,before){ setTimeout(function(){ openSheet(id); setTimeout(function(){ undoable(msg,before); },60); },380); }
  function openSheet(id){ var d=document.getElementById(id); if(d&&d.showModal&&!d.open){ d.showModal(); document.body.classList.add('sheet-open'); } }

  // ---------------------------------------------------------------- 대안 장소를 일정에 넣기
  var pdlg=null, pform=null, place=null;
  function guessType(cat){ cat=String(cat||''); if(/카페|커피|디저트|베이커리/.test(cat)) return '카페'; if(/쇼핑|상점|마트|시장|가게|소품/.test(cat)) return '쇼핑'; if(/식당|맛집|국밥|면|라멘|우동|고기|식사|음식|밥|야시장|먹거리|요리/.test(cat)) return '점심'; return '활동'; }
  function itemsOfDay(d){ var out=[]; (days[d-1]&&days[d-1].blocks||[]).forEach(function(b,j){ var id='blk-'+d+'-'+(j+1), v=current(id); if(v&&v.type!=='이동') out.push({id:id,v:v}); });
    (S.a[d]||[]).forEach(function(r){ if(r.type!=='이동') out.push({id:r.id,v:r}); });
    out.sort(function(a,b){ var x=startOf(a.v.time), y=startOf(b.v.time); return (x==null?1e4:x)-(y==null?1e4:y); }); return out; }
  function buildPlace(){
    if(pdlg) return; pdlg=document.createElement('dialog'); pdlg.className='sheet ed-sheet'; pdlg.id='ed-place'; pdlg.setAttribute('aria-labelledby','ed-place-t');
    pdlg.innerHTML='<div class="sheet-h"><div><b id="ed-place-t">일정에 넣기</b><small class="ed-psub"></small></div><button class="x" type="button" data-close aria-label="닫기">✕</button></div>'
      +'<div class="sheet-b"><form class="ed-f" novalidate>'
      +'<label>일차<select name="day"></select></label>'
      +'<fieldset class="ed-how"><legend>어떻게 넣을까요?</legend><label class="ed-r"><input type="radio" name="how" value="add" checked> 새 항목으로 추가</label><label class="ed-r"><input type="radio" name="how" value="replace"> 기존 항목과 교체</label></fieldset>'
      +'<label class="ed-target-l" hidden>교체할 항목<select name="target"></select></label>'
      +'<label class="ed-time-l">시간<input name="time" placeholder="예: 14:00–15:00 (비워 둬도 돼요)" maxlength="40" autocomplete="off"></label>'
      +'<label>구분<select name="type"></select></label>'
      +'<label>메모<textarea name="note" rows="2" maxlength="400"></textarea></label>'
      +'<p class="ed-err" role="alert" hidden></p>'
      +'<div class="ed-btns"><button type="submit" class="btn primary">일정에 넣기</button><button type="button" class="btn" data-ed="cancel">취소</button></div>'
      +'<p class="ed-note">교체하면 선택한 항목의 장소가 바뀌고 시간·이동·예약은 그대로예요. 실제 예약은 따로 바꿔 주세요.</p></form></div>';
    document.body.appendChild(pdlg); pform=pdlg.querySelector('form');
    pform.addEventListener('submit',function(ev){ ev.preventDefault(); submitPlace(); });
    pform.addEventListener('change',function(ev){ if(ev.target.name==='day'){ fillTargets(); } if(ev.target.name==='how'||ev.target.name==='target'){ syncHow(); } });
  }
  function fillTargets(){
    var d=+pform.elements.day.value, items=itemsOfDay(d), sel=pform.elements.target;
    sel.innerHTML=items.map(function(it){ return '<option value="'+it.id+'">'+esc((it.v.time||'시간 미정')+' · '+it.v.place)+'</option>'; }).join('')||'<option value="">교체할 항목이 없어요</option>';
    var how=pform.elements.how.value; pform.querySelector('input[value=replace]').disabled=!items.length; if(!items.length&&how==='replace'){ pform.querySelector('input[value=add]').checked=true; } syncHow();
  }
  function syncHow(){ var rep=pform.elements.how.value==='replace'; pform.querySelector('.ed-target-l').hidden=!rep; pform.querySelector('.ed-time-l').hidden=rep; }
  function openPlace(p){
    buildPlace(); place=p; var d=+p.day>=1&&+p.day<=days.length?+p.day:todayIndex();
    pdlg.querySelector('.ed-psub').textContent=p.name; var s=pform.elements.day;
    s.innerHTML=days.map(function(x,i){ var q=x.date.split('-'); return '<option value="'+(i+1)+'"'+((i+1)===d?' selected':'')+'>'+(i+1)+'일차 · '+(+q[1])+'/'+(+q[2])+'</option>'; }).join('');
    pform.elements.type.innerHTML=typeOptions(guessType(p.cat)); pform.elements.time.value=''; pform.elements.note.value=p.note||'';
    pform.querySelector('input[value=add]').checked=true; fillTargets();
    var er=pform.querySelector('.ed-err'); er.hidden=true;
    document.querySelectorAll('dialog[open]').forEach(function(x){ if(x!==pdlg&&x.close) x.close(); });
    pdlg.showModal(); document.body.classList.add('sheet-open');
  }
  function todayIndex(){ var n=new Date(), ds=n.getFullYear()+'-'+String(n.getMonth()+1).padStart(2,'0')+'-'+String(n.getDate()).padStart(2,'0'); for(var i=0;i<days.length;i++){ if(days[i].date===ds) return i+1; } return 1; }
  function submitPlace(){
    var f=pform.elements, how=f.how.value, d=+f.day.value, before=snap(), er=pform.querySelector('.ed-err'), time=clean(f.time.value,40).replace(/\s*[~-]\s*/,'–'), note=clean(f.note.value,400), type=f.type.value, id;
    if(how==='add'&&!validTime(time)){ er.textContent='시간은 14:00 또는 14:00–15:00처럼 적어 주세요. (비워 둬도 돼요)'; er.hidden=false; f.time.focus(); return; }
    if(how==='replace'){
      id=f.target.value; if(!id){ er.textContent='교체할 항목을 골라 주세요.'; er.hidden=false; return; }
      var cur=current(id), prev=cur.place;
      if(/^ex-/.test(id)){ var r=S.a[dayOf(id)].filter(function(x){return x.id===id;})[0]; r.place=place.name; r.q=place.q||''; if(note) r.note=note; r.what=''; }
      else { var o=orig[id], rec=S.e[id]||{}; rec.place=place.name; rec.what=''; if(note||place.note) rec.note=note; if(type&&type!==o.type) rec.type=type; S.e[id]=rec; }
      if(!save()){ restore(before); return; } pdlg.close(); paint();
      reopen(id,'‘'+prev+'’을(를) ‘'+place.name+'’(으)로 바꿨어요',before); return;
    } else {
      S.n+=1; id='ex-'+d+'-'+S.n; (S.a[d]=S.a[d]||[]).push({id:id,q:place.q||'',time:time,type:type,place:place.name,what:'',move:'',note:note});
      if(!save()){ restore(before); return; } pdlg.close(); paint();
      reopen(id,'‘'+place.name+'’을(를) '+d+'일차에 추가했어요',before);
    }
  }

  // ---------------------------------------------------------------- 클릭 처리
  document.addEventListener('click',function(ev){
    var b=ev.target.closest&&ev.target.closest('[data-ed]'); if(!b) return; var a=b.dataset.ed;
    if(a==='cancel'){ var d=b.closest('dialog'); if(d) d.close(); return; }
    if(a==='add'){ ev.preventDefault(); openForm({kind:'add',day:+b.dataset.day},{type:'활동'}); return; }
    if(a==='edit'){ var id=b.dataset.id, v=current(id); if(v) openForm({kind:'edit',id:id},v); return; }
    if(a==='reset'){ var id2=b.dataset.id, before=snap(); delete S.e[id2]; if(save()){ paint(); undoable('원래대로 돌렸어요',before); } else restore(before); return; }
    if(a==='del'){ var id3=b.dataset.id, d3=dayOf(id3), before3=snap(), row=(S.a[d3]||[]).filter(function(x){return x.id===id3;})[0]; if(!row) return;
      var go=function(){ S.a[d3]=S.a[d3].filter(function(x){return x.id!==id3;}); if(!S.a[d3].length) delete S.a[d3]; if(!save()){ restore(before3); return; } var dd=document.getElementById(id3); if(dd&&dd.open) dd.close(); paint(); undoable('‘'+row.place+'’을(를) 지웠어요',before3); };
      go(); return; }
    if(a==='place'){ ev.preventDefault(); openPlace({name:b.dataset.name,q:b.dataset.q,cat:b.dataset.cat,note:b.dataset.note,day:b.dataset.day}); return; }
  });
  window.TPEdit={add:function(p){ openPlace(p); }, state:function(){ return S; }};

  function init(){ snapshot(); ready=true; paint(); }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',init); else init();
})();
