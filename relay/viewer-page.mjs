// Both sides consume the same framed byte stream. Allocate once per frame,
// even when the network splits a large keyframe into hundreds of chunks.
export function packetReader(emit, allocate = n => new Uint8Array(n)) {
 const header = new Uint8Array(5);
 let packet = header, used = 0;
 return chunk => {
  for (let at = 0; at < chunk.length;) {
   const count = Math.min(packet.length - used, chunk.length - at);
   packet.set(chunk.subarray(at, at + count), used);
   used += count; at += count;
   if (used < packet.length) continue;
   if (packet === header) {
    const length = new DataView(header.buffer).getUint32(0);
    if (length > 16000000) throw new RangeError('Oversized stream packet');
    packet = allocate(length + 5);
    packet.set(header);
    if (length) continue;
   }
   const ready = packet;
   packet = header; used = 0;
   emit(ready);
  }
 };
}

export function viewerPage(s) {
  const who = s ? `${s.info.user}@${s.info.host}` : '';
  const android = s && /android/i.test(s.info?.os || '') ? 1 : 0;
  const esc = (x) => x.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return `<!doctype html><html lang=en><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><meta name=color-scheme content=dark><link rel=icon type=image/svg+xml href=/logo.svg><title>Remote screen ${esc(who)}</title>
<style>
:root{--bg:#0e1115;--panel:#161b21;--panel2:#202730;--line:#303944;--line2:#4f8271;--g:#57e69c;--fg:#edf3f7;--mut:#abb8c7;--warn:#ffd166;--hot:#ff927e;--st:var(--g);--kb:0px}
*{box-sizing:border-box}
html,body{margin:0;height:100%;background:var(--bg);color:var(--fg);font:13px/1.5 "Segoe UI",system-ui,sans-serif}
body{display:grid;grid-template-rows:auto auto minmax(0,1fr);padding-bottom:var(--kb)}
button,select,input{font:inherit;color:var(--fg);background:var(--panel2);border:1px solid var(--line);border-radius:5px;padding:.3rem .65rem}
button{cursor:pointer;transition:border-color .15s,box-shadow .15s}button:hover{border-color:var(--line2);box-shadow:0 0 12px rgba(56,255,122,.15)}
button:focus-visible,select:focus-visible,input:focus-visible{outline:2px solid var(--g);outline-offset:1px}
#top{height:44px;display:flex;align-items:center;gap:.7rem;padding:0 .9rem;border-bottom:1px solid var(--line);background:linear-gradient(180deg,var(--panel2),var(--panel))}
#dot{width:9px;height:9px;border-radius:50%;background:var(--mut);flex:none}#dot.on{background:var(--g);box-shadow:0 0 10px var(--g)}#dot.bad{background:var(--hot);box-shadow:0 0 10px var(--hot)}
#st{color:var(--g);white-space:nowrap}#who{color:var(--mut);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1;min-width:0}
#ctl{color:#00150a;background:var(--g);border-color:var(--g);font-weight:600}#ctl.on{background:var(--warn);border-color:var(--warn)}.appearance-icon{min-width:36px;min-height:34px;font-size:16px}.appearance-icon[aria-pressed=true]{color:var(--g);border-color:var(--line2)}
#main{display:grid;grid-template-columns:minmax(0,1fr) 300px;height:calc(100% - 44px - var(--kb))}
#scr{position:relative;display:flex;align-items:center;justify-content:center;min-width:0;min-height:0;padding:14px}
#frame{position:relative;max-width:100%;max-height:100%;display:flex}
#cv{max-width:100%;max-height:100cqh;background:#000;display:block;box-shadow:0 0 0 1px var(--line)}
#cv{transition:none}#cv.pan{cursor:grab}#zr{padding:.3rem .55rem}#cv.ctl{cursor:crosshair;box-shadow:0 0 0 2px var(--warn),0 0 30px rgba(255,209,102,.18)}
#cv:focus-visible{outline:2px solid var(--fg);outline-offset:4px}
#tag{position:absolute;left:14px;top:12px;color:var(--warn);background:rgba(2,10,6,.85);border:1px solid var(--warn);border-radius:4px;padding:.1rem .5rem;display:none}
#side{border-left:1px solid var(--line);background:var(--panel);display:flex;flex-direction:column;min-height:0}
#side h2{margin:0;padding:.65rem .9rem .35rem;font-size:12px;font-weight:600;color:var(--mut)}
#note{margin:0 .9rem .6rem;padding:.55rem .7rem;border-left:2px solid var(--st);background:rgba(56,255,122,.04);color:var(--fg);min-height:2.4em;transition:border-color .6s}
#note:empty:before{content:attr(data-empty);color:var(--mut)}
#plan{list-style:none;margin:0;padding:0 .9rem .7rem;counter-reset:s}
#plan li{counter-increment:s;position:relative;padding:.28rem 0 .28rem 2rem;color:var(--mut)}
#plan li:before{content:counter(s);position:absolute;left:0;top:.3rem;width:1.35rem;height:1.35rem;border:1px solid var(--c,var(--line2));border-radius:50%;display:grid;place-items:center;font-size:11px;color:var(--c,var(--g))}
#plan li.done{color:var(--mut);text-decoration:line-through;text-decoration-color:rgba(127,174,143,.5)}#plan li.done:before{content:"\\2713"}
#plan li.cur{color:var(--fg)}#plan li.cur:before{background:var(--c,var(--g));color:#00150a;box-shadow:0 0 12px var(--c,var(--g))}
#plan:empty{display:none}
#sys{border-top:1px solid var(--line);padding:0 .9rem .5rem}#sys[hidden]{display:none}
.bar{height:6px;border-radius:3px;background:#0b2415;overflow:hidden;margin:.15rem 0 .4rem}.bar i{display:block;height:100%;background:var(--g);transition:width .5s}.bar i.hot{background:var(--hot)}
#sg{display:flex;justify-content:space-between;color:var(--mut);font-size:12px}#sg b{color:var(--fg);font-weight:500}
#sp{font-size:12px;max-height:30vh;overflow:auto}#sp div{display:grid;grid-template-columns:3.4rem 4.6rem 1fr auto;gap:.4rem;padding:1px 0;align-items:center}#sp div:hover{background:rgba(56,255,122,.06)}
#sp span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#sp .w{color:var(--hot)}#sp .x{padding:0 .4rem;border-color:var(--line);color:var(--mut)}#sp .x:hover{color:var(--hot);border-color:var(--hot)}
#mons{display:flex;gap:.3rem;align-items:center}#mons button{padding:.15rem .4rem;line-height:1.1;font-size:11px;display:flex;flex-direction:column;align-items:center;gap:1px}
#mons button.on{border-color:var(--g);box-shadow:0 0 10px rgba(56,255,122,.25);color:var(--g)}#mons button u{display:block;border:1px solid currentColor;text-decoration:none;opacity:.8}
#files{border-top:1px solid var(--line);padding:0 .9rem .6rem}#files[hidden]{display:none}
#fbar{display:flex;gap:.35rem;margin-bottom:.35rem}#fbar input{flex:1;min-width:0;padding:.2rem .45rem;font-size:12px}#fbar button{padding:.2rem .55rem}
#fl{max-height:34vh;overflow:auto;font-size:12px}#fl div{display:flex;gap:.6rem;padding:2px .3rem;border-radius:3px;cursor:pointer;white-space:nowrap}#fl div:hover{background:rgba(56,255,122,.08)}
#fl b{font-weight:500;color:var(--g);overflow:hidden;text-overflow:ellipsis;flex:1}#fl span{flex:1;overflow:hidden;text-overflow:ellipsis}#fl i{font-style:normal;color:var(--mut)}
#fmsg{color:var(--mut);font-size:12px;padding-top:.3rem}body.drop #files{outline:2px dashed var(--warn);outline-offset:-2px}
#log{flex:1;overflow:auto;border-top:1px solid var(--line);padding:.5rem .9rem;font-size:12px}
#log div{padding:1px 0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}#log b{color:var(--g);font-weight:500}#log i{color:#3f6b50;font-style:normal}#log div:before{content:"$ ";color:#3f6b50}
#kb{position:fixed;left:0;right:0;bottom:0;display:none;gap:.35rem;padding:.5rem .7rem;background:var(--panel2);border-top:1px solid var(--warn);align-items:center;flex-wrap:wrap}
#kb label{color:var(--warn)}#kb input{flex:1;min-width:10rem;background:#010603;border-color:var(--line2)}
#top,#tools{display:flex;align-items:center;padding:8px 14px;gap:8px;height:auto;min-width:0;background:var(--panel);border-bottom:1px solid var(--line)}
#top{flex-wrap:wrap}#tools{background:#12171d}
#st{white-space:normal;overflow-wrap:anywhere}#dot.bad+#st,#disc,#health{color:var(--hot)}
#who{color:var(--fg);font-weight:600}button,select{min-height:32px;border-radius:7px;white-space:nowrap}
#mons{overflow:auto;flex:1;min-width:0;gap:6px}
#mons button{flex-direction:row;gap:8px;padding:5px 10px;font-size:12px;color:var(--mut);background:transparent}
#mons button.on,#details[aria-expanded=true]{background:#15352b;color:var(--g);border-color:#326950;box-shadow:none}
#mons button u{border-radius:2px}#mons button:first-child>u{border:0}
#main{height:auto;min-height:0;grid-template-columns:minmax(0,1fr) 316px}
#main.fold{grid-template-columns:1fr}#main.fold #side{display:none}
#scr{container-type:size;overflow:hidden;padding:10px;background:#090c10}
#side{overflow:auto;min-width:0}#side>*{flex-shrink:0}
#side h2{color:var(--fg);font-size:13px;padding-top:14px}
#stats{display:grid;grid-template-columns:1fr 1fr;gap:8px 12px;padding:0 14px 14px;border-bottom:1px solid var(--line);font-variant-numeric:tabular-nums}
#stats span{color:var(--mut);font-size:12px}#stats strong{display:block;color:var(--fg);font-size:15px;font-weight:600}
#stats span:first-child strong{color:var(--g)}
#health{padding:0 14px;overflow-wrap:anywhere}
#log{min-height:86px}#log i{color:var(--mut)}#log div:before{content:none}
#note{overflow-wrap:anywhere}#sp div{grid-template-columns:44px 54px 1fr auto}
@media(max-width:850px){
 #main{position:relative;grid-template-columns:1fr}
 #side{position:absolute;inset:0 0 0 auto;width:min(316px,95vw);z-index:2;box-shadow:-10px 0 32px #0005}
 #who{display:none}#st{margin-right:auto}#tools,#top{padding:6px;gap:5px}
 button,select{padding:4px 7px;font-size:12px}#scr{padding:3px}
 #tools{flex-wrap:wrap}#mons{flex-basis:100%}#mons button{padding:5px 7px}#mons button:not(:first-child) u{display:none}
}
@media(prefers-reduced-motion:reduce){*{transition:none!important}}
</style>
<div id=top><span id=dot></span><span id=st>…</span><span id=who>${esc(who)}</span>

<button id=zr title="Reset zoom" style="display:none">Fit</button><button id=fs title="Full screen">⛶</button><button id=ctl hidden></button><button id=disc></button></div>
<div id=tools><div id=mons></div><select id=quality aria-label="Video codec"><option value=auto>Auto</option><option value=jpeg>JPEG</option></select><button id=details aria-controls=side></button></div>
<div id=main><div id=scr><div id=frame><i></i><canvas id=cv tabindex=0 aria-label="Remote screen" width=16 height=9></canvas></div><div id=tag></div></div>
<aside id=side><h2 id=streamTitle></h2><div id=health role=status></div><div id=stats></div><h2 id=hNote></h2><div id=note></div><h2 id=hPlan hidden></h2><ol id=plan></ol>
<section id=sys hidden><h2 id=hSys style="padding-left:0"></h2><div id=sg></div><div class=bar><i id=bc></i></div><div class=bar><i id=bm></i></div><div id=sp></div></section>
<h2 id=activity></h2><div id=log></div></aside></div>
<div id=kb><label for=txt>$</label><input id=txt autocomplete=off><button id=send></button><button data-k=enter>Enter</button><button data-k=backspace>&#9003;</button><button data-k=tab>Tab</button><button data-k=esc>Esc</button><button data-k=left>&larr;</button><button data-k=up>&uarr;</button><button data-k=down>&darr;</button><button data-k=right>&rarr;</button>${android ? '<button data-k=back>Back</button><button data-k=home>Home</button><button data-k=recents>Recents</button>' : ''}</div>
<script>
${packetReader}
const ru=(navigator.language||'').startsWith('ru'),L=ru?{live:'в эфире',wait:'жду кадр…',recover:'восстанавливаю трансляцию…',expired:'доступ завершён · откройте новую ссылку просмотра',end:'сеанс завершён',off:'устройство не на связи',paused:'пауза на устройстве',take:'Управлять самому',give:'Вернуть агенту',tag:'управляете вы, агент ждёт',send:'Ввести',ph:'текст: Enter — ввести и нажать Enter',note:'Сообщение агента',noNote:'Пока нет сообщений',plan:'План',over:'вы управляете'}:{live:'live',wait:'waiting for a frame…',recover:'reconnecting the stream…',expired:'access ended · open a new viewer link',end:'session ended',off:'device offline',paused:'paused on the device',take:'Take control',give:'Give back to the helper',tag:'you are driving, the helper waits',send:'Type',ph:'text: Enter types it and presses Enter',note:'What the helper is doing',noNote:'nothing from the helper yet',plan:'Plan',over:'you are driving'};
const $=id=>document.getElementById(id),dot=$('dot'),st=$('st'),cv=$('cv'),g=cv.getContext('2d'),log=$('log'),kb=$('kb'),txt=$('txt');
$('hNote').textContent=L.note;$('note').dataset.empty=L.noNote;$('hPlan').textContent=L.plan;
const base=location.pathname.split('/').slice(0,3).join('/');   // /v/<token>: the link has no trailing slash, so a relative URL would resolve to /v/frame
const CTL=(location.hash.match(/c=([0-9a-f]+)/)||[])[1]||'';   // the control secret lives in the #fragment: it never reaches a server log
let ended=false,control=false,meta={ox:0,oy:0,sc:1},seq=0,shown=0,mon='',monitorEpoch=0,snapshotHash='';

const viewerClient=Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join(''),viewerAbort=new AbortController(),nativeFetch=window.fetch.bind(window);
window.fetch=(input,init={})=>{const u=new URL(typeof input==='string'?input:input.url,location.href);if(u.origin===location.origin&&u.pathname.startsWith(base+'/')){if(gone)return Promise.reject(new DOMException('Viewer disconnected','AbortError'));const headers=new Headers(init.headers||{});headers.set('x-viewer-client',viewerClient);init={...init,headers,signal:init.signal||viewerAbort.signal}}return nativeFetch(input,init)};
function status(t,cls){st.textContent=gone?(ru?'отключено':'disconnected'):t;dot.className=gone?'':cls||''}
function accessEnded(r){
 if(![403,404,410].includes(r.status))return false;
 disconnectViewer(true,r.status===410?L.end:L.expired);
 return true;
}
async function fetchFrame(my,phase){
 const epoch=monitorEpoch,request=new AbortController();
 const stop=()=>request.abort();
 phase.addEventListener('abort',stop,{once:true});
 const timeout=setTimeout(stop,4000);
 let bmp;
 try{const r=await fetch(base+'/frame?mon='+mon+'&prev='+encodeURIComponent(snapshotHash),{signal:request.signal});
 if(ended||request.signal.aborted||epoch!==monitorEpoch||accessEnded(r))return;
 if(r.status===204){status(L.live,'on');await new Promise(x=>setTimeout(x,250));return}
 if(r.ok){const b=await r.blob();bmp=await new Promise((resolve,reject)=>{
   const aborted=()=>reject(new DOMException('Snapshot cancelled','AbortError'));
   if(request.signal.aborted){aborted();return}
   request.signal.addEventListener('abort',aborted,{once:true});
   createImageBitmap(b).then(image=>{if(request.signal.aborted)image.close();else resolve(image)},reject)
    .finally(()=>request.signal.removeEventListener('abort',aborted));
  });
  if(!ended&&!request.signal.aborted&&epoch===monitorEpoch&&my>shown){shown=my;if(cv.width!==bmp.width||cv.height!==bmp.height){cv.width=bmp.width;cv.height=bmp.height}g.drawImage(bmp,0,0);
   snapshotHash=r.headers.get('x-frame-hash')||'';
   meta={ox:+r.headers.get('x-ox')||0,oy:+r.headers.get('x-oy')||0,sc:+r.headers.get('x-sc')||1};bytes+=b.size;painted('JPEG · HTTP');status(L.live,'on')}
 }
 else{let m='';try{m=(await r.json()).error||''}catch(_){}status(/offline|away|reboot/i.test(m)?L.off:/PAUSED/.test(m)?L.paused:L.wait,'bad');await new Promise(x=>setTimeout(x,1200))}}
 catch(e){if(!ended&&!phase.aborted){status(L.recover,'bad');await sleep(500)}}
 finally{bmp?.close();clearTimeout(timeout);phase.removeEventListener('abort',stop)}
}
async function lane(gap,phase){while(!ended&&!phase.aborted){await fetchFrame(++seq,phase);if(!phase.aborted)await sleep(gap)}}
// the live stream: one long download of frames (full pictures, changed tiles, or H.264 video); pictures one by one only if the agent cannot stream
let gone=false,abort=null,noLive=false,frames=0,bytes=0,dec=null,chain=Promise.resolve(),renderPending=0,renderEpoch=0,waitFull=false;
let paintedAt=0,paintSerial=0,displayCodec='',streamConflict=false;
function resetPictures(){
 renderEpoch++;
 chain=Promise.resolve();
 renderPending=0;
 waitFull=true;
}
function queuePicture(draw,full){
 if(waitFull&&!full)return;
 if(renderPending>=3){resetPictures();if(abort)abort.abort();return}
 if(full)waitFull=false;
 const epoch=renderEpoch;renderPending++;
 chain=chain.then(async()=>{if(!ended&&epoch===renderEpoch)await draw(()=>!ended&&epoch===renderEpoch)}).catch(()=>{}).finally(()=>{if(epoch===renderEpoch)renderPending--});
}
const sleep=ms=>new Promise(x=>setTimeout(x,ms)),td=new TextDecoder();
document.documentElement.lang=ru?'ru':'en';
$('streamTitle').textContent=ru?'Трансляция':'Stream';
$('activity').textContent=ru?'Журнал':'Activity';
$('fs').title=ru?'На весь экран':'Full screen';
$('quality').options[0].textContent=ru?'Авто':'Auto';
$('quality').title=ru?'Авто — H.264 при поддержке браузером. JPEG — для статичного экрана.':'Auto prefers H.264. JPEG suits static screens.';
$('quality').onchange=()=>{window.jpegOnly=$('quality').value==='jpeg';restartStream()};
$('details').textContent=ru?'Статистика':'Statistics';
function fold(closed){$('main').classList.toggle('fold',closed);$('details').setAttribute('aria-expanded',String(!closed))}
const compact=matchMedia('(max-width:850px)');
fold(compact.matches);
compact.addEventListener('change',e=>fold(e.matches));
$('details').onclick=()=>fold(!$('main').classList.contains('fold'));
const metrics={};
for(const [id,en,label] of [['fps','Displayed','Отрисовка'],['rate','Bitrate','Битрейт'],['res','Frame','Кадр'],['format','Codec','Кодек'],['capture','Capture','Захват'],['sent','Sent','Отправка'],['rtt','Relay RTT','Отклик реле'],['viewers','Viewers','Зрителей']]){
 const cell=document.createElement('span'),value=document.createElement('strong');
 cell.textContent=ru?label:en;value.textContent='—';cell.append(value);$('stats').append(cell);metrics[id]=value;
}
let sampleAt=performance.now(),qualityAt=0,deviceWarning='';
window.updateQuality=q=>{
 qualityAt=performance.now();
 metrics.capture.textContent=q.capture_fps.toFixed(1)+' fps';
 metrics.sent.textContent=q.sent_fps.toFixed(1)+' fps';
};
setInterval(()=>{
 if(ended)return;
 const now=performance.now(),elapsed=Math.max(1,now-sampleAt);
 if(frames)status(deviceWarning||L.live,deviceWarning?'bad':'on');
 metrics.fps.textContent=(1000*frames/elapsed).toFixed(1)+' fps';
 metrics.rate.textContent=(bytes*8/elapsed/1000).toFixed(2)+(ru?' Мбит/с':' Mbps');
 metrics.res.textContent=paintSerial?cv.width+' × '+cv.height:'—';
 metrics.format.textContent=displayCodec||'—';
 if(now-qualityAt>10000)metrics.capture.textContent=metrics.sent.textContent='—';
 sampleAt=now;frames=0;bytes=0;
},1000);
const jpeg=b=>createImageBitmap(new Blob([b],{type:'image/jpeg'}));
function size(w,h){if(cv.width!==w||cv.height!==h){cv.width=w;cv.height=h}}
const fmtB=n=>n>=1073741824?(n/1073741824).toFixed(1)+'G':n>=1048576?Math.round(n/1048576)+'M':Math.round(n/1024)+'K';
function sysPanel(j){$('sys').hidden=false;$('hSys').textContent=ru?'Система':'System';
 $('sg').innerHTML=(j.cpu>=0?'<span>CPU <b>'+j.cpu+'%</b></span>':'')+'<span>RAM <b>'+j.mem+'%</b> ('+fmtB(j.ramTotal-j.ramFree)+' / '+fmtB(j.ramTotal)+')</span>'+(j.x?'':'<span>'+j.n+'</span>');
 const c=$('bc'),m=$('bm');c.parentNode.style.display=j.cpu>=0?'':'none';c.style.width=Math.max(0,j.cpu)+'%';c.className=j.cpu>85?'hot':'';m.style.width=j.mem+'%';m.className=j.mem>90?'hot':'';
 const sp=$('sp');sp.textContent='';if(j.x){const d=document.createElement('div');d.style.display='block';d.style.color='var(--mut)';d.textContent=j.x;sp.append(d)}
 for(const r of j.p){const d=document.createElement('div'),a=document.createElement('span'),b=document.createElement('span'),n=document.createElement('span');
  a.textContent=r[2]<0?'':r[2].toFixed(1)+'%';b.textContent=r[3]>0?fmtB(r[3]):'';n.textContent=r[1]+(r[4]?'  ['+r[4]+']':'');n.title=r[5]||'';if(r[6]==='!')n.className='w',n.textContent='! '+n.textContent;
  d.append(a,b,n);
  if(CTL&&r[0]>4){const x=document.createElement('button');x.className='x';x.textContent='\u00d7';x.title=ru?'завершить процесс':'end process';
   x.onclick=async()=>{if(!confirm((ru?'Завершить ':'End ')+r[1]+' (pid '+r[0]+')?'))return;x.disabled=true;
    try{const q=await fetch(base+'/kill',{method:'POST',headers:{'content-type':'application/json','x-ctl':CTL},body:JSON.stringify({pid:r[0]})});if(!q.ok)throw 0;d.style.opacity=.3}catch(e){x.disabled=false}};d.append(x)}
  else d.append(document.createElement('span'));
  sp.append(d)}}
let mapKey='';
function monMap(ms,cur){const k=JSON.stringify(ms)+cur;if(k===mapKey)return;mapKey=k;const box=$('mons');box.textContent='';
 const mk=(v,label,el)=>{const b=document.createElement('button');b.className=String(v)===String(cur)?'on':'';b.title=label+' · '+(v+1);b.setAttribute('aria-pressed',String(!!b.className));b.append(el);const t=document.createElement('span');t.textContent=label;b.append(t);b.onclick=()=>pick(v);box.append(b);if(b.className)box.scrollLeft=Math.max(0,b.offsetLeft+b.offsetWidth-box.clientWidth)};
 const minx=Math.min(...ms.map(x=>x[0])),miny=Math.min(...ms.map(x=>x[1])),W=Math.max(...ms.map(x=>x[0]+x[2]))-minx,H=Math.max(...ms.map(x=>x[1]+x[3]))-miny,s=34/Math.max(W,H*1.6);
 const all=document.createElement('u');all.style.cssText='position:relative;width:'+Math.round(W*s)+'px;height:'+Math.round(H*s)+'px';
 ms.forEach(x=>{const u=document.createElement('u');u.style.cssText='position:absolute;left:'+Math.round((x[0]-minx)*s)+'px;top:'+Math.round((x[1]-miny)*s)+'px;width:'+Math.max(4,Math.round(x[2]*s))+'px;height:'+Math.max(4,Math.round(x[3]*s))+'px';all.append(u)});
 mk(-1,ru?'Все':'All',all);
 ms.forEach((x,i)=>{const u=document.createElement('u');u.style.cssText='width:'+Math.max(10,Math.round(x[2]*s*1.6))+'px;height:'+Math.max(7,Math.round(x[3]*s*1.6))+'px';mk(i,(i+1)+' '+x[2]+'\u00d7'+x[3]+(x[4]?'\u2605':''),u)})}
function restartStream(){
 monitorEpoch++;snapshotHash='';frames=bytes=0;sampleAt=performance.now();
 noLive=false;noVideo=false;resetPictures();
 if(abort)abort.abort();
 status(L.wait,'');
}
function pick(v){
 const next=v<0?'':String(v);if(next===mon)return;
 mon=next;zoom=1;tx=ty=0;applyZoom();
 restartStream();
}
addEventListener('keydown',e=>{if(e.target&&/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)||e.ctrlKey||e.metaKey||e.altKey||(control&&e.target===cv))return;if(!/^[0-9]$/.test(e.key))return;
 const n=+e.key,ms=window.__mons||[];if(n===0)pick(-1);else if(n<=ms.length)pick(n-1)});
function painted(codec){paintedAt=performance.now();paintSerial++;frames++;displayCodec=codec}
function streamStall(now,started,lastData,firstPaint,lastPaint,continuous,hidden,relayUnavailable=false) {
 if(!firstPaint)return now-started>=7000?(lastData===started?'no-packets':'initial-frame'):'';
 if(now-lastData>=22000||(relayUnavailable&&now-lastData>=7000))return 'no-packets';
 if(continuous&&!hidden&&now-lastPaint>=7000)return now-lastData>=7000?'no-packets':'no-video-frame';
 if(!hidden&&now-lastPaint>=40000)return 'no-refresh';
 return '';
}
function handle(ty,p){if(ended)return;const dv=new DataView(p.buffer,p.byteOffset,p.byteLength);
 if(ty==='S'){try{sysPanel(JSON.parse(td.decode(p)))}catch(_){}return}
 if(ty==='Q'&&p.length<=2048){try{
  const q=JSON.parse(td.decode(p)),numeric=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
  if([q.capture_fps,q.sent_fps,q.capture_ms,q.prepare_ms,q.encode_write_ms].every(numeric)){
   window.updateQuality?.(q);
   st.title=(ru?'Захват':'Capture')+' '+q.capture_fps.toFixed(1)+' fps · '+(ru?'отправлено':'sent')+' '+q.sent_fps.toFixed(1)+' fps · '+q.capture_ms.toFixed(1)+' / '+q.prepare_ms.toFixed(1)+' / '+q.encode_write_ms.toFixed(1)+' ms';
  }
 }catch(_){}return}
 if(ty==='K'){try{if(dec)dec.close()}catch(_){}dec=null;const n=dv.getUint16(0),m=JSON.parse(td.decode(p.subarray(2,2+n))),img=p.subarray(2+n);
  if(m.mons){window.__mons=m.mons;monMap(m.mons,m.mon)}
  queuePicture(async valid=>{const b=await jpeg(img);try{if(valid()){size(m.w||b.width,m.h||b.height);meta={ox:m.ox,oy:m.oy,sc:m.sc};g.drawImage(b,0,0);painted('JPEG')}}finally{b.close()}},true)}
 else if(ty==='T'){const c=dv.getUint16(0),parts=[];let o=2;
  for(let i=0;i<c;i++){const n=dv.getUint32(o+4);parts.push([dv.getUint16(o),dv.getUint16(o+2),p.subarray(o+8,o+8+n)]);o+=8+n}
  queuePicture(async valid=>{const bs=await Promise.allSettled(parts.map(q=>jpeg(q[2])));const complete=bs.every(x=>x.status==='fulfilled');bs.forEach((x,i)=>{if(x.status==='fulfilled'){if(valid()&&complete)g.drawImage(x.value,parts[i][0],parts[i][1]);x.value.close()}});if(valid()&&complete)painted('JPEG');else if(!complete){waitFull=true;if(abort)abort.abort()}},false)}
 else if(ty==='C'){const n=dv.getUint16(0),m=JSON.parse(td.decode(p.subarray(2,2+n)));meta={ox:m.ox,oy:m.oy,sc:m.sc};
  resetPictures();
  if(m.mons){window.__mons=m.mons;monMap(m.mons,m.mon)}
  if(!('VideoDecoder' in window)){noLive=true;if(abort)abort.abort();return}   // no WebCodecs in this browser: pictures instead
  try{if(dec)dec.close()}catch(_){}
  const current=new VideoDecoder({output:f=>{try{if(!ended&&dec===current){size(f.displayWidth,f.displayHeight);g.drawImage(f,0,0);painted('H.264')}}finally{f.close()}},error:()=>{if(dec===current){dec=null;noVideo=true;if(abort)abort.abort()}}});
  dec=current;videoWaitKey=true;try{dec.configure({codec:m.codec,optimizeForLatency:true})}catch(_){try{current.close()}catch(_){}dec=null;noVideo=true;if(abort)abort.abort()}}
 else if(ty==='V'&&dec&&dec.state==='configured'){
  const key=!!(p[0]&1);if(dec.decodeQueueSize>3){videoWaitKey=true;if(abort)abort.abort();return}if(videoWaitKey&&!key)return;if(key)videoWaitKey=false;
  try{dec.decode(new EncodedVideoChunk({type:key?'key':'delta',timestamp:Math.round(performance.now()*1000),data:p.subarray(1)}))}catch(_){noVideo=true;if(abort)abort.abort()}}}
let noVideo=false,videoWaitKey=true;
async function live(){
 streamConflict=false;
 const my=new AbortController();abort=my;
 const first=paintSerial,started=performance.now(),requestedVideo=!window.jpegOnly&&!noVideo&&'VideoDecoder' in window;
 let lastData=started,stall='';
 const watchdog=setInterval(()=>{
   stall=streamStall(performance.now(),started,lastData,paintSerial>first,paintedAt,dec?.state==='configured'||renderPending>0,document.hidden,window.relayUnavailable);
   if(stall)my.abort();
 },1000);
 try{const r=await fetch(base+'/live?codec='+(requestedVideo?'h264':'jpeg')+(mon?'&mon='+mon:''),{signal:my.signal});
  if(accessEnded(r))return true;
  if(r.status===409){const refusal=await r.json().catch(()=>({}));streamConflict=refusal.error==='stream-conflict'}
  if(!r.ok||!r.body)return false;
  const rd=r.body.getReader(),feed=packetReader(packet=>{
   if(my.signal.aborted)return;
   const ty=String.fromCharCode(packet[4]);
   if(ty!=='P')lastData=performance.now();
   handle(ty,packet.subarray(5));
  });
  for(;;){const x=await rd.read();if(x.done||my.signal.aborted)break;bytes+=x.value.length;feed(x.value)}
 }catch(e){}finally{
   clearInterval(watchdog);
   my.abort();
   resetPictures();
   try{if(dec)dec.close()}catch(_){}dec=null;
 }
 if(stall&&requestedVideo&&stall!=='no-packets')noVideo=true;
 return paintSerial>first&&!stall;
}
(async()=>{while(!ended){
 if(noLive){
  snapshotHash='';
  const phase=new AbortController();abort=phase;
  const stop=setTimeout(()=>phase.abort(),5000);
  try{await Promise.all(streamConflict?[lane(200,phase.signal)]:[lane(10,phase.signal),lane(10,phase.signal)])}
  finally{clearTimeout(stop);phase.abort();noLive=false}
  continue
 } // retry video after startup, reconnect or an older agent's update
 const hadVideoFallback=noVideo,epoch=monitorEpoch,before=paintSerial;
 const ok=await live();if(ended)break;
 if(epoch!==monitorEpoch)continue;
 if(!ok&&noVideo===hadVideoFallback&&paintSerial===before)noLive=true;
 if(!gone){status(L.recover,'bad');await sleep(200)}
 }})();
addEventListener('online',()=>{if(!ended)restartStream()});
document.addEventListener('visibilitychange',()=>{
 if(!ended&&!document.hidden&&performance.now()-paintedAt>7000)restartStream();
});
const esc=x=>String(x||'').replace(/&/g,'&amp;').replace(/</g,'&lt;');
let viewerGeneration;
async function readViewerInfo(path){
 const request=new AbortController();
 const stop=()=>request.abort();
 viewerAbort.signal.addEventListener('abort',stop,{once:true});
 const timeout=setTimeout(stop,4000);
 try{const r=await fetch(base+path,{priority:'low',signal:request.signal});return accessEnded(r)||!r.ok?null:await r.json()}
 finally{clearTimeout(timeout);viewerAbort.signal.removeEventListener('abort',stop)}
}
async function info(){while(!ended){try{
 const started=performance.now(),pendingLog=readViewerInfo('/log').catch(()=>null);
 const s=await readViewerInfo('/state').catch(()=>null);
 if(ended)break;
 window.relayUnavailable=!s;
 if(!s&&performance.now()-paintedAt>=4000)status(L.recover,'bad');
 metrics.rtt.textContent=s?Math.round(performance.now()-started)+' ms':'—';
 metrics.viewers.textContent=s?.stream?.viewers??'—';
 $('health').textContent=!s?(ru?'Нет ответа от реле':'Relay unavailable'):s.stuck_s?(ru?'Агент не запрашивал команды, с — ':'No command poll for (s) ')+s.stuck_s:'';
 if(s){
  const native= !s.realtime_capable || s.live_realtime;
  if(viewerGeneration&&s.generation!==viewerGeneration){
   window.ViewerInput?.setOnline(false);
   restartStream();
  }
  viewerGeneration=s.generation;
  window.ViewerInput?.setPointer(!!s.live_pointer && native);window.ViewerInput?.setKeyboard(!!s.live_keyboard && native);window.ViewerInput?.setRealtime(!!s.live_realtime);window.ViewerInput?.setLook(s.look||{});window.ViewerInput?.setOnline(!!s.online && !s.paused);
  $('note').textContent=s.note||'';const c=s.color||'#38ff7a';document.documentElement.style.setProperty('--st',c);
  const p=s.plan;$('hPlan').hidden=!p;$('plan').innerHTML=p?p.stages.map((x,i)=>'<li style="--c:'+esc(x.color||c)+'" class="'+(i===p.current?'cur':(p.done||[]).includes(i)||i<p.current?'done':'')+'">'+esc(x.title)+'</li>').join(''):'';
  deviceWarning=!s.online?L.off:s.paused?L.paused:'';if(deviceWarning)status(deviceWarning,'bad')
 }else window.ViewerInput?.setOnline(false);
 const events=await pendingLog;
 if(ended)break;
 if(events)log.innerHTML=events.reverse().map(e=>'<div><i>'+new Date(e.t).toLocaleTimeString()+'</i> <b>'+esc(e.tool)+'</b> '+esc(e.args)+'</div>').join('');
 }catch(e){}
 await new Promise(x=>setTimeout(x,1500))}}
info();
async function send(path,body){if(gone)return;try{const r=await fetch(base+path,{method:'POST',headers:{'content-type':'application/json','x-ctl':CTL},body:JSON.stringify(body)});if(!r.ok){const j=await r.json().catch(()=>({}));throw new Error(j.error||'HTTP '+r.status)}}catch(e){if(!gone)status(e.message,'bad')}}
function real(ev){const r=cv.getBoundingClientRect();return{x:Math.round(meta.ox+(ev.clientX-r.left)*(cv.width/r.width)*meta.sc),y:Math.round(meta.oy+(ev.clientY-r.top)*(cv.height/r.height)*meta.sc)}}
// zoom into the picture (wheel to zoom toward the cursor, drag to pan when zoomed; the control coordinates stay correct because real() reads the live box)
let zoom=1,tx=0,ty=0;
function applyZoom(){cv.style.transformOrigin='0 0';cv.style.transform=zoom===1?'':'translate('+tx+'px,'+ty+'px) scale('+zoom+')';$('zr').style.display=zoom>1.01?'inline-flex':'none'}
cv.addEventListener('wheel',e=>{if(control&&!(e.ctrlKey||e.metaKey))return;e.preventDefault();const r=cv.getBoundingClientRect();const nz=Math.min(8,Math.max(1,zoom*(e.deltaY<0?1.2:1/1.2)));const lx=(e.clientX-r.left)/zoom,ly=(e.clientY-r.top)/zoom;tx=e.clientX-nz*lx-(r.left-tx);ty=e.clientY-nz*ly-(r.top-ty);zoom=nz;if(zoom===1){tx=0;ty=0}applyZoom()},{passive:false});
cv.addEventListener('dblclick',()=>{zoom=1;tx=0;ty=0;applyZoom()});
let pan=null;
cv.addEventListener('pointerdown',e=>{if(control||zoom<=1)return;pan={x:e.clientX,y:e.clientY,tx,ty};try{cv.setPointerCapture(e.pointerId)}catch(_){}} );
cv.addEventListener('pointermove',e=>{if(!pan)return;tx=pan.tx+(e.clientX-pan.x);ty=pan.ty+(e.clientY-pan.y);applyZoom()});
addEventListener('pointerup',()=>{pan=null});
$('zr').onclick=()=>{zoom=1;tx=0;ty=0;applyZoom()};
// disconnect: stop watching (the stream closes at once; the helper stops filming 15 s after the last viewer leaves); the same button reconnects
function disconnectViewer(final=false,message=L.end){if(gone)return;gone=true;ended=true;control=false;viewerAbort.abort();if(abort)abort.abort();resetPictures();try{if(dec)dec.close()}catch(_){}kb.style.display='none';$('tag').style.display='none';cv.className='';$('ctl').textContent=L.take;$('ctl').className='';document.documentElement.style.setProperty('--kb','0px');g.clearRect(0,0,cv.width,cv.height);if(window.Panels)Panels.suspend();document.querySelectorAll('button,input,select,textarea').forEach(e=>{if(e.id!=='disc'&&e.id!=='fs')e.disabled=true});dispatchEvent(new Event('helper-disconnected'));if(final){st.textContent=message;dot.className='bad';$('disc').disabled=true;return}status('','');$('disc').textContent=ru?'Подключиться':'Reconnect';return nativeFetch(base+'/disconnect',{method:'POST',keepalive:true,headers:{'content-type':'application/json','x-ctl':CTL,'x-viewer-client':viewerClient},body:JSON.stringify({client:viewerClient})}).then(r=>{if(!r.ok)throw new Error('disconnect failed')}).catch(()=>{st.textContent=ru?'отключено локально; сервер недоступен':'disconnected locally; server unavailable'})}
$('disc').textContent=ru?'Остановить просмотр':'Stop watching';$('disc').onclick=()=>{if(gone){location.reload();return}disconnectViewer()};addEventListener('pagehide',()=>disconnectViewer());
</script>
<script src=/assets/viewer-control.js></script><link rel=stylesheet href=/assets/panels.css><script src=/assets/panels.js></script><script>Panels.init({base:base,CTL:CTL,ru:ru})</script>`;
}
