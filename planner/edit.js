// 일정 보드: 노션처럼 그 자리에서 일정을 고친다.
// - ⋮⋮를 끌어(또는 키보드 ↑↓) 순서를 바꾸면 옮긴 자리부터 뒤 일정 시간이 자동으로 이어진다.
// - 예약·항공처럼 시간이 정해진 일정은 '고정'이라 움직이지 않고, 겹치면 알려 준다.
// - 시간을 누르면 시작·길이를 바꾸고, '늦어졌어요 +10분'으로 뒤 일정을 한 번에 민다.
// - 항목 고치기·추가·삭제·다른 날로 옮기기, 대안 장소(플랜 B·후보·주변 대안)를 일정에 추가·교체, 하루 코스(플랜 B) 통째로 바꾸기.
// 원본 trip.json과 캘린더(.ics)는 건드리지 않는다. 바꾼 내용은 이 휴대폰(localStorage tp-ed-<여행>)에 저장하고, '일행과 공유' 링크로 날짜별로 주고받는다(TPPlanShare).
// 번들 맨 앞에서 여행 정보(trip-cfg)를 바꾼 순서·시간으로 먼저 고쳐 써서, 지금 카드·다음 일정·일지가 같은 일정을 본다.
(function(){
  'use strict';
  var cfgEl=document.getElementById('trip-cfg'); if(!cfgEl) return;
  var C; try{ C=JSON.parse(cfgEl.textContent); }catch(e){ return; }
  var slug=C.trip, KEY='tp-ed-'+slug, days=C.days||[];
  var TYPES=['활동','아침','점심','저녁','카페','쇼핑','숙소','이동','밤'];
  var CLS={'아침':'meal','점심':'meal','저녁':'meal','밤':'cafe','카페':'cafe','이동':'move','숙소':'stay','활동':'act','쇼핑':'act'};
  var FIELDS=['time','type','place','what','move','note'];
  var LIM={time:40,type:8,place:80,what:200,move:120,note:400};
  function esc(x){ return String(x==null?'':x).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];}); }
  function clean(v,n){ return String(v==null?'':v).replace(/[\u0000-\u001f]/g,' ').trim().slice(0,n); }
  function pad(n){ return String(n).padStart(2,'0'); }

  // ---------------------------------------------------------------- 시간
  function pt(t){ var m=/(\d{1,2}):(\d{2})(?:\s*[–~—-]\s*(?:다음날\s*)?(\d{1,2}):(\d{2}))?/.exec(String(t||'')); if(!m) return {s:null,e:null};
    var s=+m[1]*60+ +m[2], e=m[3]!=null?+m[3]*60+ +m[4]:null; if(e!=null&&e<s) e+=1440; return {s:s,e:e}; }
  function hhmm(x){ x=((x%1440)+1440)%1440; return pad(Math.floor(x/60))+':'+pad(x%60); }
  function fmt(s,e){ return e==null?hhmm(s):hhmm(s)+'–'+hhmm(e); }
  function durTxt(m){ if(m==null||m<0) return ''; var h=Math.floor(m/60), r=m%60; return (h?h+'시간':'')+(h&&r?' ':'')+(r?r+'분':(h?'':'0분')); }

  // ---------------------------------------------------------------- 원본 (고치기 전)
  var BASE={}, META={}, IDS={}, IMPL={};
  days.forEach(function(d,i){ var di=i+1; IDS[di]=[];
    d.blocks.forEach(function(b,j){ var id='blk-'+di+'-'+(j+1); IDS[di].push(id);
      BASE[id]={time:b.time||'',type:b.type||'활동',place:b.place||'',what:b.what||'',move:b.move||'',note:b.note||''};
      META[id]={fl:b.fl||[],alert:b.alert||null,area:b.area||'',map_query:b.map_query||'',travel_mode:b.travel_mode||''}; });
    // 끝 시각이 없는 일정('12:30')은 원래 다음 일정까지를 머무는 시간으로 본다
    IDS[di].forEach(function(id,k){ var t=pt(BASE[id].time); if(t.s==null||t.e!=null) return; var nx=null;
      for(var q=k+1;q<IDS[di].length;q++){ var u=pt(BASE[IDS[di][q]].time); if(u.s!=null){ nx=u.s; break; } }
      var g=nx!=null?nx-t.s:null; IMPL[id]=(g>0&&g<=240)?g:30; });
  });
  function flightPin(di,time){ var t=pt(time), date=days[di-1]&&days[di-1].date; if(t.s==null) return false;
    return (C.flights||[]).some(function(f){ return f.date===date&&pt(f.dep).s===t.s; }); }

  // ---------------------------------------------------------------- 저장된 바꾼 내용
  // e: 원본 칸 고친 값 · a: 더한 일정(날짜별) · o: 날짜별 순서 · x: 지운 원본 · p: 고정 켜고 끄기 · v: 고른 코스 · t: 날짜별 마지막으로 고친 시각 · auto: 시간 자동 맞춤
  function load(){ var s; try{ s=JSON.parse(localStorage.getItem(KEY)); }catch(e){ s=null; } return tidy(s); }
  function tidy(s){
    if(!s||typeof s!=='object'||Array.isArray(s)) s={};
    var out={e:{},a:{},o:{},x:{},p:{},v:{},t:{},n:0,auto:s.auto!==false};
    Object.keys(s.e||{}).forEach(function(id){ var v=s.e[id]; if(!BASE[id]||!v||typeof v!=='object') return;
      var o={}; FIELDS.forEach(function(f){ if(typeof v[f]==='string') o[f]=clean(v[f],LIM[f]); }); if(Object.keys(o).length) out.e[id]=o; });
    Object.keys(s.a||{}).forEach(function(k){ var d=+k; if(!(d>=1&&d<=days.length)||!Array.isArray(s.a[k])) return;
      out.a[d]=s.a[k].filter(function(x){ return x&&new RegExp('^ex-'+d+'-\\d+$').test(x.id)&&typeof x.place==='string'&&x.place; }).slice(0,80).map(function(x){
        var o={id:x.id,q:clean(x.q,100)}; FIELDS.forEach(function(f){ o[f]=clean(x[f],LIM[f]); }); if(TYPES.indexOf(o.type)<0) o.type='활동'; if(x.vr) o.vr=1; return o; });
      if(!out.a[d].length) delete out.a[d]; });
    Object.keys(s.o||{}).forEach(function(k){ var d=+k; if(d>=1&&d<=days.length&&Array.isArray(s.o[k])) out.o[d]=s.o[k].filter(function(id){ return typeof id==='string'&&/^(blk|ex)-\d+-\d+$/.test(id); }).slice(0,200); });
    Object.keys(s.x||{}).forEach(function(id){ if(BASE[id]&&s.x[id]) out.x[id]=1; });
    Object.keys(s.p||{}).forEach(function(id){ if(/^(blk|ex)-\d+-\d+$/.test(id)&&typeof s.p[id]==='boolean') out.p[id]=s.p[id]; });
    Object.keys(s.v||{}).forEach(function(k){ var d=+k, n=+s.v[k]; if(d>=1&&d<=days.length&&n>=1&&(days[d-1].variants||[])[n-1]) out.v[d]=n; });
    Object.keys(s.t||{}).forEach(function(k){ var d=+k, t=+s.t[k]; if(d>=1&&d<=days.length&&t>0) out.t[d]=t; });
    out.n=Math.max(+s.n||0,0); Object.keys(out.a).forEach(function(d){ out.a[d].forEach(function(x){ var n=+x.id.split('-')[2]; if(n>out.n) out.n=n; }); });
    return out;
  }
  // 하루치 바꾼 내용만 떼어 낸다. 키 순서를 맞춰 글자로 비교한다.
  function slice(s,d){
    var r={e:{},x:{},p:{},a:s.a[d]||null,o:s.o[d]||null,v:s.v[d]||null};
    ['e','x','p'].forEach(function(f){ Object.keys(s[f]).sort().forEach(function(id){ if(dayOf(id)===d) r[f][id]=s[f][id]; }); });
    return r;
  }
  function flat(v){ return JSON.stringify(v,function(k,x){ if(!x||typeof x!=='object'||Array.isArray(x)) return x; var o={}; Object.keys(x).sort().forEach(function(y){ o[y]=x[y]; }); return o; }); }
  function sliceText(s,d){ return flat(slice(s,d)); }
  function saved(){ return days.map(function(x,i){ return sliceText(S,i+1); }); }
  var S=load(), LAST=saved();
  function save(){ var now=saved(), at=Date.now(); now.forEach(function(x,i){ if(x!==LAST[i]) S.t[i+1]=at; });
    try{ localStorage.setItem(KEY,JSON.stringify(S)); LAST=now; return true; }catch(e){ say('저장 공간이 부족하거나 저장이 막혀서 바꾼 내용을 저장하지 못했어요.'); return false; } }
  function say(m,ms,act){ if(window.TPNotify) window.TPNotify(m,ms,act); }
  function snap(){ return JSON.stringify(S); }
  function restore(raw){ try{ S=JSON.parse(raw); }catch(e){ return; } save(); paint(); }
  function undoable(msg,before){ say(msg,6000,{label:'실행 취소',run:function(){ restore(before); say('되돌렸어요'); }}); }
  function commit(before,msg,focus){ if(!save()){ restore(before); return false; } paint(focus); undoable(msg,before); return true; }

  // ---------------------------------------------------------------- 일정 모델
  function dayOf(id){ var m=/^(?:blk|ex)-(\d+)-/.exec(id); return m?+m[1]:0; }
  function isEx(id){ return /^ex-/.test(id); }
  function exRow(id){ return (S.a[dayOf(id)]||[]).filter(function(x){ return x.id===id; })[0]||null; }
  function value(id){
    if(isEx(id)) return exRow(id);
    var b=BASE[id]; if(!b) return null; var e=S.e[id]||{}, out={};
    FIELDS.forEach(function(f){ out[f]=e[f]!=null?e[f]:b[f]; }); return out;
  }
  function pinned(id){ if(S.p[id]!=null) return S.p[id]; if(isEx(id)) return false; var m=META[id]; return !!(m&&(m.fl.indexOf('rsv')>=0||m.alert))||flightPin(dayOf(id),BASE[id].time); }
  function implied(id){ return IMPL[id]!=null?IMPL[id]:(isEx(id)?60:30); }
  function endOf(id,t){ return t.e!=null?t.e:t.s+implied(id); }
  function insertByTime(list,it){ var st=pt(it.v.time).s, k=list.length;
    if(st!=null){ for(var i=0;i<list.length;i++){ var s2=pt(list[i].v.time).s; if(s2!=null&&s2>st){ k=i; break; } } }
    list.splice(k,0,it); }
  function items(d){
    var map={}, out=[];
    (IDS[d]||[]).forEach(function(id){ if(!S.x[id]) map[id]={id:id,v:value(id)}; });
    (S.a[d]||[]).forEach(function(r){ map[r.id]={id:r.id,v:r}; });
    (S.o[d]||IDS[d]||[]).forEach(function(id){ if(map[id]){ out.push(map[id]); delete map[id]; } });
    (IDS[d]||[]).concat((S.a[d]||[]).map(function(r){ return r.id; })).forEach(function(id){ if(map[id]){ insertByTime(out,map[id]); delete map[id]; } });
    return out;
  }
  function changed(id){ return isEx(id)||!!S.e[id]; }
  function onlyTime(id){ var e=S.e[id]; return !isEx(id)&&!!e&&Object.keys(e).length===1&&e.time!=null; }
  function dayChanged(d){ return !!(S.a[d]||S.o[d]||S.v[d]||(IDS[d]||[]).some(function(id){ return S.e[id]||S.x[id]||S.p[id]!=null; })); }
  function setTime(it,s,e){
    var nt=fmt(s,e);
    if(isEx(it.id)){ it.v.time=nt; return; }
    var rec=S.e[it.id]||{}; var bt=pt(BASE[it.id].time);
    if(bt.s===s&&bt.e===(e==null?null:e)) delete rec.time; else rec.time=nt;
    if(Object.keys(rec).length) S.e[it.id]=rec; else delete S.e[it.id];
    it.v.time=rec.time||BASE[it.id].time;
  }
  function firstStart(list){ for(var i=0;i<list.length;i++){ var t=pt(list[i].v.time); if(t.s!=null) return t.s; } return null; }
  // 옮긴 자리(from)부터 뒤 일정을 앞 일정 끝에 이어 붙인다. 고정된 일정은 그대로 두고 그 끝에서 다시 잇는다.
  function reflow(list,from,anchor){
    var prev=null;
    for(var k=from-1;k>=0;k--){ var tk=pt(list[k].v.time); if(tk.s!=null){ prev=endOf(list[k].id,tk); break; } }
    if(prev==null&&anchor!=null) prev=anchor;
    for(var i=Math.max(from,0);i<list.length;i++){
      var it=list[i], t=pt(it.v.time); if(t.s==null) continue;
      if(prev==null||pinned(it.id)){ prev=endOf(it.id,t); continue; }
      var dur=t.e!=null?t.e-t.s:null, ns=prev;
      if(ns!==t.s) setTime(it,ns,dur!=null?ns+dur:null);
      prev=dur!=null?ns+dur:ns+implied(it.id);
    }
  }
  function analyze(list){ // 앞 일정과의 빈 시간·겹침
    var prev=null, prevS=null, exact=false, r={}, over=0;
    list.forEach(function(it){ var t=pt(it.v.time); if(t.s==null) return;
      if(prev!=null){ var g=t.s-prev; if(g>=10) r[it.id]={gap:g}; else if(g<0&&(exact||t.s<prevS)){ r[it.id]={over:-g}; over++; } }
      var en=endOf(it.id,t); if(prev==null||en>=prev){ prev=en; prevS=t.s; exact=t.e!=null; } });
    return {r:r,over:over};
  }

  // 다른 스크립트(지금 카드·다음 일정·일지)가 읽을 하루 일정: 바꾼 순서·시간, 지운 것 빼고, 더한 것 넣어서
  function blockOut(it){ var v=it.v, m=META[it.id]||{}, ex=isEx(it.id), moved=!ex&&v.place!==BASE[it.id].place;
    return {id:it.id,time:v.time,type:v.type,place:v.place,what:v.what,move:v.move,note:v.note,fl:ex?[]:(m.fl||[]),area:ex?'':(m.area||''),
      map_query:ex?(v.q||''):(moved?'':(m.map_query||'')),travel_mode:m.travel_mode||'',alert:(ex||moved)?null:(m.alert||null)}; }
  var cache=null;
  function planDays(){ if(cache) return cache; cache=days.map(function(d,i){ var o={}; Object.keys(d).forEach(function(k){ o[k]=d[k]; }); o.blocks=items(i+1).map(blockOut); return o; }); return cache; }
  window.TPPlanDays=planDays;

  // ---------------------------------------------------------------- 일행과 주고받기 (app.js의 #sync)
  // 원본 줄 번호(blk-일-번)로 고친 값을 찾으므로, 두 휴대폰의 원본 하루가 다르면(사이트 판이 다르면) 그 날은 합치지 않는다.
  function daySig(d){ var h=5381, t=flat(IDS[d].map(function(id){ return [BASE[id].time,BASE[id].place]; })); for(var i=0;i<t.length;i++) h=((h*33)^t.charCodeAt(i))>>>0; return h.toString(36); }
  function touched(s,d){ var r=slice(s,d); return !!(r.a||r.o||r.v||Object.keys(r.e).length||Object.keys(r.x).length||Object.keys(r.p).length); }
  function using(s,fn){ var keep=S; S=s; try{ return fn(); }finally{ S=keep; } }
  function copyDay(to,from,d){
    ['e','x','p'].forEach(function(f){ Object.keys(to[f]).forEach(function(id){ if(dayOf(id)===d) delete to[f][id]; }); Object.keys(from[f]).forEach(function(id){ if(dayOf(id)===d) to[f][id]=from[f][id]; }); });
    ['a','o','v','t'].forEach(function(f){ if(from[f][d]) to[f][d]=from[f][d]; else delete to[f][d]; });
    to.n=Math.max(to.n,from.n);
  }
  function dayDiff(mine,theirs,d){ // 받는 사람 화면에서 무엇이 달라지는지
    var rows=function(s){ return using(s,function(){ return items(d).map(function(it){ return {id:it.id,v:it.v}; }); }); };
    var a=rows(mine), b=rows(theirs), ida={}, idb={}, out={add:[],gone:[],time:0,edit:0,order:false};
    a.forEach(function(x){ ida[x.id]=x.v; }); b.forEach(function(x){ idb[x.id]=x.v; });
    b.forEach(function(x){ var o=ida[x.id]; if(!o){ out.add.push(x.v.place); return; }
      if(o.time!==x.v.time) out.time++; if(FIELDS.some(function(f){ return f!=='time'&&(o[f]||'')!==(x.v[f]||''); })) out.edit++; });
    a.forEach(function(x){ if(!idb[x.id]) out.gone.push(x.v.place); });
    out.order=a.filter(function(x){ return idb[x.id]; }).map(function(x){ return x.id; }).join()!==b.filter(function(x){ return ida[x.id]; }).map(function(x){ return x.id; }).join();
    return out;
  }
  window.TPPlanShare={
    out:function(){ var s=load(), o=tidy({}), g={}, any=false; delete o.auto;
      days.forEach(function(x,i){ var d=i+1; if(!touched(s,d)&&!s.t[d]) return; copyDay(o,s,d); g[d]=daySig(d); any=true; });
      o.g=g; return any?o:null; },
    diff:function(raw){ if(!raw) return []; var theirs=tidy(raw), mine=load(), g=raw.g||{}, out=[];
      days.forEach(function(x,i){ var d=i+1; if(!Object.hasOwn(g,d)||sliceText(mine,d)===sliceText(theirs,d)) return;
        var a=mine.t[d]||0, b=theirs.t[d]||0, own=touched(mine,d);
        out.push({day:d,ok:g[d]===daySig(d),own:own,take:b>a||(b===a&&!own),what:dayDiff(mine,theirs,d)}); });
      return out; },
    merge:function(raw,pick){ var theirs=tidy(raw), mine=load(), g=raw.g||{};
      pick.forEach(function(d){ if(days[d-1]&&g[d]===daySig(d)) copyDay(mine,theirs,d); }); return mine; }
  };
  (function(){ var any=Object.keys(S.e).length||Object.keys(S.a).length||Object.keys(S.o).length||Object.keys(S.x).length;
    var C2={}; Object.keys(C).forEach(function(k){ C2[k]=C[k]; }); C2.days=planDays();
    if(any){ try{ cfgEl.textContent=JSON.stringify(C2); }catch(e){} } })();

  // ---------------------------------------------------------------- 화면 그리기
  var ready=false, orig={};
  function mapHref(q){ return C.map==='naver'?'https://map.naver.com/p/search/'+encodeURIComponent(q):'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(q); }
  function timeCell(t){ var m=/^\s*(\d{1,2}:\d{2})\s*[–~-]\s*(\d{1,2}:\d{2})/.exec(t||''); return m?m[1]+'<small>~'+m[2]+'</small>':esc(t); }
  function snapshot(){
    document.querySelectorAll('table.simple tr[data-open^="blk-"]').forEach(function(tr){ var o=orig[tr.dataset.open]=orig[tr.dataset.open]||{}; o.row=tr.innerHTML; });
    document.querySelectorAll('dialog[id^="blk-"]').forEach(function(dg){ var o=orig[dg.id]=orig[dg.id]||{}; var t=dg.querySelector('.sheet-h b'), s=dg.querySelector('.sheet-h small'), dl=dg.querySelector('dl.kv');
      o.dlg={title:t?t.innerHTML:'',sub:s?s.innerHTML:'',dl:dl?dl.innerHTML:null}; });
  }
  function rowSimple(id,v){
    return '<td class="t">'+timeCell(v.time)+'</td><td class="place"><span class="tag '+(CLS[v.type]||'act')+'">'+esc(v.type)+'</span><b class="pl">'+esc(v.place)+'</b>'
      +(v.what?'<span class="wh">'+esc(v.what)+'</span>':'')+'<span class="ed-badge">'+(isEx(id)?'추가':onlyTime(id)?'시간 자동':'바꿈')+'</span></td>';
  }
  function dlHtml(v){
    return [['할 일',v.what],['이동·소요',v.move],['메모',v.note]].filter(function(r){ return r[1]&&r[1]!=='-'; })
      .map(function(r){ return '<dt>'+r[0]+'</dt><dd>'+esc(r[1])+'</dd>'; }).join('');
  }
  function paintDialog(id){
    var dg=document.getElementById(id), o=orig[id]; if(!dg||!o||!o.dlg) return; var e=S.e[id], v=value(id);
    var t=dg.querySelector('.sheet-h b'), s=dg.querySelector('.sheet-h small'), dl=dg.querySelector('dl.kv');
    if(e){ if(t) t.textContent=v.place; if(s) s.textContent=dayOf(id)+'일차 · '+v.time+' · '+v.type; if(dl) dl.innerHTML=dlHtml(v); }
    else { if(t) t.innerHTML=o.dlg.title; if(s) s.innerHTML=o.dlg.sub; if(dl&&o.dlg.dl!=null) dl.innerHTML=o.dlg.dl; }
    var ctl=dg.querySelector('.ed-ctl'); if(ctl){ var rs=ctl.querySelector('[data-ed="reset"]'); if(rs) rs.hidden=!e; }
  }
  function paintCtl(){
    document.querySelectorAll('dialog[id^="blk-"]').forEach(function(dg){ if(dg.querySelector('.ed-ctl')) return; var id=dg.id, plan=dg.querySelector('.plan-ctl'), c=document.createElement('div'); c.className='ed-ctl'; c.dataset.id=id;
      c.innerHTML='<button type="button" data-ed="edit" data-id="'+id+'">고치기</button><button type="button" data-ed="time" data-id="'+id+'">시간 바꾸기</button><button type="button" data-ed="reset" data-id="'+id+'" hidden>원래대로</button><button type="button" data-ed="del" data-id="'+id+'">삭제</button>';
      if(plan) plan.insertAdjacentElement('afterend',c); else dg.querySelector('.sheet-b').appendChild(c); });
  }
  function addedDialog(row,d){
    var dg=document.createElement('dialog'); dg.className='sheet'; dg.id=row.id; dg.dataset.edAdded='1'; dg.setAttribute('aria-labelledby',row.id+'-t');
    var day=days[d-1], acc=document.getElementById('day'+d)||document.querySelector('details.day[data-date="'+day.date+'"]'); if(acc) dg.style.setProperty('--accent',getComputedStyle(acc).getPropertyValue('--accent'));
    dg.innerHTML='<div class="sheet-h"><div><b id="'+row.id+'-t">'+esc(row.place)+'</b><small>'+d+'일차 · '+esc(row.time||'시간 미정')+' · '+esc(row.type)+' · 내가 추가</small></div><button class="x" type="button" data-close aria-label="닫기">✕</button></div>'
      +'<div class="sheet-b"><dl class="kv">'+dlHtml(row)+'</dl><div class="row">'+(row.place?'<a class="btn" href="'+mapHref(row.q||row.place)+'" target="_blank" rel="noopener">'+(C.map==='naver'?'네이버 지도':'구글 지도')+'</a>':'')+'</div>'
      +'<div class="ed-ctl" data-id="'+row.id+'"><button type="button" data-ed="edit" data-id="'+row.id+'">고치기</button><button type="button" data-ed="time" data-id="'+row.id+'">시간 바꾸기</button><button type="button" data-ed="del" data-id="'+row.id+'">삭제</button></div></div>';
    return dg;
  }
  // 첫 화면 '시간순 일정' 목록: 보드와 같은 순서·시간으로 다시 놓는다
  function paintSimple(d){
    var date=days[d-1].date, tb=document.querySelector('details.day[data-date="'+date+'"] table.simple.tl tbody'); if(!tb) return;
    var list=items(d), keep={};
    list.forEach(function(it){ keep[it.id]=1; var tr=tb.querySelector('tr[data-open="'+it.id+'"]');
      if(!tr){ tr=document.createElement('tr'); tr.dataset.open=it.id; tr.tabIndex=0; tr.setAttribute('role','button'); tr.dataset.edAdded='1'; }
      tr.className='tap '+(it.v.type==='이동'?'mv':(CLS[it.v.type]==='meal'?'meal':''))+(isEx(it.id)?' ed-added':'')+(changed(it.id)?' ed-done':'');
      if(changed(it.id)) tr.innerHTML=rowSimple(it.id,it.v); else if(orig[it.id]&&orig[it.id].row!=null) tr.innerHTML=orig[it.id].row;
      tr.hidden=false; tb.appendChild(tr); });
    [].slice.call(tb.querySelectorAll('tr[data-open]')).forEach(function(tr){ if(!keep[tr.dataset.open]){ if(tr.dataset.edAdded) tr.remove(); else tr.hidden=true; } });
    var det=tb.closest('details.day'), go=det&&det.querySelector('.ed-goto');
    if(det&&!go){ go=document.createElement('button'); go.type='button'; go.className='day-go ed-goto'; go.dataset.goto='day'+d; go.textContent='✎ 순서·시간 조정하기'; tb.closest('table').insertAdjacentElement('afterend',go); }
  }

  // ---------------------------------------------------------------- 일정 보드 (일정 탭)
  function boardHost(d){ return document.querySelector('.pb-board[data-day="'+d+'"]'); }
  function itemHtml(it,info,idx,n){
    var v=it.v, t=pt(v.time), pin=pinned(it.id), mv=v.type==='이동', dur=t.s!=null&&t.e!=null?t.e-t.s:null, inf=info.r[it.id]||{};
    var meta='<span class="tag '+(CLS[v.type]||'act')+'">'+esc(v.type)+'</span>'+(dur!=null?'<span class="pbd-dur">'+durTxt(dur)+'</span>':'')
      +(pin?'<span class="pbd-pin" title="시간 고정">고정</span>':'')+(changed(it.id)&&!onlyTime(it.id)?'<span class="ed-badge">'+(isEx(it.id)?'추가':'바꿈')+'</span>':'');
    var time=t.s!=null?'<b>'+hhmm(t.s)+'</b>'+(t.e!=null?'<small>'+hhmm(t.e)+'</small>':''):'<b class="pbd-free">'+esc(v.time||'시간')+'</b>';
    return (inf.gap?'<li class="pbd-gap" aria-hidden="true"><span>여유 '+durTxt(inf.gap)+'</span></li>':'')
      +'<li class="pbd-item'+(mv?' mv':'')+(pin?' pinned':'')+(inf.over?' is-over':'')+'" data-id="'+it.id+'">'
      +'<button type="button" class="pbd-grip" data-bd="grip" aria-label="'+esc(v.place)+' 순서 옮기기, '+(idx+1)+'/'+n+'. 끌거나 위아래 화살표 키" aria-roledescription="옮길 수 있는 일정"><svg viewBox="0 0 10 16" aria-hidden="true"><circle cx="2.5" cy="3" r="1.4"/><circle cx="7.5" cy="3" r="1.4"/><circle cx="2.5" cy="8" r="1.4"/><circle cx="7.5" cy="8" r="1.4"/><circle cx="2.5" cy="13" r="1.4"/><circle cx="7.5" cy="13" r="1.4"/></svg></button>'
      +'<button type="button" class="pbd-time'+(onlyTime(it.id)?' shifted':'')+'" data-bd="time" aria-label="'+esc(v.place)+' 시간 바꾸기: '+esc(v.time||'시간 미정')+'">'+time+'</button>'
      +'<button type="button" class="pbd-body" data-open="'+it.id+'"><b>'+esc(v.place)+'</b>'+(v.what&&!mv?'<span class="wh">'+esc(v.what)+'</span>':'')+'<span class="pbd-meta">'+meta+'</span>'
      +(inf.over?'<em class="pbd-warn">앞 일정과 '+durTxt(inf.over)+' 겹쳐요</em>':'')+'</button>'
      +'<button type="button" class="pbd-more" data-bd="menu" aria-label="'+esc(v.place)+' 더 보기" aria-haspopup="dialog">⋯</button></li>';
  }
  function paintBoard(d,focus){
    var host=boardHost(d); if(!host) return;
    var list=items(d), info=analyze(list), first=null, last=null;
    list.forEach(function(it){ var t=pt(it.v.time); if(t.s==null) return; if(first==null) first=t.s; last=Math.max(last||0,endOf(it.id,t)); });
    var vs=days[d-1].variants||[], cur=S.v[d]||0, ch=dayChanged(d);
    var head='<div class="pbd-head"><div class="pbd-sum"><b>'+(first!=null?hhmm(first)+' → '+hhmm(last):'시간 미정')+'</b><span>일정 '+list.filter(function(x){return x.v.type!=='이동';}).length+'개'
      +(info.over?' · <em class="pbd-over">겹침 '+info.over+'곳</em>':' · 겹침 없음')+'</span></div>'
      +'<div class="pbd-tools">'+(vs.length?'<label class="pbd-course">코스<select data-bd="course"><option value="0">기본 코스</option>'+vs.map(function(v,k){ return '<option value="'+(k+1)+'"'+(cur===k+1?' selected':'')+'>'+esc(v.name)+'</option>'; }).join('')+'</select></label>':'')
      +'<button type="button" class="pbd-auto" data-bd="auto" aria-pressed="'+S.auto+'">시간 자동 맞춤</button>'
      +'<button type="button" class="pbd-add" data-ed="add" data-day="'+d+'">＋ 일정</button>'
      +'<button type="button" class="pbd-pick" data-bd="pick">＋ 대안·근처에서</button>'
      +(ch?'<button type="button" class="pbd-reset" data-bd="reset-day">원래대로</button>':'')+'</div></div>';
    var hint='<p class="pbd-hint">⋮⋮를 끌어 순서를 바꾸면 '+(S.auto?'뒤 일정 시간이 자동으로 이어져요':'순서만 바뀌어요')+'. 시간을 누르면 길이를 바꾸거나 늦어진 만큼 밀 수 있어요. 예약·항공처럼 <span class="pbd-pin">고정</span>된 일정은 그대로예요.</p>';
    host.innerHTML=head+hint+'<ol class="pbd-list" aria-label="'+d+'일차 일정, 순서를 바꿀 수 있어요">'+list.map(function(it,k){ return itemHtml(it,info,k,list.length); }).join('')+'</ol>'
      +'<p class="pbd-note">바꾼 일정은 이 휴대폰에 저장돼요. '+((C.travelers||[]).length>1?'<button type="button" class="pbd-send" data-open="tool-sync">일행과 공유</button>로 보내면 일행 휴대폰에도 반영할 수 있어요. ':'')+'캘린더 파일과 실제 예약은 바뀌지 않아요.</p><p class="pbd-sr" role="status" aria-live="polite"></p>';
    host.hidden=false;
    var old=host.parentNode&&host.parentNode.querySelector('table.blocks'), card=old&&old.closest('.card'); if(card) card.hidden=true;
    var add=card&&card.nextElementSibling; if(add&&add.classList.contains('ed-addrow')) add.remove();
    if(focus&&focus.day===d){ var li=host.querySelector('.pbd-item[data-id="'+focus.id+'"]'); if(li){ li.classList.add('flash'); var f=li.querySelector(focus.sel||'.pbd-grip'); if(f&&focus.keep) f.focus({preventScroll:false}); if(focus.msg){ host.querySelector('.pbd-sr').textContent=focus.msg; } } }
  }
  function paint(focus){
    if(!ready) return; cache=null;
    Object.keys(orig).forEach(paintDialog);
    document.querySelectorAll('dialog[data-ed-added]').forEach(function(x){ if(!x.open) x.remove(); });
    Object.keys(S.a).forEach(function(k){ S.a[k].forEach(function(row){ var old=document.getElementById(row.id); if(old&&old.open) return; if(old) old.remove(); document.body.appendChild(addedDialog(row,+k)); }); });
    paintCtl();
    days.forEach(function(_,i){ paintSimple(i+1); paintBoard(i+1,focus); });
    document.dispatchEvent(new Event('tp-plan'));
  }

  // ---------------------------------------------------------------- 보드 동작
  function moveItem(d,from,to,keep){
    var list=items(d); if(to<0||to>=list.length||from===to) return;
    var before=snap(), anchor=firstStart(list), it=list.splice(from,1)[0]; list.splice(to,0,it);
    S.o[d]=list.map(function(x){ return x.id; });
    if(S.auto) reflow(list,Math.min(from,to),anchor);
    var msg=pinned(it.id)?'순서를 바꿨어요. 고정된 일정이라 시간은 그대로예요':(S.auto?'순서를 바꾸고 뒤 일정 시간을 이어서 맞췄어요':'순서를 바꿨어요');
    commit(before,msg,{day:d,id:it.id,keep:keep,msg:it.v.place+', '+(to+1)+'번째로 옮겼어요'});
  }
  function removeItem(id){
    var d=dayOf(id), list=items(d), idx=list.map(function(x){return x.id;}).indexOf(id), it=list[idx]; if(!it) return;
    var before=snap(), anchor=firstStart(list);
    if(isEx(id)){ S.a[d]=S.a[d].filter(function(x){ return x.id!==id; }); if(!S.a[d].length) delete S.a[d]; } else S.x[id]=1;
    delete S.p[id]; list.splice(idx,1); if(S.o[d]) S.o[d]=list.map(function(x){ return x.id; });
    if(S.auto&&idx<list.length) reflow(list,idx,anchor);
    var dg=document.getElementById(id); if(dg&&dg.open) dg.close();
    commit(before,'‘'+it.v.place+'’을(를) 지웠어요'+(S.auto&&idx<list.length?'. 뒤 일정을 당겼어요':''));
  }
  function toDay(id,t){
    var d=dayOf(id); if(t===d||!days[t-1]) return; var v=value(id), before=snap();
    if(isEx(id)){ S.a[d]=S.a[d].filter(function(x){ return x.id!==id; }); if(!S.a[d].length) delete S.a[d]; } else S.x[id]=1;
    if(S.o[d]) S.o[d]=S.o[d].filter(function(x){ return x!==id; });
    S.n+=1; var nid='ex-'+t+'-'+S.n, row={id:nid,q:(isEx(id)?v.q:(META[id]&&META[id].map_query))||'',time:v.time,type:v.type,place:v.place,what:v.what,move:v.move,note:v.note};
    (S.a[t]=S.a[t]||[]).push(row); if(S.o[t]){ var tl=items(t); S.o[t]=tl.map(function(x){ return x.id; }); }
    commit(before,'‘'+v.place+'’을(를) '+t+'일차로 옮겼어요');
  }
  function togglePin(id){ var before=snap(), now=pinned(id); S.p[id]=!now; if(!isEx(id)&&S.p[id]===(!!(META[id]&&(META[id].fl.indexOf('rsv')>=0||META[id].alert))||flightPin(dayOf(id),BASE[id].time))) delete S.p[id];
    commit(before,now?'고정을 풀었어요. 이제 순서를 바꾸면 시간이 같이 움직여요':'시간을 고정했어요. 순서를 바꿔도 이 시간은 그대로예요'); }
  function resetDay(d){
    var before=snap(); (IDS[d]||[]).forEach(function(id){ delete S.e[id]; delete S.x[id]; delete S.p[id]; });
    delete S.a[d]; delete S.o[d]; delete S.v[d]; commit(before,d+'일차를 원래 일정으로 돌렸어요');
  }
  // ---------------------------------------------------------------- AI 답 반영 (ask.js): [{do:add|edit|del, id, was, day, time, …}]
  // read는 고칠 수 있는지와 사람이 읽을 말을 돌려주고, apply는 고른 것만 한 번에 넣는다(실행 취소도 한 번).
  function sortDay(d){ // 시각 순으로 다시 놓는다. 시각 없는 줄은 앞 줄을 따라가고, 새벽 4시 전은 그날 밤으로 본다
    var key=-1, list=items(d).map(function(it,i){ var s=pt(it.v.time).s; if(s!=null) key=s<240?s+1440:s; return {id:it.id,k:key,i:i}; });
    S.o[d]=list.sort(function(a,b){ return a.k-b.k||a.i-b.i; }).map(function(x){ return x.id; }); }
  function sameName(a,b){ var n=function(x){ return String(x||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,''); }; a=n(a); b=n(b); return !!a&&!!b&&(a.indexOf(b)>=0||b.indexOf(a)>=0); }
  window.TPPlanAI={
    read:function(changes){ return changes.slice(0,60).map(function(c){
      c=c&&typeof c==='object'?c:{}; var out={ok:false,on:false,kind:c['do'],v:{}}, v=out.v;
      FIELDS.forEach(function(f){ if(typeof c[f]==='string') v[f]=clean(c[f],LIM[f]); }); if(v.type&&TYPES.indexOf(v.type)<0) delete v.type;
      if(v.time){ var r=tpAiRange(v.time); if(r.none||r.bad){ out.title=v.place||'일정'; out.why='시간을 읽지 못했어요: '+v.time; return out; } v.time=fmt(r.s,r.e); }
      if(c['do']==='add'){ out.day=+c.day; out.title=v.place||'이름 없는 일정';
        if(!days[out.day-1]) out.why='며칠차인지 없어요'; else if(!v.place) out.why='장소 이름이 없어요'; else { out.ok=out.on=true; out.what=(v.time||'시간 미정')+(v.what?' · '+v.what:''); }
        return out; }
      var id=String(c.id||''); if(/^\d+-\d+$/.test(id)) id='blk-'+id; out.id=id; out.day=dayOf(id);
      var cur=(BASE[id]&&!S.x[id])||(isEx(id)&&exRow(id))?value(id):null; out.title=(cur&&cur.place)||String(c.was||'일정');
      if(c['do']!=='edit'&&c['do']!=='del'){ out.why='무엇을 할지 알 수 없어요'; return out; }
      if(!cur){ out.why='지금 일정에 없어요'; return out; }
      if(c.was!=null&&!sameName(c.was,cur.place)){ out.why='그 사이 일정이 바뀌어 맞지 않아요 (답에는 ‘'+clean(c.was,40)+'’)'; return out; }
      if(c['do']==='edit'){ FIELDS.forEach(function(f){ if(v[f]===cur[f]||(f==='place'&&!v[f])) delete v[f]; });
        if(!Object.keys(v).length){ out.why='이미 그렇게 되어 있어요'; return out; }
        out.what=[v.time!=null?(cur.time||'시간 미정')+' → '+(v.time||'시간 미정'):'',v.place?'→ '+v.place:'',v.what,v.move,v.note,v.type].filter(Boolean).join(' · '); }
      else out.what=cur.time||'시간 미정';
      out.ok=true; out.on=!pinned(id); if(!out.on) out.note='예약·고정된 일정이라 꺼 두었어요. 실제 예약은 바뀌지 않아요'; return out; }); },
    apply:function(list){ var before=snap(), hit={}, first=null;
      list.forEach(function(x){ var d=x.day, id=x.id; if(!x.ok) return; hit[d]=hit[d]||x.kind!=='edit'||x.v.time!=null;
        if(x.kind==='add'){ S.n+=1; id='ex-'+d+'-'+S.n; (S.a[d]=S.a[d]||[]).push({id:id,q:x.v.place,time:x.v.time||'',type:x.v.type||'활동',place:x.v.place,what:x.v.what||'',move:x.v.move||'',note:x.v.note||''}); }
        else if(x.kind==='del'){ if(isEx(id)){ S.a[d]=S.a[d].filter(function(r){ return r.id!==id; }); if(!S.a[d].length) delete S.a[d]; } else { S.x[id]=1; delete S.e[id]; } delete S.p[id]; if(S.o[d]) S.o[d]=S.o[d].filter(function(o){ return o!==id; }); return; }
        else if(isEx(id)){ var r=exRow(id); Object.keys(x.v).forEach(function(f){ r[f]=x.v[f]; }); if(x.v.place) r.q=x.v.place; }
        else { var rec=S.e[id]||{}; Object.keys(x.v).forEach(function(f){ if(x.v[f]===BASE[id][f]) delete rec[f]; else rec[f]=x.v[f]; }); if(Object.keys(rec).length) S.e[id]=rec; else delete S.e[id]; }
        first=first||{day:d,id:id}; });
      Object.keys(hit).forEach(function(d){ if(hit[d]) sortDay(+d); });
      return commit(before,'일정 '+list.length+'건을 반영했어요',first); }
  };
  function slotType(slot,text){ var m={'아침':'아침','점심':'점심','저녁':'저녁','밤':'밤'}; if(/→|이동|출발|도착/.test(text)&&!m[slot]) return '이동'; return m[slot]||'활동'; }
  function setCourse(d,k){
    var before=snap(), vs=days[d-1].variants||[];
    if(S.a[d]) S.a[d]=S.a[d].filter(function(x){ return !x.vr; }); if(S.a[d]&&!S.a[d].length) delete S.a[d];
    delete S.o[d];
    if(!k){ (IDS[d]||[]).forEach(function(id){ delete S.x[id]; }); delete S.v[d]; commit(before,'기본 코스로 돌렸어요'); return; }
    var v=vs[k-1]; if(!v) return; (IDS[d]||[]).forEach(function(id){ S.x[id]=1; });
    v.rows.forEach(function(r){ var txt=clean(r.text,600), parts=txt.split(/\s+·\s+/), place=clean(parts[0],LIM.place), what=clean(parts.slice(1).join(' · '),LIM.what);
      S.n+=1; (S.a[d]=S.a[d]||[]).push({id:'ex-'+d+'-'+S.n,q:'',time:clean(r.time,40).replace(/\s*~\s*/,'–'),type:slotType(r.slot,txt),place:place||'일정',what:what,move:'',note:'',vr:1}); });
    S.v[d]=k; commit(before,'‘'+v.name+'’ 코스로 바꿨어요. 원래대로 하려면 기본 코스를 고르세요');
  }
  function locate(el){ var li=el.closest('.pbd-item'), host=el.closest('.pb-board'); if(!li||!host) return null; var d=+host.dataset.day, list=items(d), ids=list.map(function(x){ return x.id; }); return {d:d,id:li.dataset.id,idx:ids.indexOf(li.dataset.id),list:list,li:li}; }

  // 끌어서 옮기기 (마우스·손가락 모두 Pointer Events)
  var drag=null;
  function dragStart(grip,ev){
    var li=grip.closest('.pbd-item'), ol=li.parentNode; ol.classList.add('is-dragging');
    var els=[].slice.call(ol.querySelectorAll('.pbd-item')), sy=window.scrollY;
    var rects=els.map(function(x){ var r=x.getBoundingClientRect(); return {top:r.top+sy,h:r.height}; });
    var from=els.indexOf(li), step=els.length>1?(rects[Math.min(1,els.length-1)].top-rects[0].top-rects[0].h):6;
    drag={li:li,ol:ol,els:els,rects:rects,from:from,to:from,y0:ev.clientY+sy,h:rects[from].h+Math.max(step,4),pid:ev.pointerId,grip:grip,auto:0,lastY:ev.clientY};
    li.classList.add('dragging'); try{ grip.setPointerCapture(ev.pointerId); }catch(e){}
    if(navigator.vibrate) try{ navigator.vibrate(8); }catch(e){}
    tick();
  }
  function dragMove(y){
    if(!drag) return; drag.lastY=y; var sy=window.scrollY, dy=y+sy-drag.y0, r0=drag.rects[drag.from], c=r0.top+r0.h/2+dy, to=drag.from;
    drag.li.style.transform='translateY('+dy+'px)';
    drag.els.forEach(function(el,k){ if(k===drag.from) return; var m=drag.rects[k].top+drag.rects[k].h/2, sh=0;
      if(k<drag.from&&c<m){ sh=drag.h; to--; } else if(k>drag.from&&c>m){ sh=-drag.h; to++; }
      el.style.transform=sh?'translateY('+sh+'px)':''; });
    drag.to=to;
  }
  function tick(){ if(!drag) return; var y=drag.lastY, H=window.innerHeight, v=y<90?-Math.ceil((90-y)/6):(y>H-110?Math.ceil((y-(H-110))/6):0);
    if(v){ window.scrollBy(0,v); dragMove(y); } drag.auto=requestAnimationFrame(tick); }
  function dragEnd(cancel){
    if(!drag) return; var g=drag; drag=null; cancelAnimationFrame(g.auto);
    g.els.forEach(function(el){ el.style.transform=''; }); g.li.classList.remove('dragging'); g.ol.classList.remove('is-dragging');
    if(!cancel&&g.to!==g.from){ var d=+g.ol.closest('.pb-board').dataset.day; moveItem(d,g.from,g.to,false); }
  }
  document.addEventListener('pointerdown',function(ev){ var g=ev.target.closest&&ev.target.closest('.pbd-grip'); if(!g||ev.button>0) return; ev.preventDefault(); dragStart(g,ev); });
  document.addEventListener('pointermove',function(ev){ if(drag&&ev.pointerId===drag.pid){ ev.preventDefault(); dragMove(ev.clientY); } },{passive:false});
  document.addEventListener('pointerup',function(ev){ if(drag&&ev.pointerId===drag.pid) dragEnd(false); });
  document.addEventListener('pointercancel',function(ev){ if(drag&&ev.pointerId===drag.pid) dragEnd(true); });
  document.addEventListener('keydown',function(ev){
    if(drag&&ev.key==='Escape'){ dragEnd(true); return; }
    var g=ev.target.closest&&ev.target.closest('.pbd-grip'); if(!g) return; var L=locate(g); if(!L) return;
    if(ev.key==='ArrowUp'||ev.key==='ArrowDown'){ ev.preventDefault(); moveItem(L.d,L.idx,L.idx+(ev.key==='ArrowUp'?-1:1),true); }
  });

  // ---------------------------------------------------------------- 고치기·추가 시트
  var dlg=null, form=null, mode=null;
  function typeOptions(sel){ return TYPES.map(function(t){ return '<option'+(t===sel?' selected':'')+'>'+t+'</option>'; }).join(''); }
  function dayOptions(val){ return days.map(function(d,i){ var p=d.date.split('-'); return '<option value="'+(i+1)+'"'+((i+1)===val?' selected':'')+'>'+(i+1)+'일차 · '+(+p[1])+'/'+(+p[2])+'</option>'; }).join(''); }
  function closeOthers(keep){ document.querySelectorAll('dialog[open]').forEach(function(d){ if(d!==keep&&d.close) d.close(); }); }
  function show(d){ closeOthers(d); if(!d.open) d.showModal(); document.body.classList.add('sheet-open'); }
  function build(){
    if(dlg) return; dlg=document.createElement('dialog'); dlg.className='sheet ed-sheet'; dlg.id='ed-sheet'; dlg.setAttribute('aria-labelledby','ed-sheet-t');
    dlg.innerHTML='<div class="sheet-h"><div><b id="ed-sheet-t">일정 고치기</b><small class="ed-sub"></small></div><button class="x" type="button" data-close aria-label="닫기">✕</button></div>'
      +'<div class="sheet-b"><form class="ed-f" novalidate>'
      +'<label>장소·할 일 이름<input name="place" placeholder="예: 이치란 본사 총본점" maxlength="80" required autocomplete="off"></label>'
      +'<div class="ed-two"><label class="ed-day-l" hidden>일차<select name="day"></select></label><label>시작<input name="start" type="time"></label><label>끝<input name="end" type="time"></label></div>'
      +'<fieldset class="ed-types"><legend>구분</legend><div class="ed-chips" role="radiogroup"></div></fieldset>'
      +'<label>할 일<input name="what" maxlength="200" autocomplete="off" placeholder="무엇을 하나요 (비워 둬도 돼요)"></label>'
      +'<details class="ed-more"><summary>이동·메모 더 쓰기</summary><label>이동·소요<input name="move" maxlength="120" autocomplete="off"></label><label>메모<textarea name="note" rows="3" maxlength="400"></textarea></label></details>'
      +'<p class="ed-err" role="alert" hidden></p>'
      +'<div class="ed-btns"><button type="submit" class="btn primary">저장</button><button type="button" class="btn" data-ed="cancel">취소</button></div></form></div>';
    document.body.appendChild(dlg); form=dlg.querySelector('form');
    form.addEventListener('submit',function(ev){ ev.preventDefault(); submitForm(); });
    dlg.addEventListener('close',function(){ mode=null; });
  }
  function chips(sel){ return TYPES.map(function(t){ return '<label class="ed-chip"><input type="radio" name="type" value="'+t+'"'+(t===sel?' checked':'')+'><span>'+t+'</span></label>'; }).join(''); }
  function openForm(m,v){
    build(); mode=m; var edit=m.kind==='edit', dayL=dlg.querySelector('.ed-day-l'), t=pt(v.time);
    dlg.querySelector('#ed-sheet-t').textContent=edit?'일정 고치기':'일정 추가';
    dlg.querySelector('.ed-sub').textContent=edit?(dayOf(m.id)+'일차 · '+(v.place||'')):(m.after?'고른 일정 바로 다음에':m.day+'일차에 새 일정');
    dayL.hidden=edit||!!m.after; if(!edit) form.elements.day.innerHTML=dayOptions(m.day);
    form.elements.start.value=t.s!=null?hhmm(t.s):''; form.elements.end.value=t.e!=null?hhmm(t.e):'';
    dlg.querySelector('.ed-chips').innerHTML=chips(v.type||'활동'); form.elements.place.value=v.place||'';
    form.elements.what.value=v.what||''; form.elements.move.value=v.move||''; form.elements.note.value=v.note||'';
    dlg.querySelector('.ed-more').open=!!(v.move||v.note);
    var er=form.querySelector('.ed-err'); er.hidden=true; er.textContent='';
    show(dlg); setTimeout(function(){ form.elements.place.focus(); },60);
  }
  function timeFrom(sv,ev,keep){ // time 입력 두 칸 → 'HH:MM–HH:MM'. 시간 없는 원래 글('점심')은 비워 두면 그대로
    if(!sv) return ev?null:(keep&&pt(keep).s==null?keep:'');
    var s=pt(sv).s, e=ev?pt(ev).s:null; if(e!=null&&e<=s) e+=1440; return fmt(s,e);
  }
  function submitForm(){
    var f=form.elements, v={}, er=form.querySelector('.ed-err');
    ['place','what','move','note'].forEach(function(k){ v[k]=clean(f[k].value,LIM[k]); });
    var ty=form.querySelector('input[name=type]:checked'); v.type=ty?ty.value:'활동';
    var cur=mode.kind==='edit'?value(mode.id):null, tm=timeFrom(f.start.value,f.end.value,cur&&cur.time);
    var msg=!v.place?'장소나 할 일 이름을 적어 주세요.':tm===null?'끝 시각만 있으면 안 돼요. 시작 시각도 적어 주세요.':'';
    if(msg){ er.textContent=msg; er.hidden=false; (!v.place?f.place:f.start).focus(); return; }
    v.time=tm; var before=snap(), id2;
    if(mode.kind==='edit'){
      var id=mode.id, d=dayOf(id), list=items(d), idx=list.map(function(x){ return x.id; }).indexOf(id), oldT=pt(cur.time);
      if(isEx(id)){ var r=exRow(id); FIELDS.forEach(function(k){ r[k]=v[k]; }); }
      else { var rec={}; FIELDS.forEach(function(k){ if(v[k]!==BASE[id][k]) rec[k]=v[k]; }); if(Object.keys(rec).length) S.e[id]=rec; else delete S.e[id]; }
      var nt=pt(v.time); if(S.auto&&idx>=0&&nt.s!=null&&(nt.s!==oldT.s||nt.e!==oldT.e)){ list=items(d); reflow(list,idx+1,null); }
      id2=id;
    } else {
      var day=mode.after?dayOf(mode.after):(+f.day.value||mode.day); S.n+=1; id2='ex-'+day+'-'+S.n;
      (S.a[day]=S.a[day]||[]).push({id:id2,q:mode.q||'',time:v.time,type:v.type,place:v.place,what:v.what,move:v.move,note:v.note});
      if(mode.after){ var L=items(day).filter(function(x){ return x.id!==id2; }), at=L.map(function(x){ return x.id; }).indexOf(mode.after)+1, me=items(day).filter(function(x){ return x.id===id2; })[0];
        L.splice(at,0,me); S.o[day]=L.map(function(x){ return x.id; }); if(S.auto) reflow(L,at+1,null); }
    }
    if(!save()){ restore(before); return; }
    dlg.close(); paint({day:dayOf(id2),id:id2}); undoable(mode&&mode.kind==='edit'?'고쳤어요':'일정에 추가했어요',before);
  }

  // ---------------------------------------------------------------- 시간 시트: 시작·길이·늦어졌어요
  var tdlg=null, tcur=null;
  function buildTime(){
    if(tdlg) return; tdlg=document.createElement('dialog'); tdlg.className='sheet ed-sheet'; tdlg.id='ed-time'; tdlg.setAttribute('aria-labelledby','ed-time-t');
    tdlg.innerHTML='<div class="sheet-h"><div><b id="ed-time-t">시간 바꾸기</b><small class="ed-tsub"></small></div><button class="x" type="button" data-close aria-label="닫기">✕</button></div>'
      +'<div class="sheet-b"><form class="ed-f ed-tf" novalidate>'
      +'<div class="ed-two"><label>시작<input name="start" type="time" required></label><label>끝<input name="end" type="time"></label></div>'
      +'<fieldset class="ed-durs"><legend>머무는 시간 <output name="dur"></output></legend><div class="ed-chips">'
      +'<button type="button" data-step="-15">−15분</button><button type="button" data-step="15">+15분</button>'
      +[30,60,90,120,180].map(function(m){ return '<button type="button" data-len="'+m+'">'+durTxt(m)+'</button>'; }).join('')+'</div></fieldset>'
      +'<label class="ed-r ed-chain"><input type="checkbox" name="chain" checked> 뒤 일정도 이어서 맞추기</label>'
      +'<fieldset class="ed-late"><legend>늦어졌어요 · 이 일정부터 뒤로 밀기</legend><div class="ed-chips"><button type="button" data-late="10">+10분</button><button type="button" data-late="20">+20분</button><button type="button" data-late="30">+30분</button><button type="button" data-late="60">+1시간</button></div><small>고정된 예약·항공 일정은 그대로 두고, 겹치면 알려 드려요.</small></fieldset>'
      +'<p class="ed-err" role="alert" hidden></p>'
      +'<div class="ed-btns"><button type="submit" class="btn primary">저장</button><button type="button" class="btn" data-ed="cancel">취소</button></div></form></div>';
    document.body.appendChild(tdlg); var f=tdlg.querySelector('form');
    function len(){ var s=pt(f.start.value).s, e=pt(f.end.value).s; if(s==null||e==null) return null; if(e<=s) e+=1440; return e-s; }
    function out(){ var l=len(); f.dur.value=l!=null?durTxt(l):'끝 시각 없음'; }
    f.addEventListener('input',out);
    f.addEventListener('click',function(ev){ var b=ev.target.closest('button[data-step],button[data-len],button[data-late]'); if(!b) return; ev.preventDefault();
      var s=pt(f.start.value).s; if(s==null){ f.start.focus(); return; }
      if(b.dataset.late){ late(+b.dataset.late); return; }
      var l=b.dataset.len?+b.dataset.len:Math.max(5,(len()||implied(tcur))+(+b.dataset.step)); f.end.value=hhmm(s+l); out(); });
    f.addEventListener('submit',function(ev){ ev.preventDefault(); var s=pt(f.start.value).s, e=f.end.value?pt(f.end.value).s:null, er=f.querySelector('.ed-err');
      if(s==null){ er.textContent='시작 시각을 적어 주세요.'; er.hidden=false; f.start.focus(); return; } if(e!=null&&e<=s) e+=1440;
      var d=dayOf(tcur), list=items(d), idx=list.map(function(x){ return x.id; }).indexOf(tcur), before=snap(); if(idx<0) return;
      setTime(list[idx],s,e); if(f.chain.checked) reflow(list,idx+1,null);
      if(!save()){ restore(before); return; } tdlg.close(); paint({day:d,id:tcur}); undoable(f.chain.checked?'시간을 바꾸고 뒤 일정을 이어서 맞췄어요':'시간을 바꿨어요',before); });
    tdlg._out=out;
  }
  function late(m){
    var d=dayOf(tcur), list=items(d), idx=list.map(function(x){ return x.id; }).indexOf(tcur), before=snap(), moved=0, it=list[idx]; if(idx<0) return;
    var t=pt(it.v.time); if(t.s!=null){ setTime(it,t.s+m,t.e!=null?t.e+m:null); moved++; }
    reflow(list,idx+1,null); // 뒤 일정은 앞 일정 끝에 이어 붙이고, 고정 일정은 그대로
    if(!save()){ restore(before); return; } tdlg.close(); paint({day:d,id:tcur}); undoable('‘'+it.v.place+'’부터 '+durTxt(m)+' 밀었어요',before);
  }
  function openTime(id){
    buildTime(); tcur=id; var v=value(id); if(!v) return; var t=pt(v.time), f=tdlg.querySelector('form');
    tdlg.querySelector('.ed-tsub').textContent=dayOf(id)+'일차 · '+v.place+(pinned(id)?' · 고정된 일정':'');
    f.start.value=t.s!=null?hhmm(t.s):''; f.end.value=t.e!=null?hhmm(t.e):''; f.chain.checked=S.auto; f.querySelector('.ed-err').hidden=true; tdlg._out();
    show(tdlg); setTimeout(function(){ f.start.focus(); },60);
  }

  // ---------------------------------------------------------------- 더 보기 메뉴
  var mdlg=null, mcur=null;
  function openMenu(id){
    if(!mdlg){ mdlg=document.createElement('dialog'); mdlg.className='sheet ed-sheet ed-menu'; mdlg.id='ed-menu'; mdlg.setAttribute('aria-labelledby','ed-menu-t'); document.body.appendChild(mdlg);
      mdlg.addEventListener('click',function(ev){ var b=ev.target.closest('[data-mn]'); if(!b) return; var a=b.dataset.mn, id=mcur, L=items(dayOf(id)), idx=L.map(function(x){ return x.id; }).indexOf(id);
        if(a==='today'){ return; }
        mdlg.close();
        if(a==='open') setTimeout(function(){ var d=document.getElementById(id); if(d) show(d); },30);
        else if(a==='edit') openForm({kind:'edit',id:id},value(id));
        else if(a==='time') openTime(id);
        else if(a==='after'){ var t=pt(value(id).time), s=t.s!=null?endOf(id,t):null; openForm({kind:'add',day:dayOf(id),after:id},{type:'활동',time:s!=null?fmt(s,s+60):''}); }
        else if(a==='pick-after') setTimeout(function(){ openPick({day:dayOf(id),after:id,swap:''}); },30);
        else if(a==='pick-swap') setTimeout(function(){ openPick({day:dayOf(id),after:id,swap:id}); },30);
        else if(a==='up') moveItem(dayOf(id),idx,idx-1,false);
        else if(a==='down') moveItem(dayOf(id),idx,idx+1,false);
        else if(a==='pin') togglePin(id);
        else if(a==='reset'){ var before=snap(); delete S.e[id]; commit(before,'원래대로 돌렸어요',{day:dayOf(id),id:id}); }
        else if(a==='del') removeItem(id);
        else if(a==='move'){ var t2=+mdlg.querySelector('select[name=to]').value; toDay(id,t2); }
      }); }
    mcur=id; var v=value(id), d=dayOf(id), L=items(d), idx=L.map(function(x){ return x.id; }).indexOf(id), pin=pinned(id);
    mdlg.innerHTML='<div class="sheet-h"><div><b id="ed-menu-t">'+esc(v.place)+'</b><small>'+d+'일차 · '+esc(v.time||'시간 미정')+'</small></div><button class="x" type="button" data-close aria-label="닫기">✕</button></div>'
      +'<div class="sheet-b"><div class="ed-mlist">'
      +'<button type="button" data-mn="open">자세히 보기</button><button type="button" data-mn="edit">고치기</button><button type="button" data-mn="time">시간·길이 바꾸기</button>'
      +'<button type="button" data-mn="after">바로 아래에 새 일정</button>'
      +'<button type="button" data-mn="pick-after">아래에 대안·근처 장소 넣기<small>플랜 B·근처 후보에서 골라 바로 넣어요</small></button>'
      +(v.type!=='이동'?'<button type="button" data-mn="pick-swap">다른 곳으로 바꾸기<small>시간은 그대로, 장소만 대안으로</small></button>':'')
      +'<div class="ed-mrow"><button type="button" data-mn="up"'+(idx<=0?' disabled':'')+'>위로</button><button type="button" data-mn="down"'+(idx>=L.length-1?' disabled':'')+'>아래로</button></div>'
      +'<button type="button" data-mn="pin" aria-pressed="'+pin+'">'+(pin?'시간 고정 풀기':'시간 고정하기')+'<small>'+(pin?'순서를 바꾸면 이 일정도 같이 움직여요':'예약처럼 시간이 정해진 일정이면 고정해 두세요')+'</small></button>'
      +(days.length>1?'<div class="ed-mrow ed-mmove"><label>다른 날로<select name="to">'+dayOptions(d===1?2:1).replace('<option value="'+d+'"','<option disabled value="'+d+'"')+'</select></label><button type="button" data-mn="move">옮기기</button></div>':'')
      +(!isEx(id)&&S.e[id]?'<button type="button" data-mn="reset">원래대로</button>':'')
      +'<button type="button" data-mn="del" class="danger">삭제</button></div></div>';
    show(mdlg);
  }

  // ---------------------------------------------------------------- 대안 장소를 일정에 넣기
  var pdlg=null, pform=null, place=null;
  function guessType(cat){ cat=String(cat||''); if(/카페|커피|디저트|베이커리/.test(cat)) return '카페'; if(/쇼핑|상점|마트|시장|가게|소품|드럭|약국|백화점|편집숍|잡화/.test(cat)) return '쇼핑'; if(/식당|맛집|국밥|면|라멘|우동|고기|식사|음식|밥|야시장|먹거리|요리|스시|초밥|사카바|이자카야|야키|소바|카츠|카레|정식|덮밥|모츠|교자|함바그|버거|피자|야타이/.test(cat)) return '점심'; return '활동'; }
  function buildPlace(){
    if(pdlg) return; pdlg=document.createElement('dialog'); pdlg.className='sheet ed-sheet'; pdlg.id='ed-place'; pdlg.setAttribute('aria-labelledby','ed-place-t');
    pdlg.innerHTML='<div class="sheet-h"><div><b id="ed-place-t">일정에 넣기</b><small class="ed-psub"></small></div><button class="x" type="button" data-close aria-label="닫기">✕</button></div>'
      +'<div class="sheet-b"><form class="ed-f" novalidate>'
      +'<label>일차<select name="day"></select></label>'
      +'<fieldset class="ed-how"><legend>어떻게 넣을까요?</legend><label class="ed-r"><input type="radio" name="how" value="add" checked> 새 일정으로 추가</label><label class="ed-r"><input type="radio" name="how" value="replace"> 기존 일정과 교체</label></fieldset>'
      +'<label class="ed-target-l" hidden>교체할 일정<select name="target"></select></label>'
      +'<label class="ed-after-l">넣을 자리<select name="after"></select></label>'
      +'<label>구분<select name="type"></select></label>'
      +'<label>메모<textarea name="note" rows="2" maxlength="400"></textarea></label>'
      +'<p class="ed-err" role="alert" hidden></p>'
      +'<div class="ed-btns"><button type="submit" class="btn primary">일정에 넣기</button><button type="button" class="btn" data-ed="cancel">취소</button></div>'
      +'<p class="ed-note">추가하면 고른 자리 뒤에 1시간으로 넣고 뒤 일정을 이어서 맞춰요. 교체하면 장소만 바뀌고 시간은 그대로예요.</p></form></div>';
    document.body.appendChild(pdlg); pform=pdlg.querySelector('form');
    pform.addEventListener('submit',function(ev){ ev.preventDefault(); submitPlace(); });
    pform.addEventListener('change',function(ev){ if(ev.target.name==='day') fillTargets(); if(ev.target.name==='how') syncHow(); });
  }
  function fillTargets(){
    var d=+pform.elements.day.value, L=items(d), opts=L.map(function(it){ return '<option value="'+it.id+'">'+esc((it.v.time?pt(it.v.time).s!=null?hhmm(pt(it.v.time).s):it.v.time:'시간 미정')+' · '+it.v.place)+'</option>'; }).join('');
    var stops=L.filter(function(it){ return it.v.type!=='이동'; });
    pform.elements.target.innerHTML=stops.map(function(it){ return '<option value="'+it.id+'">'+esc((it.v.time||'시간 미정')+' · '+it.v.place)+'</option>'; }).join('')||'<option value="">교체할 일정이 없어요</option>';
    pform.elements.after.innerHTML='<option value="">시간 순서대로 (맨 뒤)</option>'+opts.replace(/<option value="([^"]+)">/g,'<option value="$1">이 일정 다음 · ');
    pform.querySelector('input[value=replace]').disabled=!stops.length; if(!stops.length) pform.querySelector('input[value=add]').checked=true; syncHow();
  }
  function syncHow(){ var rep=pform.elements.how.value==='replace'; pform.querySelector('.ed-target-l').hidden=!rep; pform.querySelector('.ed-after-l').hidden=rep; }
  function todayIndex(){ var n=new Date(), ds=n.getFullYear()+'-'+pad(n.getMonth()+1)+'-'+pad(n.getDate()); for(var i=0;i<days.length;i++){ if(days[i].date===ds) return i+1; } return 1; }
  function openPlace(p){
    buildPlace(); place=p; var d=+p.day>=1&&+p.day<=days.length?+p.day:todayIndex();
    pdlg.querySelector('.ed-psub').textContent=p.name; pform.elements.day.innerHTML=dayOptions(d);
    pform.elements.type.innerHTML=typeOptions(guessType(p.cat)); pform.elements.note.value=p.note||'';
    pform.querySelector('input[value=add]').checked=true; fillTargets(); pform.querySelector('.ed-err').hidden=true;
    show(pdlg);
  }
  function submitPlace(){
    var f=pform.elements, how=f.how.value, d=+f.day.value, er=pform.querySelector('.ed-err'), note=clean(f.note.value,400), type=f.type.value;
    if(how==='replace'){ if(!f.target.value){ er.textContent='교체할 일정을 골라 주세요.'; er.hidden=false; return; } pdlg.close(); swapIn(place,f.target.value,type,note); return; }
    pdlg.close(); putIn(place,d,f.after.value,type,note);
  }
  // 장소를 기존 일정 자리에 넣는다 (시간은 그대로, 장소·구분만 바뀜)
  function swapIn(pl,id,type,note){
    var before=snap(), prev=value(id).place;
    if(isEx(id)){ var r=exRow(id); r.place=pl.name; r.q=pl.q||''; if(note) r.note=note; r.what=''; r.type=type; }
    else { var rec=S.e[id]||{}; rec.place=pl.name; rec.what=''; if(note) rec.note=note; else delete rec.note; if(type!==BASE[id].type) rec.type=type; else delete rec.type; S.e[id]=rec; }
    if(!save()){ restore(before); return false; } paint({day:dayOf(id),id:id});
    undoable('‘'+prev+'’을(를) ‘'+pl.name+'’(으)로 바꿨어요',before); return true;
  }
  // 장소를 after 일정 바로 뒤에 1시간으로 넣고, 자동 맞춤이면 뒤 일정을 잇는다
  function putIn(pl,d,after,type,note){
    var before=snap(), L=items(d), at=after?L.map(function(x){ return x.id; }).indexOf(after)+1:L.length, prevIt=L[at-1], s=null, id;
    if(at<=0) at=L.length;
    if(prevIt){ var pt0=pt(prevIt.v.time); if(pt0.s!=null) s=endOf(prevIt.id,pt0); }
    S.n+=1; id='ex-'+d+'-'+S.n; var row={id:id,q:pl.q||'',time:s!=null?fmt(s,s+60):'',type:type,place:pl.name,what:'',move:'',note:note||''};
    (S.a[d]=S.a[d]||[]).push(row); L.splice(at,0,{id:id,v:row}); S.o[d]=L.map(function(x){ return x.id; }); if(S.auto&&s!=null) reflow(L,at+1,null);
    if(!save()){ restore(before); return false; } paint({day:d,id:id});
    undoable('‘'+pl.name+'’을(를) '+d+'일차에 넣었어요'+(S.auto&&s!=null&&at<L.length-1?'. 뒤 일정을 이어서 맞췄어요':''),before); return true;
  }

  // ---------------------------------------------------------------- 대안·근처·후보에서 골라 넣기
  // 페이지에 이미 있는 '일정에 넣기' 단추(플랜 B·그날 장소·후보)와 주변 대안(trip-cfg near)을 한 목록으로 모은다.
  var kdlg=null, kctx=null, kview={tab:'day',kind:'all',q:''};
  var KIND={eat:'먹기',cafe:'카페',shop:'쇼핑',visit:'구경'};
  function kindOf(cat,k,name){ if(KIND[k]&&k!=='visit') return k; var t=guessType(cat||name); return t==='카페'?'cafe':t==='쇼핑'?'shop':t==='점심'?'eat':'visit'; }
  function norm(x){ return String(x||'').replace(/\s+/g,'').toLowerCase(); }
  function areaOf(d,id){ var L=items(d), i=L.map(function(x){ return x.id; }).indexOf(id);
    for(var k=i;k>=0;k--){ var m=META[L[k].id]; if(m&&m.area) return m.area; }
    for(k=i+1;k<L.length;k++){ m=META[L[k].id]; if(m&&m.area) return m.area; } return ''; }
  function pool(d){
    var seen={}, out=[];
    function push(p){ var key=norm(p.name); if(!key) return; if(seen[key]){ var o=seen[key]; ['area','note','cat','group'].forEach(function(f){ if(!o[f]&&p[f]) o[f]=p[f]; }); if(p.src==='day'&&o.src!=='day'){ o.src='day'; o.group=p.group||o.group; } if(p.near) o.near=1; return; } seen[key]=p; out.push(p); }
    document.querySelectorAll('[id="alt-'+d+'"] [data-ed="place"]').forEach(function(b){ push(fromBtn(b,'day','플랜 B')); });
    document.querySelectorAll('[data-ed="place"][data-day="'+d+'"]').forEach(function(b){ if(!b.closest('[id^="alt-"]')) push(fromBtn(b,'day','이날 장소')); });
    (C.near||[]).forEach(function(x){ push({name:x.n,q:x.q||x.n,cat:x.c||'',note:x.h||x.m||'',area:x.a||'',group:x.g||'',st:x.s||'',k:x.k||'',src:'near',near:1}); });
    document.querySelectorAll('.ed-cand [data-ed="place"]').forEach(function(b){ var p=fromBtn(b,'cand',''); if(p.st!=='exc') push(p); });
    out.forEach(function(p){ p.kind=kindOf(p.cat,p.k,p.name); });
    return out;
  }
  function fromBtn(b,src,grp){ var ds=b.dataset; return {name:ds.name||'',q:ds.q||ds.name||'',cat:ds.cat||'',note:ds.note||'',area:ds.area||'',group:ds.group||grp,st:ds.st||'',src:src}; }
  function openPick(ctx){
    // ctx: {day, after(id|''), swap(id|'')}
    kctx=ctx; if(!kdlg){ kdlg=document.createElement('dialog'); kdlg.className='sheet ed-sheet ed-pick'; kdlg.id='ed-pick'; kdlg.setAttribute('aria-labelledby','ed-pick-t'); document.body.appendChild(kdlg);
      kdlg.addEventListener('click',function(ev){ var b=ev.target.closest('button'); if(!b||!kdlg.contains(b)) return;
        if(b.dataset.ktab){ kview.tab=b.dataset.ktab; paintPick(true); return; }
        if(b.dataset.kkind){ kview.kind=b.dataset.kkind; paintPick(true); return; }
        if(b.dataset.kmode){ kctx.mode=b.dataset.kmode; paintPick(false); return; }
        if(b.dataset.kgo!=null){ choose(+b.dataset.kgo); return; }
        if(b.dataset.kmore!=null){ var p=kdlg._list[+b.dataset.kmore]; kdlg.close(); setTimeout(function(){ openPlace({name:p.name,q:p.q,cat:p.cat,note:p.note,day:kctx.day}); },40); return; } });
      kdlg.addEventListener('input',function(ev){ if(ev.target.name==='kq'){ kview.q=ev.target.value; paintPick(true); } });
      kdlg.addEventListener('change',function(ev){ if(ev.target.name==='kafter'){ kctx.after=ev.target.value; kctx.area=areaOf(kctx.day,kctx.after); paintPick(true); } }); }
    kctx.mode=ctx.swap?'swap':'add'; kctx.area=areaOf(ctx.day,ctx.swap||ctx.after||'');
    var all=pool(ctx.day); if(kview.tab==='day'&&!all.some(function(p){ return p.src==='day'; })) kview.tab=all.some(function(p){ return p.near; })?'near':'cand';
    kview.q=''; kdlg._all=all; paintPick(true, true); show(kdlg);
  }
  function paintPick(listOnly, first){
    var d=kctx.day, L=items(d), here={}, swapV=kctx.swap&&value(kctx.swap); L.forEach(function(it){ here[norm(it.v.place)]=1; });
    var all=kdlg._all, q=norm(kview.q), area=kctx.area;
    var cnt={day:0,near:0,cand:0}; all.forEach(function(p){ if(p.src==='day') cnt.day++; if(p.near) cnt.near++; if(p.src==='cand'||p.near) cnt.cand++; });
    var list=all.filter(function(p){ if(kview.tab==='day'&&p.src!=='day') return false; if(kview.tab==='near'&&!p.near) return false;
      if(kview.kind!=='all'&&p.kind!==kview.kind) return false; if(q&&norm(p.name+p.cat+p.area+p.group+p.note).indexOf(q)<0) return false; return true; });
    if(kview.tab!=='day'&&area) list.sort(function(a,b){ return (b.area===area)-(a.area===area); });
    kdlg._list=list;
    var mode=kctx.mode, swap=mode==='swap';
    var rows=list.slice(0,120).map(function(p,i){ var inPlan=here[norm(p.name)], same=area&&p.area===area;
      var meta=[KIND[p.kind],p.cat&&p.cat!==KIND[p.kind]?p.cat:'',p.area,p.src==='day'?p.group:''].filter(Boolean).join(' · ');
      return '<li class="kp-it'+(inPlan?' in':'')+'"><div class="kp-tx"><b>'+esc(p.name)+'</b>'+(same?'<span class="kp-tag near">같은 동네</span>':'')+(inPlan?'<span class="kp-tag">일정에 있음</span>':'')
        +'<small>'+esc(meta)+'</small>'+(p.note?'<small class="kp-note">'+esc(p.note.slice(0,90))+'</small>':'')+'</div>'
        +'<div class="kp-act"><button type="button" class="btn'+(inPlan?'':' primary')+'" data-kgo="'+i+'" aria-label="'+esc(p.name)+' '+(swap?'으로 바꾸기':'넣기')+'">'+(swap?'바꾸기':'넣기')+'</button><button type="button" class="kp-more" data-kmore="'+i+'" aria-label="'+esc(p.name)+' 자세히 넣기">⋯</button></div></li>'; }).join('');
    var empty='<li class="kp-empty">'+(q||kview.kind!=='all'?'조건에 맞는 곳이 없어요. 찾기나 종류를 바꿔 보세요.':kview.tab==='day'?'이 날 대안 장소가 없어요. ‘근처’나 ‘전체 후보’에서 골라 보세요.':'고를 장소가 없어요.')+'</li>';
    var listHtml='<ul class="kp-list" aria-live="polite">'+(rows||empty)+'</ul>'+(list.length>120?'<p class="ed-note">앞의 120곳만 보여요. 찾기로 좁혀 보세요.</p>':'');
    if(listOnly&&!first){ kdlg.querySelector('.kp-body').innerHTML=listHtml; kdlg.querySelectorAll('[data-ktab]').forEach(function(b){ b.setAttribute('aria-pressed',b.dataset.ktab===kview.tab); }); kdlg.querySelectorAll('[data-kkind]').forEach(function(b){ b.setAttribute('aria-pressed',b.dataset.kkind===kview.kind); }); return; }
    var opts=L.map(function(it){ var t=pt(it.v.time); return '<option value="'+it.id+'"'+(it.id===kctx.after?' selected':'')+'>'+esc((t.s!=null?hhmm(t.s):'시간 미정')+' · '+it.v.place)+' 다음</option>'; }).join('');
    var where=swap?'<p class="kp-where">‘'+esc(swapV?swapV.place:'')+'’ 자리를 바꿔요 · 시간은 그대로</p>'
      :'<label class="kp-where">넣을 자리<select name="kafter"><option value="">맨 뒤</option>'+opts+'</select></label>';
    var tab=function(k,t){ return '<button type="button" data-ktab="'+k+'" aria-pressed="'+(kview.tab===k)+'">'+t+' <small>'+cnt[k]+'</small></button>'; };
    kdlg.innerHTML='<div class="sheet-h"><div><b id="ed-pick-t">'+(swap?'다른 곳으로 바꾸기':'대안·근처에서 고르기')+'</b><small>'+d+'일차'+(area?' · '+esc(area)+' 근처 먼저':'')+'</small></div><button class="x" type="button" data-close aria-label="닫기">✕</button></div>'
      +'<div class="sheet-b"><div class="kp-top">'
      +(kctx.swap?'<div class="seg kp-mode" role="group" aria-label="넣는 방법"><button type="button" data-kmode="swap" aria-pressed="'+swap+'">이 일정과 바꾸기</button><button type="button" data-kmode="add" aria-pressed="'+!swap+'">다음에 넣기</button></div>':'')
      +where
      +'<div class="seg kp-tabs" role="group" aria-label="어디서 고를까요">'+tab('day','이 날 대안')+tab('near','근처')+tab('cand','전체 후보')+'</div>'
      +'<input type="search" name="kq" class="kp-q" placeholder="이름·동네·종류로 찾기" aria-label="장소 찾기" autocomplete="off" value="'+esc(kview.q)+'">'
      +'<div class="ed-chips kp-kinds" role="group" aria-label="종류"><button type="button" data-kkind="all" aria-pressed="'+(kview.kind==='all')+'">전체</button>'+Object.keys(KIND).map(function(k){ return '<button type="button" data-kkind="'+k+'" aria-pressed="'+(kview.kind===k)+'">'+KIND[k]+'</button>'; }).join('')+'</div>'
      +'</div><div class="kp-body">'+listHtml+'</div>'
      +'<p class="ed-note">'+(swap?'바꾸면 장소만 바뀌고 시간은 그대로예요.':'고른 자리 뒤에 1시간으로 넣고'+(S.auto?' 뒤 일정을 이어서 맞춰요.':' 뒤 일정 시간은 그대로 둬요.'))+' 실행 취소할 수 있어요. ⋯를 누르면 날짜·구분·메모를 골라 넣어요.</p></div>';
  }
  function choose(i){
    var p=kdlg._list[i]; if(!p) return; var d=kctx.day, type=guessType(p.cat||KIND[p.kind]);
    if(p.kind==='eat') type='점심'; if(p.kind==='cafe') type='카페'; if(p.kind==='shop') type='쇼핑';
    kdlg.close();
    if(kctx.mode==='swap'&&kctx.swap){ if(type==='점심'){ var bt=BASE[kctx.swap]&&BASE[kctx.swap].type, cur=value(kctx.swap).type; if(/아침|점심|저녁/.test(cur)) type=cur; else if(bt&&/아침|점심|저녁/.test(bt)) type=bt; } swapIn(p,kctx.swap,type,p.note?clean(p.note,400):''); }
    else { if(type==='점심'){ var L=items(d), prev=kctx.after?L.filter(function(x){ return x.id===kctx.after; })[0]:L[L.length-1], t=prev?pt(prev.v.time):{s:null}, s=prev&&t.s!=null?endOf(prev.id,t):null; if(s!=null) type=s<630?'아침':s>=1020?'저녁':'점심'; }
      putIn(p,d,kctx.after||'',type,p.note?clean(p.note,400):''); }
  }

  // ---------------------------------------------------------------- 클릭 처리
  document.addEventListener('click',function(ev){
    var t=ev.target.closest&&ev.target.closest('[data-bd]');
    if(t){ var a0=t.dataset.bd, host=t.closest('.pb-board'), d0=host&&+host.dataset.day, L=locate(t);
      if(a0==='grip'){ return; }
      if(a0==='time'&&L){ openTime(L.id); return; }
      if(a0==='menu'&&L){ openMenu(L.id); return; }
      if(a0==='auto'){ S.auto=!S.auto; save(); paint(); say(S.auto?'시간 자동 맞춤을 켰어요. 순서를 바꾸면 뒤 일정 시간이 이어져요':'시간 자동 맞춤을 껐어요. 순서만 바뀌어요'); return; }
      if(a0==='reset-day'&&d0){ resetDay(d0); return; }
      if(a0==='pick'&&d0){ var Lp=items(d0); openPick({day:d0,after:Lp.length?Lp[Lp.length-1].id:'',swap:''}); return; }
    }
    var b=ev.target.closest&&ev.target.closest('[data-ed]'); if(!b) return; var a=b.dataset.ed;
    if(a==='cancel'){ var dc=b.closest('dialog'); if(dc) dc.close(); return; }
    if(a==='add'){ ev.preventDefault(); openForm({kind:'add',day:+b.dataset.day},{type:'활동'}); return; }
    if(a==='edit'){ var id=b.dataset.id, v=value(id); if(v) openForm({kind:'edit',id:id},v); return; }
    if(a==='time'){ openTime(b.dataset.id); return; }
    if(a==='reset'){ var id2=b.dataset.id, before=snap(); delete S.e[id2]; commit(before,'원래대로 돌렸어요'); return; }
    if(a==='del'){ removeItem(b.dataset.id); return; }
    if(a==='place'){ ev.preventDefault(); openPlace({name:b.dataset.name,q:b.dataset.q,cat:b.dataset.cat,note:b.dataset.note,day:b.dataset.day}); return; }
  });
  document.addEventListener('change',function(ev){ var s=ev.target.closest&&ev.target.closest('select[data-bd="course"]'); if(!s) return; setCourse(+s.closest('.pb-board').dataset.day,+s.value); });
  document.addEventListener('tp-now',function(ev){ var d=ev.detail||{}; document.querySelectorAll('.pbd-item.now').forEach(function(x){ x.classList.remove('now'); });
    if(d.di>=0&&d.ci>=0){ var b=planDays()[d.di]&&planDays()[d.di].blocks[d.ci]; if(b){ var li=document.querySelector('.pbd-item[data-id="'+b.id+'"]'); if(li) li.classList.add('now'); } } });
  // 나중에 만든 시트(고치기·시간·메뉴·추가한 일정)도 닫히면 아래 탭이 다시 보이게
  document.addEventListener('close',function(ev){ if(!ev.target||ev.target.tagName!=='DIALOG') return; setTimeout(function(){ if(!document.querySelector('dialog.sheet[open]')) document.body.classList.remove('sheet-open'); },0); },true);
  window.TPEdit={add:function(p){ openPlace(p); }, pick:function(d,after,swap){ openPick({day:+d||todayIndex(),after:after||'',swap:swap||''}); }, state:function(){ return S; }, items:items};

  function init(){ snapshot(); ready=true; paint(); }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',init); else init();
})();
