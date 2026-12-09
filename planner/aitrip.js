// 새 여행 만들기 AI 칸: 조건으로 GPT·Claude용 질문글을 만들고, 받은 답(JSON)을 붙여 넣어 점검한다.
// 서버·API 키 없이 동작한다. 질문글에는 전화번호·예약번호를 넣지 않도록 적혀 있다.
(function(){
  var root=document.getElementById('aitrip');if(!root)return;
  var $=function(s){return root.querySelector(s);};
  var TYPES=['활동','아침','점심','저녁','카페','쇼핑','숙소','이동','밤'];
  var SCHEMA='{\n  "title": "여행 제목(담백하게, 예: 오사카 여행)",\n  "city": "도시",\n  "country": "나라",\n  "start": "YYYY-MM-DD",\n  "end": "YYYY-MM-DD",\n  "intro": "한 줄 소개",\n  "stay": {"name": "숙소 이름", "area": "동네"},\n  "days": [\n    {"date": "YYYY-MM-DD", "title": "그날 제목",\n     "blocks": [{"time": "HH:MM", "type": "'+TYPES.join('|')+'", "place": "장소 이름", "what": "무엇을 하는지", "note": "영업시간·휴무·예약 필요 등(모르면 \'확인 필요\')"}]}\n  ],\n  "tips": ["꼭 알아둘 것"]\n}';
  function val(n){var el=$('[name="'+n+'"]');return el?el.value.trim():'';}
  function prompt(){
    var L=['당신은 여행 일정 전문가입니다. 아래 조건으로 여행 일정을 짜 주세요.','',
      '[조건]','- 여행지: '+(val('place')||'(정해 주세요)'),'- 기간: '+(val('start')||'?')+' ~ '+(val('end')||'?'),
      '- 인원: '+(val('people')||'2명'),'- 분위기·관심사: '+(val('mood')||'(자유)'),'- 예산(1인): '+(val('budget')||'(자유)'),
      '- 꼭 넣을 곳: '+(val('must')||'(없음)'),'- 피할 것: '+(val('avoid')||'(없음)'),'',
      '[규칙]','- 영업시간·휴무·요금처럼 확실하지 않은 정보는 추측하지 말고 note에 "확인 필요"라고 적습니다.',
      '- 하루 일정은 무리 없는 이동 시간으로 짜고, 식사·카페도 시간에 맞춰 넣습니다.',
      '- 전화번호, 예약번호, 이메일, 여권번호는 쓰지 않습니다.',
      '- 답은 설명 없이 아래 형식의 JSON 하나만 코드 블록으로 줍니다.','','[JSON 형식]',SCHEMA];
    return L.join('\n');
  }
  function copy(text,ok){
    var done=function(){window.TPNotify&&window.TPNotify(ok);};
    if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(text).then(done,function(){fallback();});}else fallback();
    function fallback(){var t=document.createElement('textarea');t.value=text;t.style.cssText='position:fixed;opacity:0';document.body.appendChild(t);t.select();try{document.execCommand('copy');done();}catch(_){window.TPNotify&&window.TPNotify('복사하지 못했어요. 글을 직접 선택해 복사해 주세요.');}t.remove();}
  }
  var out=$('.ai-prompt');
  function show(){out.value=prompt();}
  root.addEventListener('input',show);show();
  var AI={gpt:'https://chatgpt.com/',claude:'https://claude.ai/new'};
  root.addEventListener('click',function(ev){
    var b=ev.target.closest('[data-ai]');if(!b)return;
    var act=b.dataset.ai;
    if(act==='gpt'||act==='claude'){copy(prompt(),'질문글을 복사했어요. 열린 창에 붙여 넣으세요.');window.open(AI[act],'_blank','noopener');}
    else if(act==='copy')copy(prompt(),'질문글을 복사했어요.');
    else if(act==='check')check();
    else if(act==='download'&&root._draft){var u=URL.createObjectURL(new Blob([JSON.stringify(root._draft,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=u;a.download='trip-draft.json';a.click();setTimeout(function(){URL.revokeObjectURL(u);},1000);}
    else if(act==='ask'&&root._draft){copy('이 여행 초안을 새 여행으로 추가해 줘. trips/ 폴더에 만들고 check_trip으로 점검한 뒤 PR로 올려 줘.\n\n'+JSON.stringify(root._draft),'요청 문구를 복사했어요. Claude 대화에 붙여 넣으면 사이트에 추가해 드려요.');}
  });
  function extract(t){var m=t.match(/```(?:json)?\s*([\s\S]*?)```/i);if(m)t=m[1];var a=t.indexOf('{'),z=t.lastIndexOf('}');return a>=0&&z>a?t.slice(a,z+1):t;}
  function isDate(s){return /^\d{4}-\d{2}-\d{2}$/.test(s||'')&&!isNaN(Date.parse(s));}
  function check(){
    var box=$('.ai-result'),btns=$('.ai-after');root._draft=null;btns.hidden=true;box.className='ai-result';
    var raw=$('.ai-paste').value;if(!raw.trim()){box.textContent='AI의 답을 먼저 붙여 넣어 주세요.';box.classList.add('bad');return;}
    var d,errs=[];
    try{d=JSON.parse(extract(raw));}catch(_){box.textContent='JSON으로 읽지 못했어요. 코드 블록 안의 { } 전체가 붙었는지 확인해 주세요.';box.classList.add('bad');return;}
    if(!d||typeof d!=='object'||Array.isArray(d)){errs.push('가장 바깥이 객체({ })여야 해요.');d={};}
    ['title','city'].forEach(function(k){if(typeof d[k]!=='string'||!d[k].trim())errs.push('"'+k+'"이(가) 비어 있어요.');});
    if(!isDate(d.start)||!isDate(d.end))errs.push('start·end는 YYYY-MM-DD 날짜여야 해요.');
    else if(d.end<d.start)errs.push('end가 start보다 빨라요.');
    if(!Array.isArray(d.days)||!d.days.length)errs.push('days가 비어 있어요.');
    else{
      if(d.days.length>31)errs.push('days가 너무 많아요(31일 이하).');
      d.days.slice(0,31).forEach(function(day,i){
        var n=(i+1)+'일차: ';
        if(!day||!isDate(day.date))errs.push(n+'date가 날짜가 아니에요.');
        else if(isDate(d.start)&&isDate(d.end)&&(day.date<d.start||day.date>d.end))errs.push(n+'날짜가 여행 기간 밖이에요.');
        if(!day||!Array.isArray(day.blocks)||!day.blocks.length){errs.push(n+'blocks가 비어 있어요.');return;}
        day.blocks.forEach(function(bl,j){
          if(!bl||typeof bl.place!=='string'||!bl.place.trim())errs.push(n+(j+1)+'번째 일정에 place가 없어요.');
          if(bl&&!/^\d{1,2}:\d{2}$/.test(bl.time||''))errs.push(n+(j+1)+'번째 일정의 time이 HH:MM이 아니에요.');
        });
      });
    }
    if(/\b0\d{1,2}-?\d{3,4}-?\d{4}\b/.test(raw)||/@[\w.-]+\.\w+/.test(raw))errs.push('전화번호나 이메일처럼 보이는 글이 있어요. 공개 사이트에는 넣지 마세요.');
    if(errs.length){box.classList.add('bad');box.innerHTML='<b>고칠 곳이 '+errs.length+'개 있어요</b><ul></ul>';var ul=box.querySelector('ul');errs.slice(0,8).forEach(function(m){var li=document.createElement('li');li.textContent=m;ul.appendChild(li);});return;}
    root._draft=d;var blocks=d.days.reduce(function(s,x){return s+x.blocks.length;},0),unsure=raw.split('확인 필요').length-1;
    box.classList.add('ok');box.textContent='읽었어요. '+d.title+' · '+d.days.length+'일 · 일정 '+blocks+'개'+(unsure?' · 확인 필요 '+unsure+'곳':'')+'. 아래에서 초안을 내려받거나 Claude에게 추가를 요청하세요.';btns.hidden=false;
  }
})();
