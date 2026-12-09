// Explicit time ranges only. Unknown ranges are never fabricated.
function tpAdjustRange(time,delay){
  const m=String(time||'').match(/^\s*(\d{1,2}):(\d{2})\s*[~–—-]\s*(\d{1,2}):(\d{2})\s*$/);
  if(!m||+m[1]>23||+m[3]>23||+m[2]>59||+m[4]>59)return null;
  const start=+m[1]*60+ +m[2], end=+m[3]*60+ +m[4];
  return [start+delay,end+(end<start?1440:0)+delay];
}
function tpAdjustConflicts(rows,start,delay){
  const ranges=rows.map((r,i)=>tpAdjustRange(r.time,i>=start?delay:0)), pairs=[];
  for(let i=0;i<ranges.length;i++)for(let j=i+1;j<ranges.length;j++){
    const a=ranges[i],b=ranges[j];if(a&&b&&Math.max(a[0],b[0])<Math.min(a[1],b[1]))pairs.push([i,j]);
  }
  return {pairs,unknown:ranges.filter(r=>!r).length};
}
// 운전하는 날: 주차 위치 저장·내 차까지 걷기. (코스 바꾸기·시간 조정은 planner/edit.js 일정 보드로 옮겼다)
(function () {
  'use strict';
  const route = (query, mode) => 'https://www.google.com/maps/dir/?api=1&destination=' +
    encodeURIComponent(query) + '&travelmode=' + encodeURIComponent(mode);
  function element(parent, tag, label) {
    const node = document.createElement(tag);
    node.textContent = label || '';
    parent.appendChild(node);
    return node;
  }
  function read(key) {
    try { return JSON.parse(localStorage.getItem(key)) || {}; } catch { return {}; }
  }
  function save(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* session only */ }
  }
  document.querySelectorAll('.adjust-day').forEach(panel => {
    const key = 'tp-adjust-' + location.pathname + panel.dataset.date;
    if (panel.dataset.drive !== '1') return;
    const parking = panel.querySelector('.adjust-parking'), carKey = key + '-car';
    const pin = element(parking,'button','현재 주차 위치 저장');
    const back = element(parking,'a','내 차까지 걷기');
    back.target='_blank'; back.rel='noopener';
    const clear = element(parking,'button','주차 위치 지우기');
    const status = element(parking,'small');
    status.setAttribute('role','status');
    const show = pos => {
      back.hidden=clear.hidden=!pos;
      if (pos) back.href=route(pos,'walking');
      else back.removeAttribute('href');
    };
    show(read(carKey).pos);
    clear.onclick=() => {save(carKey,{});show(null);status.textContent='주차 위치를 지웠습니다.';};
    pin.onclick=() => {
      if (!navigator.geolocation) {status.textContent='이 브라우저는 위치 확인을 지원하지 않습니다.';return;}
      pin.disabled=true;
      navigator.geolocation.getCurrentPosition(p => {
        const pos=p.coords.latitude+','+p.coords.longitude;
        save(carKey,{pos});show(pos);pin.disabled=false;status.textContent='현재 위치를 기록했습니다.';
      },() => {pin.disabled=false;status.textContent='현재 위치를 확인할 수 없습니다. 위치 권한을 확인하세요.';},
      {enableHighAccuracy:true,timeout:12000});
    };
  });
})();
