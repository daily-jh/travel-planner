// 새 여행 만들기(AI 연계): 조건 → AI(ChatGPT 플러그인·독립 / Claude) 질문글 → 답(JSON) 불러오기·형식 검수 → Claude 등록 요청.
// 서버·API 키 없이 이 기기 안에서만 동작한다. 계약(열거값·조사 목표·프롬프트)은 planner/ai/contract.json 하나에서 읽는다.
// 아래 tpAi* 함수는 화면과 상관없는 순수 함수라 planner/tests/stability.test.cjs가 그대로 불러 검사한다.

var TP_AI_PRIVATE=[
  [/(?<!\d)(?:\+?82[-.\s]?)?0?1[016789][-.\s]?\d{3,4}[-.\s]?\d{4}(?!\d)/,'휴대폰 번호'],
  [/[\w.+-]+@[\w-]+\.[\w.]+/,'이메일'],
  [/(예약|확인|승인|주문)\s*(번호|코드)\s*[:：]?\s*[A-Za-z0-9-]{4,}/,'예약·확인 번호'],
  [/\b(PNR|booking\s*(no|number|ref)|confirmation)\b\s*[:#]?\s*[A-Z0-9-]{5,}/i,'예약 번호'],
  [/여권\s*번호|\b[MSRGD][0-9]{8}\b/,'여권 번호'],
  [/\b(sk-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,}|xox[abp]-[A-Za-z0-9-]{10,})\b/,'API 키·토큰']
];
var TP_AI_DANGER=/<\s*\/?\s*(script|iframe|object|embed|style|svg|img|link|meta)\b|javascript\s*:|data\s*:\s*text\/html|\bon[a-z]+\s*=/i;
function tpAiBytes(s){ s=String(s||''); if(typeof TextEncoder!=='undefined') return new TextEncoder().encode(s).length; var n=0; for(var i=0;i<s.length;i++){ var c=s.charCodeAt(i); n+=c<128?1:c<2048?2:(c>=0xd800&&c<0xdc00?(i++,4):3); } return n; }
function tpAiRealDate(s){ var m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s||'')); if(!m) return null; var d=new Date(Date.UTC(+m[1],+m[2]-1,+m[3]));
  return d.getUTCFullYear()===+m[1]&&d.getUTCMonth()===+m[2]-1&&d.getUTCDate()===+m[3]?d:null; }
function tpAiDays(a,b){ var x=tpAiRealDate(a), y=tpAiRealDate(b); return x&&y?Math.round((y-x)/864e5):null; }
function tpAiAddDays(a,n){ var d=tpAiRealDate(a); d.setUTCDate(d.getUTCDate()+n); return d.toISOString().slice(0,10); }
function tpAiClock(h,m){ h=+h; m=+m; return h>=0&&h<=23&&m>=0&&m<=59?h*60+m:null; }
// 'HH:MM–HH:MM' → {s,e,over}. 끝이 시작보다 이르면 18시 뒤 시작한 밤 일정만 다음날로 본다.
function tpAiRange(t){
  var str=String(t||''), m=/(\d{1,2}):(\d{2})\s*[–~—-]\s*(?:다음날\s*)?(\d{1,2}):(\d{2})/.exec(str), one=/(\d{1,2}):(\d{2})/.exec(str);
  if(!one) return {none:true};
  if(!m){ var s0=tpAiClock(one[1],one[2]); return s0==null?{bad:'시각이 00:00~23:59 범위가 아니에요'}:{s:s0,e:null}; }
  var s=tpAiClock(m[1],m[2]), e=tpAiClock(m[3],m[4]); if(s==null||e==null) return {bad:'시각이 00:00~23:59 범위가 아니에요'};
  if(e===s) return {bad:'시작과 끝이 같아요'};
  if(e<s){ if(s>=18*60||/다음날/.test(str)) return {s:s,e:e+1440,over:true}; return {bad:'끝 시각이 시작보다 빨라요'}; }
  return {s:s,e:e};
}
function tpAiStrings(o,path,out,depth){ out=out||[]; depth=depth||0; if(depth>40) return out;
  if(typeof o==='string') out.push([path,o]);
  else if(Array.isArray(o)) o.forEach(function(v,i){ tpAiStrings(v,path+'['+i+']',out,depth+1); });
  else if(o&&typeof o==='object') Object.keys(o).forEach(function(k){ tpAiStrings(o[k],path?path+'.'+k:k,out,depth+1); });
  return out; }
// AI 답(글)에서 JSON 객체 하나만 꺼낸다. 코드 블록이 여럿, 객체가 여럿, 너무 큼, 위험 키는 거절한다.
function tpAiParse(text,limits){
  var raw=String(text==null?'':text), max=(limits&&limits.bytes)||2097152;
  if(!raw.trim()) return {error:'붙여 넣은 내용이 없어요.'};
  if(tpAiBytes(raw)>max) return {error:'내용이 너무 커요('+Math.round(tpAiBytes(raw)/1024)+'KB). '+Math.round(max/1048576)+'MB 이하만 읽어요.'};
  var fences=[], re=/```[ \t]*([a-zA-Z0-9_-]*)[ \t]*\r?\n([\s\S]*?)```/g, m;
  while((m=re.exec(raw))) fences.push(m[2]);
  var body, note='';
  var jsonFences=fences.filter(function(f){ return /^\s*[\{\[]/.test(f); });
  if(jsonFences.length>1) return {error:'JSON 코드 블록이 '+jsonFences.length+'개예요. 하나로 합친 답을 받아 주세요.'};
  if(jsonFences.length===1){ body=jsonFences[0]; if(raw.replace(/```[\s\S]*?```/g,'').trim()) note='코드 블록 밖의 설명 글은 빼고 읽었어요.'; }
  else { var a=raw.indexOf('{'), z=raw.lastIndexOf('}'); if(a<0||z<a) return {error:'JSON 객체({ … })를 찾지 못했어요.'};
    body=raw.slice(a,z+1); if((raw.slice(0,a)+raw.slice(z+1)).trim()) note='JSON 앞뒤의 설명 글은 빼고 읽었어요.'; }
  body=body.trim();
  if(body[0]!=='{') return {error:'가장 바깥이 객체({ })여야 해요.'};
  var bad=null, v;
  try{ v=JSON.parse(body,function(k,val){ if(k==='__proto__'||k==='constructor'||k==='prototype'){ bad=k; return undefined; } return val; }); }
  catch(e){ return {error:/Unexpected (non-whitespace )?(token|character)|after JSON/i.test(String(e&&e.message))&&/\}\s*[,]?\s*\{/.test(body)?'JSON 객체가 여러 개이거나 사이에 다른 글이 있어요. 객체 하나만 받아 주세요.':'JSON 문법 오류예요('+String(e&&e.message||e).slice(0,120)+'). 답이 중간에 잘렸는지, 주석·말줄임표가 있는지 확인해 주세요.'}; }
  if(bad) return {error:'위험한 키("'+bad+'")가 있어 읽지 않았어요.'};
  if(!v||typeof v!=='object'||Array.isArray(v)) return {error:'가장 바깥이 객체({ })여야 해요.'};
  return {value:v,note:note};
}
function tpAiDuration(start,end){ var n=tpAiDays(start,end); if(n==null||n<0) return null; return {nights:n,days:n+1,key:n===0?'day':n===1?'one':'multi',label:n===0?'당일치기':n+'박 '+(n+1)+'일'}; }
function tpAiDomestic(req){ if(req.scope==='domestic') return true; if(req.scope==='abroad') return false;
  return /한국|국내|서울|부산|제주|강릉|전주|경주|여수|속초|수원|인천|대구|대전|광주|파주|이천|가평|춘천|통영|남해|거제|안동|포항|양양|목포|순천|울릉/.test(String(req.place||'')); }
// 여행 조건 점검(복사 전). 개인정보가 있으면 복사를 막는다.
function tpAiCheckRequest(req){
  var err=[], warn=[];
  if(!String(req.place||'').trim()) err.push('여행지를 적어 주세요.');
  if(!req.date_pending){
    if(!tpAiRealDate(req.start)||!tpAiRealDate(req.end)) err.push('시작일과 끝나는 날을 골라 주세요. 아직 모르면 "날짜 미정"을 켜요.');
    else if(tpAiDays(req.start,req.end)<0) err.push('끝나는 날이 시작일보다 빨라요.');
    else if(tpAiDays(req.start,req.end)>30) err.push('여행 기간은 31일까지예요.');
    else { var now=new Date(), today=now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0')+'-'+String(now.getDate()).padStart(2,'0'); if(req.start<today) warn.push('시작일이 이미 지난 날짜예요. 연도를 확인해 주세요.'); }
  }
  if(req.people!==''&&req.people!=null&&!(+req.people>=1&&+req.people<=50&&Math.floor(+req.people)===+req.people)) err.push('인원은 1~50 사이 정수로 적어 주세요.');
  tpAiStrings(req,'').forEach(function(p){ TP_AI_PRIVATE.forEach(function(r){ if(r[0].test(p[1])) err.push('“'+p[0]+'”에 '+r[1]+'처럼 보이는 글이 있어요. 지우고 다시 복사해 주세요.'); }); });
  if(!req.date_pending&&tpAiDomestic(req)&&!String(req.origin||'').trim()) warn.push('출발지를 비워 두면 수원(시 단위) 출발로 가정해요.');
  return {errors:err,warnings:warn};
}
function tpAiFill(s,map){ return String(s).replace(/\{\{([A-Z_]+)\}\}/g,function(_,k){ return map[k]!=null?map[k]:''; }); }
function tpAiTargets(C,key){ var t=C.research_targets[key]||C.research_targets.one; return t.label+' 기준 '+[['visit','관광·문화·사진'],['eat','맛집'],['cafe','카페·디저트'],['shop','소품·서점·쇼핑']].map(function(x){ return x[1]+' '+t[x[0]][0]+'~'+t[x[0]][1]; }).join(' / '); }
// 모드별 질문글. 머리말만 다르고 공통 규칙·출력 계약은 하나에서 만든다.
function tpAiPrompt(mode,req,C){
  var head=C.heads[mode]||C.heads.claude, dur=req.date_pending?null:tpAiDuration(req.start,req.end), dom=tpAiDomestic(req);
  var r={}; Object.keys(req).forEach(function(k){ var v=req[k]; if(v===''||v==null||(Array.isArray(v)&&!v.length)||v===false) return; r[k]=v; });
  r.scope=req.scope==='auto'||!req.scope?(dom?'domestic(추정)':'abroad(추정)'):req.scope;
  if(dur) r.duration=dur.label; if(dom&&!req.origin&&!req.date_pending) r.origin='수원(가정 · 시 단위)';
  if(req.date_pending) r.date_note='날짜 미정 · 확정 일정과 캘린더를 만들지 말 것 (mode: date_pending)';
  var rules=C.common_rules.map(function(x,i){ return (i+1)+'. '+tpAiFill(x,{TARGETS:tpAiTargets(C,dur?dur.key:'one')}); });
  rules.push((rules.length+1)+'. '+(dom?C.domestic_rules:C.abroad_rules));
  if(req.research==='quick') rules.push((rules.length+1)+'. 간편 조사: 후보 수는 목표보다 적어도 되지만, 확인 못 한 정보를 지어내면 안 돼요.');
  if(req.cover) rules.push((rules.length+1)+'. 이미지 생성 도구가 있으면 표지 그림을 실제로 만들고, 없으면 프롬프트만 주세요. 만든 그림 파일은 JSON 안에 넣지 말고 따로 주세요.');
  return head.join('\n')+'\n\n[여행 조건 JSON]\n'+JSON.stringify(r,null,2)+'\n\n[공통 작업 규칙]\n'+rules.join('\n')+'\n\n[결과 형식 · 계약 '+C.version+' · 질문글 '+C.prompt_version+']\n'+C.output_contract.map(function(x){ return tpAiFill(x,{PROMPT_VERSION:C.prompt_version}); }).join('\n');
}
// 초안 형식 검수. 사실(영업시간·좌표·출처)은 여기서 증명하지 못하고, 형식·연결·누락만 본다.
function tpAiValidate(o,C,ctx){
  ctx=ctx||{}; var E=[], W=[], U=[], en=C.enums, L=C.limits, st={}, pv={};
  function err(p,m,f){ E.push({path:p,msg:m,fix:f||''}); } function warn(p,m,f){ W.push({path:p,msg:m,fix:f||''}); }
  function isObj(x){ return !!x&&typeof x==='object'&&!Array.isArray(x); } function str(x){ return typeof x==='string'&&x.trim()!==''; }
  // 공통: 위험 글·개인정보·URL
  tpAiStrings(o,'').forEach(function(p){
    if(TP_AI_DANGER.test(p[1])) err(p[0],'HTML·스크립트로 보이는 글이 있어요.','글만 남기고 태그·javascript: 를 지워요.');
    TP_AI_PRIVATE.forEach(function(r){ if(r[0].test(p[1])) err(p[0],r[1]+'처럼 보이는 글이 있어요 (공개 저장소).','지우거나 “예약 경로와 시각”만 남겨요.'); });
    if(/(^|\.)(url|source_url|emergency_link)$/.test(p[0])&&p[1]&&!/^https?:\/\/[^\s]+$/.test(p[1])) err(p[0],'주소는 http(s)://로 시작해야 해요.');
    if(/\{채우기\}|…|\.\.\.$|TODO|TBD/.test(p[1])) warn(p[0],'자리표시자나 말줄임이 남아 있어요.','실제 내용으로 채우거나 “확인 필요”로 바꿔요.');
    if(/확인\s*필요/.test(p[1])&&!/^research\.unverified\[/.test(p[0])) U.push({path:p[0],msg:String(p[1]).slice(0,120)});
  });
  var kind=o.schema_version===C.version?'v2':(o.schema_version?'unknown':(str(o.title)&&Array.isArray(o.days)?'v1':'unknown'));
  if(kind==='unknown'){ err('schema_version',o.schema_version?'지원하지 않는 형식이에요 ('+String(o.schema_version).slice(0,40)+').':'여행 초안 형식이 아니에요.','“'+C.version+'” 형식으로 다시 받아 주세요.'); return {kind:kind,errors:E,warnings:W,unverified:U,stats:st,preview:pv}; }
  if(kind==='v1'){ // 예전 간이 초안: 읽기만 하고 등록은 막는다
    warn('','예전 간이 초안(v1)이에요. 실제 여행 파일(trip.json)과 형식이 달라 그대로 등록할 수 없어요.','“AI에게 보강 요청”으로 '+C.version+' 형식을 다시 받아요.');
    pv.title=o.title; pv.start=o.start; pv.end=o.end; pv.days=(o.days||[]).map(function(d){ return {date:d&&d.date,n:d&&Array.isArray(d.blocks)?d.blocks.length:0,pb:0}; });
    if(!tpAiRealDate(o.start)||!tpAiRealDate(o.end)) err('start/end','날짜가 실제 달력에 없거나 형식이 달라요.');
    return {kind:kind,errors:E,warnings:W,unverified:U,stats:st,preview:pv};
  }
  // ---- v2 envelope
  var mode=o.mode; if(en.mode.indexOf(mode)<0) err('mode','mode는 '+en.mode.join(' / ')+' 중 하나예요.');
  if(mode==='new_trip'){ if(!/^\d{4}-\d{2}-[a-z0-9-]{2,40}$/.test(String(o.slug||''))) err('slug','slug는 “연도-월-도시”(영문 소문자)예요. 예: 2027-05-gangneung');
    else if((ctx.existing||[]).indexOf(o.slug)>=0) err('slug','이미 있는 여행 폴더('+o.slug+')예요. 덮어쓰지 않아요.','다른 slug를 써요. 예: '+o.slug+'-2'); }
  if(!isObj(o.request)) warn('request','여행 조건(request)이 없어요.');
  var R=o.research; if(!isObj(R)) err('research','research가 없어요.','checked·sources·assumptions·unverified·candidate_summary를 넣어요.');
  else { if(!tpAiRealDate(R.checked)) warn('research.checked','조사 기준일이 날짜가 아니에요.');
    ['sources','assumptions','unverified'].forEach(function(k){ if(!Array.isArray(R[k])) err('research.'+k,k+'는 목록이어야 해요.'); });
    if(Array.isArray(R.sources)){ if(!R.sources.length) warn('research.sources','출처가 하나도 없어요.','공식 출처를 label·url로 넣어요.');
      R.sources.forEach(function(s,i){ if(!isObj(s)||!str(s.label)||!/^https?:\/\//.test(String(s.url||''))) err('research.sources['+i+']','출처는 {label, url(http/https)}예요.'); }); }
    if(Array.isArray(R.unverified)) R.unverified.forEach(function(x,i){ U.push({path:'research.unverified['+i+']',msg:String(isObj(x)?(x.item||x.what||x.name||JSON.stringify(x)):x).slice(0,120)}); }); }
  var CV=o.cover; if(!isObj(CV)||en.cover_status.indexOf(CV.status)<0) err('cover.status','cover.status는 '+en.cover_status.join(' / ')+' 중 하나예요.');
  else if(CV.status!=='generated'&&!str(CV.prompt)) warn('cover.prompt','표지 그림 프롬프트가 없어요.');
  if(!isObj(o.registration)||o.registration.status!=='draft') err('registration.status','registration.status는 draft예요.');
  else if(Array.isArray(o.registration.warnings)) o.registration.warnings.forEach(function(x,i){ if(str(x)) warn('registration.warnings['+i+']','AI가 남긴 주의: '+x); });
  var t=o.trip;
  if(mode==='date_pending'){ warn('mode','날짜 미정 초안이에요. 확정 여행으로 등록하지 않아요.'); if(!isObj(t)) return {kind:kind,mode:mode,errors:E,warnings:W,unverified:U,stats:st,preview:pv}; }
  if(!isObj(t)){ err('trip','trip(실제 trip.json 내용)이 없어요.'); return {kind:kind,mode:mode,errors:E,warnings:W,unverified:U,stats:st,preview:pv}; }
  // ---- trip
  C.required_trip.forEach(function(k){ if(t[k]==null||t[k]==='') err('trip.'+k,'필수 항목 '+k+'이(가) 없어요.'); });
  C.recommended_trip.forEach(function(k){ if(t[k]==null) warn('trip.'+k,'권장 항목 '+k+'이(가) 없어요.'); });
  if(t.theme!=null&&en.theme.indexOf(t.theme)<0) err('trip.theme','theme는 '+en.theme.join(' / ')+' 중 하나예요.');
  if(t.map!=null&&en.map.indexOf(t.map)<0) err('trip.map','map은 naver 또는 google이에요.');
  if(t.travelers!=null&&(!Array.isArray(t.travelers)||!t.travelers.length||t.travelers.some(function(x){ return !isObj(x)||!str(x.name); }))) err('trip.travelers','travelers는 [{name, tone}] 목록이에요.');
  if(isObj(t.geo)&&(typeof t.geo.lat!=='number'||typeof t.geo.lon!=='number'||Math.abs(t.geo.lat)>90||Math.abs(t.geo.lon)>180)) err('trip.geo','geo.lat·lon은 숫자 좌표예요.');
  if(isObj(t.landmark)&&t.landmark.art&&!(isObj(CV)&&CV.status==='generated')) err('trip.landmark.art','그림 파일이 아직 없는데 landmark.art가 있어요.','그림을 만들기 전까지 landmark.art를 빼요.');
  var okDates=tpAiRealDate(t.start)&&tpAiRealDate(t.end);
  if(!okDates) err('trip.start/end','start·end가 실제 날짜(YYYY-MM-DD)가 아니에요.');
  else if(tpAiDays(t.start,t.end)<0) err('trip.end','end가 start보다 빨라요.');
  var req=ctx.request||{}; if(okDates&&req.start&&req.end&&!req.date_pending&&(req.start!==t.start||req.end!==t.end)) warn('trip.start/end','입력한 날짜('+req.start+'~'+req.end+')와 달라요.');
  var areas=isObj(t.areas)?t.areas:null, ids={}, nb=0, pbAll=0;
  if(areas) Object.keys(areas).forEach(function(k){ var v=areas[k]; if(!Array.isArray(v)||v.length!==2||typeof v[0]!=='number'||typeof v[1]!=='number'||Math.abs(v[0])>85.05||Math.abs(v[1])>180) err('trip.areas.'+k,'권역 좌표는 [위도, 경도] 숫자예요.'); });
  function areaRef(p,a){ if(a==null||a==='') return; if(!areas) warn(p,'area를 썼는데 areas가 없어요.'); else if(!Object.prototype.hasOwnProperty.call(areas,a)) err(p,'권역 “'+a+'”이(가) areas에 없어요.','areas에 같은 이름을 넣거나 area를 고쳐요.'); }
  function six(p,arr){ var slots=Array.isArray(arr)?arr.map(function(r){ return r&&r.slot; }):[]; if(slots.join()!==en.slot.join()) err(p,'simple은 '+en.slot.join('·')+' 6칸, 이 순서예요.'); }
  if(!Array.isArray(t.days)||!t.days.length) err('trip.days','days가 비어 있어요.');
  else {
    if(t.days.length>L.days) err('trip.days','하루 일정이 '+L.days+'일을 넘어요.');
    var seen={};
    t.days.slice(0,L.days).forEach(function(d,i){
      var p='trip.days['+i+']'; if(!isObj(d)){ err(p,'하루 일정은 객체예요.'); return; }
      if(!tpAiRealDate(d.date)) err(p+'.date','실제 날짜가 아니에요 ('+String(d.date).slice(0,12)+').');
      else { if(seen[d.date]) err(p+'.date','날짜 '+d.date+'가 두 번 있어요.'); seen[d.date]=1; if(okDates&&d.date!==tpAiAddDays(t.start,i)) err(p+'.date','start부터 하루씩 이어져야 해요 (여기는 '+tpAiAddDays(t.start,i)+').'); }
      if(en.day_color.indexOf(d.color)<0) err(p+'.color','color는 '+en.day_color.join(' / ')+' 중 하나예요.');
      if(!str(d.theme)) warn(p+'.theme','그날 제목(theme)이 없어요.');
      six(p+'.simple',d.simple);
      var r=d.route; if(!isObj(r)||en.route_mode.indexOf(r.mode)<0) err(p+'.route.mode','route.mode는 '+en.route_mode.join(' / ')+' 중 하나예요.');
      else if(!Array.isArray(r.stops)) err(p+'.route.stops','stops는 목록이에요.');
      else { if(r.stops.length>L.stops) err(p+'.route.stops','경유지는 '+L.stops+'곳 이하예요.'); r.stops.forEach(function(s,k){ if(!isObj(s)||!str(s.label)||!str(s.query)) err(p+'.route.stops['+k+']','경유지에는 label과 지도 검색어 query가 있어야 해요.');
        if(isObj(s)&&(s.lat!=null||s.lng!=null)&&(typeof s.lat!=='number'||typeof s.lng!=='number'||Math.abs(s.lat)>85.05||Math.abs(s.lng)>180)) err(p+'.route.stops['+k+']','lat·lng는 숫자 좌표예요.'); }); }
      if(!Array.isArray(d.blocks)||!d.blocks.length){ err(p+'.blocks','시간표(blocks)가 비어 있어요.'); }
      else {
        if(d.blocks.length>L.blocks_per_day) err(p+'.blocks','하루 '+L.blocks_per_day+'칸을 넘어요.');
        var prev=null;
        d.blocks.forEach(function(b,k){ var q=p+'.blocks['+k+']'; nb++; if(!isObj(b)){ err(q,'일정 칸은 객체예요.'); return; }
          if(!/^[A-Za-z0-9_-]{1,64}$/.test(String(b.id||''))) err(q+'.id','id는 영문·숫자·밑줄·하이픈 1~64자예요.'); else if(ids[b.id]) err(q+'.id','id “'+b.id+'”가 겹쳐요.'); else ids[b.id]=1;
          if(en.block_type.indexOf(b.type)<0) err(q+'.type','type은 '+en.block_type.join(' / ')+' 중 하나예요.');
          if(!str(b.place)) err(q+'.place','장소(place)가 없어요.');
          var tr=tpAiRange(b.time); if(tr.bad) err(q+'.time',tr.bad+' ('+String(b.time).slice(0,20)+')');
          else if(tr.none) warn(q+'.time','HH:MM 시각이 없어서 캘린더에 들어가지 않아요.');
          else { if(tr.e==null) warn(q+'.time','끝 시각이 없어요. “HH:MM–HH:MM”으로 써요.');
            if(prev&&tr.s<prev.end&&!(b.type==='이동'||prev.type==='이동')) warn(q+'.time','앞 일정('+prev.place+')과 시간이 겹쳐요.');
            if(prev&&tr.s<prev.s) warn(q+'.time','앞 일정보다 이른 시각이에요. 시간 순서로 놓아요.');
            prev={s:tr.s,end:tr.e!=null?tr.e:tr.s,type:b.type,place:b.place}; }
          areaRef(q+'.area',b.area);
          if(b.alert!=null&&(!isObj(b.alert)||!/^\d{1,2}:\d{2}$/.test(String(b.alert.by||''))||!str(b.alert.text))) err(q+'.alert','alert는 {by:"HH:MM", text}예요.');
        });
      }
      var pbs=Array.isArray(d.plan_b)?d.plan_b:(isObj(d.plan_b)?[d.plan_b]:[]); pbAll+=pbs.length;
      if(pbs.length<L.plan_b_min) err(p+'.plan_b','대안 일정이 '+pbs.length+'개예요. 날마다 '+L.plan_b_min+'개 이상 필요해요.','우천·실내, 혼잡·피로 대안을 plan_b 배열로 넣어요.');
      pbs.forEach(function(pb,k){ var q=p+'.plan_b['+k+']'; if(!isObj(pb)){ err(q,'대안은 객체예요.'); return; }
        if(!str(pb.title)) err(q+'.title','대안 제목이 없어요.'); if(!str(pb.when)) err(q+'.when','언제 이 대안으로 바꾸는지(when)가 없어요.'); six(q+'.simple',pb.simple);
        (pb.places||[]).forEach(function(pl,j){ if(!isObj(pl)||!str(pl.name)||!str(pl.query)) err(q+'.places['+j+']','장소에는 name과 query가 있어야 해요.'); }); });
      (d.places||[]).forEach(function(pl,j){ if(!isObj(pl)||!str(pl.name)||!str(pl.query)) err(p+'.places['+j+']','장소에는 name과 query가 있어야 해요.'); });
    });
  }
  // 후보·주변 대안
  var cands=Array.isArray(t.candidates)?t.candidates:[], byKind={eat:0,cafe:0,shop:0,visit:0,'':0}, near=0, unknownOpen=0;
  if(t.candidates!=null&&!Array.isArray(t.candidates)) err('trip.candidates','candidates는 목록이에요.');
  if(cands.length>L.candidates) err('trip.candidates','후보가 '+L.candidates+'곳을 넘어요.');
  var cnames={};
  cands.forEach(function(c,i){ var p='trip.candidates['+i+']'; if(!isObj(c)){ err(p,'후보는 객체예요.'); return; }
    if(!str(c.name)||!str(c.group)) err(p,'후보에는 group과 name이 있어야 해요.');
    if(en.cand_status.indexOf(c.status)<0) err(p+'.status','status는 sel / alt / off / exc 중 하나예요.');
    if(c.status==='exc'&&!str(c.reason)) warn(p+'.reason','제외(exc) 이유가 없어요.');
    if(c.near_kind!=null&&c.near_kind!==''&&en.near_kind.indexOf(c.near_kind)<0) err(p+'.near_kind','near_kind는 eat / cafe / shop / visit 중 하나예요.');
    areaRef(p+'.area',c.area);
    if(c.open!=null&&c.open!==''&&!/^\d{1,2}:\d{2}-\d{1,2}:\d{2}$/.test(String(c.open))) err(p+'.open','open은 "11:00-21:00" 형식이에요. 확인 못 했으면 넣지 않아요.');
    if((c.lat!=null||c.lng!=null)){ if(typeof c.lat!=='number'||typeof c.lng!=='number'||Math.abs(c.lat)>85.05||Math.abs(c.lng)>180) err(p+'.lat/lng','좌표는 숫자 [위도 ±85.05, 경도 ±180]예요.'); else if(!isObj(c.coordinate_source)) warn(p+'.coordinate_source','좌표 출처(coordinate_source)가 없어요.'); }
    if(c.rating!=null&&c.rating!==''&&!/^\d(\.\d)?\([\d,]+\)$/.test(String(c.rating))) warn(p+'.rating','rating은 "4.2(2,873)"처럼 써요.');
    var key=String(c.name||'')+'|'+String(c.area||''); if(cnames[key]) warn(p,'같은 후보가 두 번 있어요 ('+c.name+').'); cnames[key]=1;
    if(c.status!=='exc') byKind[en.near_kind.indexOf(c.near_kind)>=0?c.near_kind:'']++;
    if((c.status==='off'||c.status==='alt')&&(c.open||t.include_unknown_hours)) near++;
    if((c.status==='off'||c.status==='alt')&&!c.open) unknownOpen++;
  });
  if(unknownOpen&&!t.include_unknown_hours) warn('trip.include_unknown_hours','영업시간을 모르는 대안 후보 '+unknownOpen+'곳은 주변 대안에 안 보여요.','보여야 하면 include_unknown_hours: true (화면에 “시간 모름”으로 표시).');
  var dur=okDates?tpAiDuration(t.start,t.end):null;
  if(dur){ var tg=C.research_targets[dur.key]; [['visit','관광·문화'],['eat','맛집'],['cafe','카페'],['shop','소품·쇼핑']].forEach(function(x){ if(byKind[x[0]]<tg[x[0]][0]) warn('trip.candidates',x[1]+' 후보 '+byKind[x[0]]+'곳 (목표 '+tg[x[0]][0]+'~'+tg[x[0]][1]+').','더 찾거나 research.candidate_summary.shortfall에 이유를 적어요.'); }); }
  // 예산·휴무·마감
  var bg=t.budget; if(isObj(bg)){ if(!Array.isArray(bg.rows)) err('trip.budget.rows','budget.rows는 목록이에요.');
    else { if(Array.isArray(t.days)&&bg.rows.length!==t.days.length) err('trip.budget.rows','비용 줄 수('+bg.rows.length+')가 일수('+t.days.length+')와 달라요.');
      bg.rows.forEach(function(r,i){ if(!Array.isArray(r)||r.length<5||typeof r[2]!=='number'||typeof r[3]!=='number') err('trip.budget.rows['+i+']','[날짜, 내역, 최소, 최대, 표시글] 형식이에요.'); else if(r[2]>r[3]) err('trip.budget.rows['+i+']','최소가 최대보다 커요.'); });
      if(Array.isArray(bg.total)&&typeof bg.total[2]==='number'){ var lo=0,hi=0; bg.rows.forEach(function(r){ if(Array.isArray(r)){ lo+=+r[2]||0; hi+=+r[3]||0; } }); if(bg.total[2]!==lo||bg.total[3]!==hi) warn('trip.budget.total','합계('+bg.total[2]+'~'+bg.total[3]+')가 줄 합('+lo+'~'+hi+')과 달라요.'); } } }
  (Array.isArray(t.closures)?t.closures:[]).forEach(function(c,i){ if(!Array.isArray(c)||c.length!==4||['ok','check'].indexOf(c[3])<0) err('trip.closures['+i+']','[장소, 휴무, "M/D 요일", ok|check] 형식이에요.'); });
  (Array.isArray(t.deadlines)?t.deadlines:[]).forEach(function(d,i){ if(!isObj(d)||!/^\d{4}-\d{2}-\d{2}( \d{2}:\d{2})?$/.test(String(d.at||''))||!tpAiRealDate(String(d.at||'').slice(0,10))||en.deadline_kind.indexOf(d.kind)<0||!str(d.what)) err('trip.deadlines['+i+']','{at:"YYYY-MM-DD HH:MM", kind: open|due, what} 형식이에요.'); });
  (Array.isArray(t.links)?t.links:[]).forEach(function(l,i){ if(isObj(l)&&l.url&&!/^https?:\/\//.test(l.url)) err('trip.links['+i+'].url','링크는 http(s)만 돼요.'); });
  // guide
  var g=o.guide;
  if(g==null) warn('guide','guide.json(역사·문화·예절)이 없어요.');
  else if(!isObj(g)) err('guide','guide는 객체예요.');
  else { if(!str(g.city)) err('guide.city','city가 없어요.'); if(!tpAiRealDate(g.checked)) warn('guide.checked','기준일(checked)이 날짜가 아니에요.');
    (Array.isArray(g.etiquette)?g.etiquette:[]).forEach(function(c,i){ (isObj(c)&&Array.isArray(c.items)?c.items:[]).forEach(function(it,j){ var p='guide.etiquette['+i+'].items['+j+']';
      if(!isObj(it)||en.etiquette_lv.indexOf(it.lv)<0||!str(it.t)) err(p,'{lv: must|warn|tip, t, d} 형식이에요.');
      else if(it.match){ try{ new RegExp(it.match); }catch(e){ err(p+'.match','정규식이 올바르지 않아요.'); } } }); });
    if(g.history!=null&&(!isObj(g.history)||!Array.isArray(g.history.eras))) err('guide.history','history는 {lead, eras[]}예요.');
    if(!Array.isArray(g.sources)||!g.sources.length) warn('guide.sources','안내 출처가 없어요.');
    else g.sources.forEach(function(s,i){ if(!isObj(s)||!/^https?:\/\//.test(String(s.url||''))) err('guide.sources['+i+']','출처는 {label, url(http/https)}예요.'); }); }
  st={days:Array.isArray(t.days)?t.days.length:0,blocks:nb,planb:pbAll,cands:cands.length,byKind:byKind,near:near,unknownOpen:unknownOpen,unverified:U.length,sources:isObj(R)&&Array.isArray(R.sources)?R.sources.length:0};
  pv={title:t.title,slug:o.slug,start:t.start,end:t.end,duration:dur&&dur.label,country:t.country,map:t.map||'',guide:isObj(g),cover:isObj(CV)?CV.status:'',
    days:(Array.isArray(t.days)?t.days:[]).map(function(d){ var bl=isObj(d)&&Array.isArray(d.blocks)?d.blocks:[], tt=bl.map(function(b){ return tpAiRange(b&&b.time); }).filter(function(x){ return x.s!=null; });
      return {date:isObj(d)?d.date:'',theme:isObj(d)?d.theme:'',n:bl.length,pb:Array.isArray(d&&d.plan_b)?d.plan_b.length:(isObj(d&&d.plan_b)?1:0),from:tt.length?tt[0].s:null,to:tt.length?Math.max.apply(null,tt.map(function(x){ return x.e!=null?x.e:x.s; })):null}; })};
  return {kind:kind,mode:mode,errors:E,warnings:W,unverified:U,stats:st,preview:pv};
}

(function(){
  if(typeof document==='undefined') return;
  var root=document.getElementById('aitrip'); if(!root) return;
  var C; try{ C=JSON.parse(document.getElementById('ai-contract').textContent); }catch(e){ return; }
  var EXIST=[]; try{ EXIST=JSON.parse(root.dataset.existing||'[]'); }catch(e){}
  var $=function(s){ return root.querySelector(s); }, $$=function(s){ return [].slice.call(root.querySelectorAll(s)); };
  var mode='claude', draft=null, token='', lastPrompt='';
  function say(m,ms){ if(window.TPNotify) window.TPNotify(m,ms); }
  function pad(n){ return String(n).padStart(2,'0'); }
  function hm(x){ return x==null?'':pad(Math.floor(x/60)%24)+':'+pad(x%60); }
  function val(n){ var el=root.querySelector('[name="'+n+'"]'); return el?String(el.value||'').trim():''; }
  function request(){
    var interests=$$('[name=interest]:checked').map(function(x){ return x.value; }); if(val('interest_more')) interests.push(val('interest_more'));
    return {scope:val('scope')||'auto',place:val('place'),origin:val('origin'),date_pending:$('[name=date_pending]').checked,start:val('start'),end:val('end'),
      depart_time:val('depart_time'),return_by:val('return_by'),people:val('people'),travelers:val('travelers'),transport:val('transport'),interests:interests,
      budget:val('budget')?{amount:val('budget'),currency:val('currency'),includes:$$('[name=bincl]:checked').map(function(x){ return x.value; })}:'',
      stay:val('stay'),fixed_times:val('fixed_times'),tours:val('tours'),must:val('must'),avoid:val('avoid'),visited:val('visited'),pace:val('pace'),
      map:val('map'),research:val('research'),cover:$('[name=cover]').checked,other:val('other')};
  }
  // ---------------------------------------------------------------- 1단계: 조건
  var dateBox=$('.ai-dates'), durOut=$('.ai-dur'), reqMsg=$('.ai-req-msg');
  function paintReq(){
    var r=request(); dateBox.hidden=r.date_pending;
    var d=r.date_pending?null:tpAiDuration(r.start,r.end), wd='일월화수목금토';
    durOut.textContent=r.date_pending?'날짜 미정 초안: 확정 일정·캘린더 없이 후보와 동선만 받아요.':d?d.label+' · '+wd[tpAiRealDate(r.start).getUTCDay()]+'요일 출발 · '+wd[tpAiRealDate(r.end).getUTCDay()]+'요일 도착':'';
    var c=tpAiCheckRequest(r); reqMsg.textContent=c.errors.concat(c.warnings).join(' '); reqMsg.classList.toggle('bad',!!c.errors.length);
    return {r:r,c:c};
  }
  // ---------------------------------------------------------------- 2단계: AI 질문글
  var promptBox=$('.ai-prompt'), status=$('.ai-copy-status');
  function makePrompt(){ var q=paintReq(); lastPrompt=tpAiPrompt(mode==='gpt_plugin'?'gpt_plugin':mode==='gpt'?'gpt_standalone':'claude',q.r,C); promptBox.value=lastPrompt; return q; }
  function setStatus(msg,bad){ status.textContent=msg; status.classList.toggle('bad',!!bad); }
  function copyText(text,ok){
    return new Promise(function(res){
      function fallback(){ var ta=document.createElement('textarea'); ta.value=text; ta.setAttribute('readonly',''); ta.style.cssText='position:fixed;top:0;left:0;opacity:0'; document.body.appendChild(ta); ta.select(); var done=false; try{ done=document.execCommand('copy'); }catch(e){ done=false; } ta.remove(); res(done); }
      if(navigator.clipboard&&navigator.clipboard.writeText&&window.isSecureContext!==false) navigator.clipboard.writeText(text).then(function(){ res(true); },fallback); else fallback();
    }).then(function(done){ if(done){ setStatus(ok); say(ok); } else { setStatus('복사하지 못했어요. 아래 글 상자를 길게 눌러 전체 선택 후 복사해 주세요.',true); promptBox.focus(); promptBox.select(); } return done; });
  }
  var OPEN={gpt_plugin:'https://chatgpt.com/',gpt:'https://chatgpt.com/',claude:'https://claude.ai/new'};
  function openAI(url){ var w=null; try{ w=window.open(url,'_blank','noopener'); }catch(e){ w=null; }
    var link=$('.ai-open-link'); link.href=url; link.textContent=url.indexOf('claude')>=0?'Claude 열기 ↗':'ChatGPT 열기 ↗'; link.hidden=false;
    if(!w) setStatus(status.textContent+' 새 창이 막혔으면 옆의 링크를 눌러 열어 주세요.',status.classList.contains('bad')); }
  function download(name,text,type){ var u=URL.createObjectURL(new Blob([text],{type:type})), a=document.createElement('a'); a.href=u; a.download=name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function(){ URL.revokeObjectURL(u); },1500); }
  $$('[name=ai_mode]').forEach(function(x){ if(x.checked) mode=x.value; });
  // ---------------------------------------------------------------- 3단계: 불러오기·검수
  var paste=$('.ai-paste'), out=$('.ai-result'), after=$('.ai-after'), fileIn=$('.ai-file');
  function stamp(){ return JSON.stringify(request())+'\u0000'+mode+'\u0000'+paste.value; }
  function invalidate(why){ if(!draft&&!out.childNodes.length) return; draft=null; token=''; out.replaceChildren(); out.className='ai-result'; after.hidden=true; $$('[data-ai=download],[data-ai=register],[data-ai=fix]').forEach(function(b){ b.disabled=true; }); steps(); if(why) setStatus(why); }
  function el(tag,cls,text){ var n=document.createElement(tag); if(cls) n.className=cls; if(text!=null) n.textContent=text; return n; }
  function list(title,items,cls){ if(!items.length) return null; var box=el('section','ai-list '+cls); box.appendChild(el('h4',null,title+' '+items.length));
    var ul=el('ul'); ul.tabIndex=0; ul.setAttribute('aria-label',title); items.slice(0,60).forEach(function(x){ var li=el('li'); if(x.path){ li.appendChild(el('code',null,x.path)); li.appendChild(document.createTextNode(' ')); } li.appendChild(document.createTextNode(typeof x==='string'?x:(x.msg||''))); if(x.fix){ li.appendChild(el('small',null,' → '+x.fix)); } ul.appendChild(li); });
    if(items.length>60) ul.appendChild(el('li',null,'외 '+(items.length-60)+'개')); box.appendChild(ul); return box; }
  function check(){
    invalidate(); var p=tpAiParse(paste.value,C.limits); out.className='ai-result';
    if(p.error){ out.classList.add('bad'); out.appendChild(el('b',null,p.error)); steps(); return; }
    var v=tpAiValidate(p.value,C,{request:request(),existing:EXIST}), pv=v.preview, s=v.stats;
    var ok=v.kind==='v2'&&!v.errors.length, reg=ok&&v.mode==='new_trip';
    out.classList.add(ok?(v.warnings.length?'warn':'ok'):'bad');
    var head=el('div','ai-head'); head.appendChild(el('b',null,v.kind==='v1'?'보강 필요 · 예전 간이 초안(v1)':!ok?'고칠 곳이 '+v.errors.length+'개 있어요':reg?'형식 검수 통과':'형식 검수 통과 · 날짜 미정이라 등록은 안 돼요'));
    head.appendChild(el('small',null,'이 점검은 이 기기 안의 형식 검사예요. 영업시간·좌표·출처의 사실 확인, 저장소 검사(check_trip·CI), 배포는 등록 단계에서 따로 해요.'+(p.note?' '+p.note:'')));
    out.appendChild(head);
    if(pv.title){ var dl=el('dl','ai-pv'); [['여행',pv.title+(pv.slug?' ('+pv.slug+')':'')],['기간',(pv.start||'?')+' ~ '+(pv.end||'?')+(pv.duration?' · '+pv.duration:'')],['나라·지도',[pv.country,pv.map].filter(Boolean).join(' · ')||'-'],
      ['일정',s.blocks!=null?s.blocks+'칸 · 대안 일정 '+s.planb+'개':'-'],['후보',s.cands!=null?s.cands+'곳 (먹기 '+s.byKind.eat+' · 카페 '+s.byKind.cafe+' · 쇼핑 '+s.byKind.shop+' · 구경 '+s.byKind.visit+') · 주변 대안에 보일 곳 '+s.near:'-'],
      ['확인 필요',(s.unverified!=null?s.unverified:v.unverified.length)+'개 항목'+(s.unknownOpen?' · 영업시간 모름 '+s.unknownOpen:'')],['파일','trip.json '+(v.kind==='v2'?'있음':'간이')+' · guide.json '+(pv.guide?'있음':'없음')+' · 표지 '+({generated:'그림 있음',prompt_only:'프롬프트만',not_generated:'아직 없음'}[pv.cover]||'-')]]
      .forEach(function(r){ dl.appendChild(el('dt',null,r[0])); dl.appendChild(el('dd',null,r[1])); }); out.appendChild(dl);
      if(pv.days&&pv.days.length){ var ol=el('ol','ai-days'); pv.days.slice(0,31).forEach(function(d,i){ ol.appendChild(el('li',null,(i+1)+'일차 '+(d.date||'')+(d.theme?' · '+d.theme:'')+' — '+d.n+'칸'+(d.from!=null?' ('+hm(d.from)+'~'+hm(d.to)+')':'')+' · 대안 '+d.pb+'개')); }); out.appendChild(ol); } }
    [list('오류',v.errors,'e'),list('보완 권장',v.warnings,'w'),list('확인 필요',v.unverified,'u')].forEach(function(x){ if(x) out.appendChild(x); });
    draft={obj:p.value,result:v}; token=stamp();
    after.hidden=false; $('[data-ai=fix]').disabled=!(v.errors.length||v.warnings.length||v.kind==='v1'); $('[data-ai=download]').disabled=!ok; $('[data-ai=register]').disabled=!reg;
    $('[data-ai=fix]').textContent=v.kind==='v1'?'AI에게 v2로 보강 요청 복사':'AI에게 수정 요청 복사';
    steps(); out.focus();
  }
  function fresh(){ if(!draft||token!==stamp()){ invalidate('조건이나 답이 바뀌어서 다시 검수해야 해요.'); return false; } return true; }
  function fixPrompt(){ var v=draft.result, items=v.errors.concat(v.warnings).slice(0,80).map(function(x){ return '- '+(x.path?x.path+': ':'')+x.msg+(x.fix?' → '+x.fix:''); });
    return C.fix.join('\n')+'\n\n[고칠 곳]\n'+(items.join('\n')||'- v1 간이 초안을 '+C.version+' 형식 전체로 다시 만들어 주세요.')+'\n\n[결과 형식]\n'+C.output_contract.map(function(x){ return tpAiFill(x,{PROMPT_VERSION:C.prompt_version}); }).join('\n')+'\n\n[지금 초안]\n'+JSON.stringify(draft.obj); }
  function registerPrompt(){ return C.register.join('\n')+'\n\n[검수된 초안 JSON · '+C.version+' · 질문글 '+C.prompt_version+' · 화면 검수 '+new Date().toISOString().slice(0,10)+']\n'+JSON.stringify(draft.obj,null,1); }
  // ---------------------------------------------------------------- 4단계 표시
  function steps(){ var q=tpAiCheckRequest(request()), s=[!q.errors.length, !!lastPrompt&&!q.errors.length, !!draft&&draft.result.kind==='v2'&&!draft.result.errors.length, !!draft&&draft.result.mode==='new_trip'&&!draft.result.errors.length&&draft.result.kind==='v2'];
    $$('.ai-steps li').forEach(function(li,i){ li.classList.toggle('done',s[i]); li.setAttribute('aria-label',li.textContent.replace(/\s*(완료|남음)$/,'')+(s[i]?' 완료':' 남음')); }); }
  // ---------------------------------------------------------------- 이벤트
  root.addEventListener('input',function(ev){ if(ev.target.closest('.ai-step1')){ makePrompt(); invalidate(draft?'조건이 바뀌어서 이전 검수 결과를 지웠어요.':''); } else if(ev.target===paste) invalidate(draft?'답이 바뀌어서 이전 검수 결과를 지웠어요.':''); steps(); });
  root.addEventListener('change',function(ev){ if(ev.target.name==='ai_mode'){ mode=ev.target.value; makePrompt(); invalidate(draft?'AI 모드가 바뀌어서 이전 검수 결과를 지웠어요.':''); }
    if(ev.target===fileIn){ var f=fileIn.files&&fileIn.files[0]; fileIn.value=''; if(!f) return; if(f.size>C.limits.bytes){ setStatus('파일이 너무 커요. 2MB 이하 JSON만 읽어요.',true); return; }
      var rd=new FileReader(); rd.onload=function(){ paste.value=String(rd.result||''); invalidate(); check(); }; rd.onerror=function(){ setStatus('파일을 읽지 못했어요.',true); }; rd.readAsText(f); }
    if(ev.target.closest('.ai-step1')){ makePrompt(); invalidate(draft?'조건이 바뀌어서 이전 검수 결과를 지웠어요.':''); } steps(); });
  root.addEventListener('click',function(ev){
    var b=ev.target.closest('[data-ai]'); if(!b||b.disabled) return; var a=b.dataset.ai, q=makePrompt();
    if(a==='copy'||a==='open'||a==='md'){ if(q.c.errors.length){ setStatus(q.c.errors.join(' '),true); var first=root.querySelector('.ai-step1 [name=place]'); if(!q.r.place&&first) first.focus(); return; } }
    if(a==='copy') copyText(lastPrompt,'질문글을 복사했어요.');
    else if(a==='open'){ var url=OPEN[mode]; copyText(lastPrompt,mode==='gpt_plugin'?'복사했어요. ChatGPT에서 Travel Planner 플러그인을 고른 뒤 붙여 넣으세요.':'복사했어요. 열린 창에 붙여 넣으세요.'); openAI(url); }
    else if(a==='md') download('travel-planner-prompt-'+mode+'.md','# 여행플래너 질문글 ('+mode+')\n\n'+lastPrompt+'\n','text/markdown');
    else if(a==='check') check();
    else if(a==='fix'){ if(fresh()) copyText(fixPrompt(),'수정 요청을 복사했어요. 같은 AI 대화에 붙여 넣으세요.'); }
    else if(a==='download'){ if(fresh()) download((draft.obj.slug||'trip-draft')+'.draft.json',JSON.stringify(draft.obj,null,2),'application/json'); }
    else if(a==='register'){ if(fresh()){ copyText(registerPrompt(),'등록 요청을 복사했어요. Claude 대화에 붙여 넣으면 PR까지 이어서 해요.').then(function(ok){ if(ok) openAI('https://claude.ai/new'); }); } }
  });
  // ---------------------------------------------------------------- 이어서 하기: AI 앱에 다녀오는 사이 페이지가 새로 열려도 남게 한다
  // 이 기기(localStorage)에만 둔다. 전화번호·예약번호처럼 보이는 칸은 저장하지 않는다.
  var KEEP='tp-ai-form', keepTimer=null, PASTE_MAX=600000;
  function priv(v){ return TP_AI_PRIVATE.some(function(r){ return r[0].test(v); }); }
  function fields(){ return [].slice.call(root.querySelectorAll('.ai-step1 [name], [name=ai_mode]')); }
  function isBox(x){ return x.type==='checkbox'||x.type==='radio'; }
  function save(){ clearTimeout(keepTimer); keepTimer=null; var f={}, c=[];
    fields().forEach(function(x){ if(isBox(x)){ if(x.checked) c.push(x.name+'='+x.value); } else if(x.value&&!priv(x.value)) f[x.name]=x.value; });
    var p=paste.value; if(p.length>PASTE_MAX||priv(p)) p='';
    try{ localStorage.setItem(KEEP,JSON.stringify({f:f,c:c,p:p})); }catch(e){} }
  function put(o){ fields().forEach(function(x){ if(isBox(x)) x.checked=o.c.indexOf(x.name+'='+x.value)>=0; else if(typeof o.f[x.name]==='string') x.value=o.f[x.name]; else if(x.tagName==='SELECT') x.selectedIndex=0; else x.value=''; });
    paste.value=typeof o.p==='string'?o.p:''; $$('[name=ai_mode]').forEach(function(x){ if(x.checked) mode=x.value; }); invalidate(); makePrompt(); steps(); }
  function saved(){ try{ var o=JSON.parse(localStorage.getItem(KEEP)||'null'); return o&&o.f&&typeof o.f==='object'&&Array.isArray(o.c)?o:null; }catch(e){ return null; } }
  function later(){ clearTimeout(keepTimer); keepTimer=setTimeout(save,300); }
  root.addEventListener('input',later); root.addEventListener('change',later);
  window.addEventListener('pagehide',function(){ if(keepTimer) save(); });
  document.addEventListener('visibilitychange',function(){ if(document.hidden&&keepTimer) save(); });
  root.querySelector('[data-ai=reset]').addEventListener('click',function(ev){ ev.stopPropagation(); save(); var old=saved();
    put({f:{},c:['ai_mode=claude'],p:''}); setStatus(''); try{ localStorage.removeItem(KEEP); }catch(e){}
    if(window.TPNotify) window.TPNotify('적은 내용을 지웠어요.',6000,{label:'실행 취소',run:function(){ if(old){ put(old); save(); } }}); });
  var before=saved(); if(before) put(before);
  makePrompt(); steps();
})();
