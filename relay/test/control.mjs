// Synthetic desktops: exercise real relay/admin/viewer lifecycle without sending
// a single input event or network mutation to the developer's own desktop.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import zlib from 'node:zlib';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createAdmin } from '../admin.mjs';
import WebSocket from 'ws';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'hm-control-'));
const port = 20500 + Math.floor(Math.random() * 1000), base = `http://127.0.0.1:${port}`;
const creds = createAdmin(temp), agents = [], commands = [], sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let stopping = false, server;
function stop() { stopping = true; for (const a of agents) { a.abort.abort(); a.upload?.destroy(); } server?.kill(); }
process.on('exit', stop);
function crc(buf) { let c = 0xffffffff; for (const b of buf) { c ^= b; for(let n=0;n<8;n++)c=(c>>>1)^((c&1)?0xedb88320:0); } return (c^0xffffffff)>>>0; }
function png() {
  const chunk=(type,data)=>{const b=Buffer.concat([Buffer.from(type),data]);const h=Buffer.alloc(4),t=Buffer.alloc(4);h.writeUInt32BE(data.length);t.writeUInt32BE(crc(b));return Buffer.concat([h,b,t]);};
  const w=960,h=540,raw=Buffer.alloc((w*3+1)*h);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const o=y*(w*3+1)+1+x*3;const card=x>80&&x<650&&y>80&&y<420;raw[o]=card?20:5;raw[o+1]=card?45:18;raw[o+2]=card?32:12;}
  const header=Buffer.alloc(13);header.writeUInt32BE(w);header.writeUInt32BE(h,4);header[8]=8;header[9]=2;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',zlib.deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
}
const picture=png();
function frame(type,payload){const h=Buffer.alloc(5);h.writeUInt32BE(payload.length);h[4]=type.charCodeAt(0);return Buffer.concat([h,payload]);}
function startStream(a) {
  if(a.upload)return;
  const req=http.request(base+'/a/stream',{method:'POST',headers:{Authorization:'Bearer '+a.token,'content-type':'application/octet-stream'}},(r)=>r.resume());
  a.upload=req;req.on('error',()=>{});req.on('close',()=>{if(a.upload===req)a.upload=null;clearInterval(timer);});
  const send=()=>{
    if(req.destroyed)return;
    const mon=a.liveMon??-1, ox=mon===1?960:0;
    const meta=Buffer.from(JSON.stringify({w:960,h:540,ox,oy:0,sc:1,mons:[[0,0,960,540,1],[960,0,960,540,1]],mon}));
    const len=Buffer.alloc(2);len.writeUInt16BE(meta.length);
    req.write(frame('K',Buffer.concat([len,meta,picture])));
  };
  const timer=setInterval(send,300);send();
}
async function post(url,body,headers={}) { return fetch(url,{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(body)}); }
async function fakeAgent(host,pointer=0,realtime=0,options={}) {
  const a=await(await post(base+'/a/register',{os:'Windows 11 (synthetic fixture)',host,user:'Test',mode:'auto',persist:true,viewer_pointer:pointer,viewer_keyboard:pointer,viewer_realtime:realtime,...options})).json();
  a.abort=new AbortController();agents.push(a);
  a.inputLines=[];
  if(realtime){const stream=await fetch(base+'/a/input',{headers:{Authorization:'Bearer '+a.token},signal:a.abort.signal});assert.equal(stream.status,200);
    a.inputLoop=(async()=>{let buffer='';try{for await(const chunk of stream.body){buffer+=Buffer.from(chunk).toString();let n;while((n=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,n);buffer=buffer.slice(n+1);if(line)a.inputLines.push(line);}}}catch(e){if(!stopping)throw e;}})();}
  a.loop=(async()=>{while(!stopping){try{
    if(a.pausePolling){await sleep(20);continue;}
    const r=await fetch(base+'/a/poll?w=0',{headers:{Authorization:'Bearer '+a.token},signal:AbortSignal.timeout(5000)});
    if(r.status===204){await sleep(50);continue;}if(!r.ok)break;
    const c=await r.json();commands.push({code:a.code,tool:c.tool,args:c.args,artwork:c.cursor_artwork});
    if(c.tool==='push_file'){
      const command=commands.at(-1), download=await fetch(c.args.url);
      command.disposition=download.headers.get('content-disposition');
      command.content=await download.text();
    }
    if(c.tool==='press_key'&&a.holdPress)await a.holdPress;
    if(c.tool==='set_mode'&&a.holdMode)await a.holdMode;
    if(c.tool==='stream'){if(c.args.on){a.liveMon=c.args.mon;startStream(a);}else{a.upload?.end();a.upload=null;}}
    let data={text:'ok'};
    if(c.tool==='request_access')data={approved:a.approveAccess === true};
    if(c.tool==='set_mode')data={text:c.args.mode};
    if(c.tool==='set_launch_preferences'){
      if(!a.approveLaunch){
        await post(base+'/a/result',{id:c.id,ok:false,error:'local consent declined'},{Authorization:'Bearer '+a.token});
        continue;
      }
      const {startup,quiet,start_in_tray}=c.args;
      data={preferences:{startup,quiet,start_in_tray}};
    }
    if(c.tool==='screenshot'){
      const h=c.args.monitor===1?'fixture-monitor-one':'fixture';
      data=c.args.prev===h?{same:true,h}:{jpeg:picture.toString('base64'),mime:'image/png',h,sc:1,ox:c.args.monitor===1?960:0};
    }
    if(c.tool==='sysdata')data={text:JSON.stringify(c.args.kind==='procs'?{p:[]}:c.args.kind==='adapters'?'Ethernet [Up] if=14 1 Gbit/s; synthetic fixture':{})};
    if(c.tool==='net_check')data={text:JSON.stringify({fixture:true,mode:c.args.mode,routes:[]})};
    if(c.tool==='net_recover')data={text:JSON.stringify(c.args.op==='start'?{job:'1234567890abcdef12345678',status:'worker_running'}:c.args.op==='list'?{jobs:[]}:{id:c.args.job,status:'rolled_back'})};
    if(c.tool==='fetch_file'){
      if(a.requestedFile){
        const upload=()=>fetch(base+'/a/file?name=fixture.bin',{method:'POST',
          headers:{Authorization:'Bearer '+a.token},body:a.requestedFile});
        assert.equal((await upload()).status,200);
        assert.equal((await upload()).status,409,'same request accepted a second file');
      }
      data={text:'http://127.0.0.1:9222/json'};
    }
    const response=await post(base+'/a/result',{id:c.id,ok:true,data},{Authorization:'Bearer '+a.token});
    if(c.tool==='request_access')a.consentAck=(await response.json()).approval_accepted;
  }catch(e){if(!stopping)await sleep(100);}}})();
  return a;
}
try {
  const operatorPointer = Buffer.alloc(32, 7);
  fs.writeFileSync(path.join(temp,'operator-pointer.cur'),operatorPointer);
  server=spawn('node',[path.join(root,'relay/server.js')],{env:{...process.env,PORT:String(port),OPERATOR_KEY:'control-fixture-only',STATE_FILE:path.join(temp,'relay-state.json'),ADMIN_DIR:temp},stdio:'pipe'});
  for(let n=0;n<80;n++){try{if((await fetch(base+'/health')).ok)break;}catch{}await sleep(100);}
  const bootstrap=await fetch(base+'/h'),bytes=new Uint8Array(await bootstrap.arrayBuffer());
  assert.equal(bootstrap.headers.get('cache-control'),'no-store','bootstrap can cache an old agent');
  assert.equal(bytes[0],35,'raw PS bootstrap starts with BOM instead of a comment');
  const first=await fakeAgent('Desk-A',1,0,{cursor_artwork:1}),second=await fakeAgent('Desk-B',0,0,{cursor_artwork:1});
  assert.equal((await fetch(base+'/cursor/operator-pointer.cur')).status,404,'private cursor is accessible without a session');
  assert.equal(first.cursor_artwork,undefined,'registration disclosed the operator cursor');
  const login=await post(base+'/admin/api/login',{user:creds.user,pass:creds.password});assert.equal(login.status,200);
  const cookie=/hm_admin=[0-9a-f]+/.exec(login.headers.get('set-cookie'))[0],csrf=(await login.json()).csrf;
  const H={cookie,'x-csrf':csrf};
  const admin=(name,b)=>b===undefined?fetch(base+'/admin/api/'+name,{headers:{cookie}}):post(base+'/admin/api/'+name,b,H);
  // The admin reflects only acknowledged, per-device launch preferences.
  const originalLaunch={startup:true,quiet:false,start_in_tray:false};
  const desiredLaunch={startup:true,quiet:true,start_in_tray:true};
  const launchAgent=await fakeAgent('Launch-settings',0,0,{mode:'unattended',access_request:1,launch_preferences:originalLaunch});
  const launchRequest={code:launchAgent.code,preferences:desiredLaunch};
  const reportedLaunch=async()=>(await(await admin('sessions')).json()).find(s=>s.code===launchAgent.code).launch_preferences;
  assert.equal((await post(base+'/admin/api/launch-preferences',launchRequest)).status,401);
  assert.equal((await admin('launch-preferences',launchRequest)).status,409);
  assert.deepEqual(await reportedLaunch(),originalLaunch);
  launchAgent.approveLaunch=true;
  assert.equal((await admin('launch-preferences',launchRequest)).status,200);
  assert.deepEqual(await reportedLaunch(),desiredLaunch);
  assert.equal((await post(base+'/a/launch-preferences',originalLaunch,{Authorization:'Bearer '+launchAgent.token})).status,200);
  assert.deepEqual(await reportedLaunch(),originalLaunch);
  await post(base+'/a/bye',{final:true},{Authorization:'Bearer '+launchAgent.token});
  console.log('Admin launch preferences require acknowledgement; local edits synchronize back to the same device PASS');
  assert.deepEqual(await(await admin('settings',{})).json(),{glow:false,sound:false,banner:false,timer:false,cursor:false,animations:false});
  await admin('settings',{glow:true,sound:true,banner:true,timer:true,cursor:true,animations:true});
  let list=await(await admin('sessions')).json();assert.ok(list.every(s=>s.glow&&s.sound&&s.banner&&s.timer&&s.cursor&&s.animations));
  await admin('settings',{banner:false,timer:false,cursor:false,animations:false});
  assert.equal((await post(base+'/a/appearance',{cursor:true})).status,401,'anonymous device changed appearance');
  assert.equal((await post(base+'/a/appearance',{cursor:true},{Authorization:'Bearer '+first.token})).status,200);
  list=await(await admin('sessions')).json();
  assert.equal(list.find(s=>s.code===first.code).cursor,true,'local cursor preference was not shared');
  assert.equal(list.find(s=>s.code===second.code).cursor,false,'local preference changed another device');
  await admin('look',{code:first.code,glow:false});
  list=await(await admin('sessions')).json();assert.equal(list.find(s=>s.code===first.code).glow,false);assert.equal(list.find(s=>s.code===second.code).glow,true);
  await admin('settings',{glow:false});list=await(await admin('sessions')).json();assert.ok(list.every(s=>!s.glow&&s.sound));
  await admin('settings',{sound:false});
  const urls=await(await admin('open',{code:first.code})).json();
  const viewer=urls.watch,ctl=new URL(urls.control).hash.slice(3),client='a'.repeat(32),other='b'.repeat(32);
  const viewerPolicy = (await fetch(viewer)).headers.get('content-security-policy');
  const socketSource = viewer.replace('http:', 'ws:') + '/input-ws';
  assert.equal(viewerPolicy.match(/connect-src ([^;]+);/)[1], "'self' " + socketSource,'viewer policy does not allow its exact socket');
  const CH={'x-ctl':ctl,'x-viewer-client':client};
  assert.equal((await post(viewer+'/look',{note:'  Desktop   diagnosis  '},CH)).status,200);
  assert.equal((await(await fetch(viewer+'/state')).json()).look.note,'Desktop diagnosis');
  assert.equal((await post(viewer+'/look',{glow:true,sound:false,banner:false,timer:false},CH)).status,200);
  const appearance=(await(await fetch(viewer+'/state')).json()).look;
  assert.equal(appearance.glow,true);assert.equal(appearance.banner,false);assert.equal(appearance.timer,false);
  const unaffected=(await(await admin('sessions')).json()).find(s=>s.code===second.code);
  assert.equal(unaffected.glow,false,'appearance changed another person');
  assert.equal((await admin('look',{code:first.code,banner:true,timer:true})).status,200);
  assert.equal((await(await fetch(viewer+'/state')).json()).look.banner,true,'admin per-person banner switch was ignored');
  assert.equal((await post(viewer+'/look',{banner:true})).status,403,'watch link changed the banner');
  assert.equal((await(await fetch(viewer+'/state')).json()).live_pointer,true,'new agent live pointer not advertised');
  assert.equal((await post(viewer+'/network',{kind:'jobs'})).status,403,'watch link could start network operations');
  assert.equal((await post(viewer+'/network',{kind:'script'},CH)).status,400,'viewer allowed arbitrary scenario');
  assert.equal((await post(viewer+'/network',{kind:'status',job:'invalid'},CH)).status,400,'viewer accepted malformed job');
  assert.equal((await post(viewer+'/network',{kind:'selftest',interface_index:-1},CH)).status,400,'viewer accepted invalid interface');
  let network=await post(viewer+'/network',{kind:'routes'},CH);
  assert.equal(JSON.parse((await network.json()).text).mode,'routes');
  network=await post(viewer+'/network',{kind:'selftest',interface_index:14,steps:[{op:'adapter_disable',interface_index:14}]},CH);
  const job=JSON.parse((await network.json()).text).job;
  assert.equal(job,'1234567890abcdef12345678');
  const sent=commands.find(c=>c.tool==='net_recover'&&c.args.op==='start');
  assert.deepEqual(sent.args,{op:'start',template:'guard-selftest',interface_index:14},'viewer forwarded unapproved mutation fields');
  assert.equal((await post(viewer+'/network',{kind:'rollback',job},CH)).status,200);
  assert.equal((await post(viewer+'/takeover',{on:true},CH)).status,200);
  // A viewer owns input on the first desktop while both agents remain observable.
  const observers = [new Client({ name: 'observer-one', version: '0' }), new Client({ name: 'observer-two', version: '0' })];
  try {
    await Promise.all(observers.map((observer) => observer.connect(new StreamableHTTPClientTransport(new URL(base+'/mcp'), {
      requestInit: { headers: { Authorization: 'Bearer control-fixture-only' } },
    }))));
    const [one, two] = await Promise.all(observers.map((observer, i) =>
      observer.callTool({ name: 'sysinfo', arguments: { session: [first.code, second.code][i] } })));
    assert.ok(!one.isError && !two.isError, 'parallel read-only calls were blocked by manual input');
    const mutation = await observers[0].callTool({ name: 'press_key', arguments: { session: first.code, keys: 'enter' } });
    assert.equal(mutation.isError, true, 'bot input collided with manual control');
    assert.match(mutation.content[0].text, /TAKEOVER/);
    assert.equal((await post(viewer+'/takeover',{on:true,shared:true},CH)).status,200);
    const sharedKey = (observer = observers[0], keys = 'enter') =>
      observer.callTool({ name: 'press_key', arguments: { session: first.code, keys } });
    assert.ok(!(await sharedKey()).isError, 'shared input blocked the bot on an idle desktop');
    assert.equal(commands.filter(c=>c.code===first.code&&c.tool==='press_key').at(-1).artwork,operatorPointer.toString('base64'),
      'authorized bot input did not carry the configured cursor');
    const gesture = '2'.repeat(32);
    const mouse = (phase,seq) => post(viewer+'/input',{a:'pointer',phase,gesture,seq,x:20,y:40},CH);
    assert.equal((await mouse('down',1)).status,200);
    const keyCount = commands.filter(c=>c.code===first.code&&c.tool==='press_key').length;
    const queuedKeys = [sharedKey(observers[0], 'enter'), sharedKey(observers[1], 'tab')];
    assert.equal(await Promise.race([...queuedKeys.map(key=>key.then(()=> 'finished')),sleep(220).then(()=> 'held')]),'held','bot input ran during an active mouse press');
    assert.equal(commands.filter(c=>c.code===first.code&&c.tool==='press_key').length,keyCount);
    const background = await observers[1].callTool({ name: 'sysinfo', arguments: { session: first.code } });
    assert.ok(!background.isError,'shared gesture blocked observation of the same desktop');
    assert.equal((await mouse('up',2)).status,200);
    assert.ok((await Promise.all(queuedKeys)).every(key=>!key.isError),'queued bot input did not resume after the manual gesture');
    const afterGesture = commands.filter(c=>c.code===first.code&&c.tool==='press_key').slice(keyCount);
    assert.deepEqual(afterGesture.map(c=>c.args.keys).sort(),['enter','tab'],'both agents must execute exactly once');
    assert.equal(afterGesture[0].args.after_viewer_input,true,'bot kept its pre-gesture focus bookmark');
    assert.equal(commands.filter(c=>c.code===first.code&&c.tool==='press_key').at(-1).artwork,undefined,'acknowledged artwork was resent');
    assert.ok(commands.filter(c=>c.code===first.code&&c.tool==='viewer_pointer').every(c=>c.artwork===undefined),
      'manual input received the operator cursor');
    const disabled = await observers[0].callTool({ name: 'press_key', arguments: { session: second.code, keys: 'enter' } });
    assert.ok(!disabled.isError);
    assert.equal(commands.filter(c=>c.code===second.code&&c.tool==='press_key').at(-1).artwork,undefined,'cursor toggle was ignored');
    console.log('Private cursor artwork is delivered once to authorized bot actions and withheld from manual input and disabled devices PASS');
    let finishBotKey;
    first.holdPress = new Promise(resolve => { finishBotKey = resolve; });
    const runningKey = sharedKey();
    try {
      for (let n=0; n<40 && commands.filter(c=>c.code===first.code&&c.tool==='press_key').length<keyCount+3; n++) await sleep(25);
      assert.equal(commands.filter(c=>c.code===first.code&&c.tool==='press_key').length,keyCount+3);
      const busy = await post(viewer+'/input',{a:'click',x:20,y:40},CH);
      assert.equal(busy.status,409);
      assert.equal((await busy.json()).error,'desktop-busy','manual click overlapped a running bot key');
    } finally { first.holdPress=null; finishBotKey(); }
    assert.ok(!(await runningKey).isError);
    assert.equal((await post(viewer+'/takeover',{on:true},CH)).status,200);
  } finally { await Promise.all(observers.map((observer) => observer.close())); }
  const upload=await fetch(viewer+'/upload?drop=1&name='+encodeURIComponent('../Тестовый файл.txt'),{method:'POST',headers:CH,body:'private fixture content'});
  assert.equal(upload.status,200);
  const copied=commands.find(c=>c.tool==='push_file');assert.equal(copied.args.path,'~/Downloads/Helper Transfers/Тестовый файл.txt');assert.equal(copied.args.unique,true);
  assert.equal(copied.content,'private fixture content');
  assert.ok(copied.disposition.includes("filename*=UTF-8''"),'Unicode filename lost or unsafe header');
  assert.equal((await fetch(copied.args.url)).status,404,'viewer transfer retained its temporary file');
  assert.equal((await fetch(viewer+'/upload?drop=1&name=x',{method:'POST',body:'denied'})).status,403,'watch link uploaded a file');
  assert.equal(commands.filter(c=>c.tool==='start_process').length,0,'drop executed a file');
  assert.equal((await post(viewer+'/get',{path:'malicious-client.txt'},CH)).status,503,'remote client could send the operator browser to a local service');
  const unsolicited=await fetch(base+'/a/file?name=unsolicited.bin',{method:'POST',
    headers:{Authorization:'Bearer '+first.token},body:'unsolicited'});
  assert.equal(unsolicited.status,403,'authenticated device uploaded without an operator request');
  first.requestedFile=Buffer.from([0,1,128,255]);
  const requested=await post(viewer+'/get',{path:'fixture.bin'},CH);
  assert.equal(requested.status,200);
  const requestedDownload=new URL((await requested.json()).text);
  assert.equal(requestedDownload.origin,base,'client substituted its own download link');
  assert.deepEqual(Buffer.from(await (await fetch(requestedDownload)).arrayBuffer()),first.requestedFile);
  delete first.requestedFile;
  // Cancellation is scoped to the queued transfer and must never reach the device.
  first.pausePolling=true;
  await sleep(120);
  const cancelled=post(viewer+'/get',{path:'cancelled.bin'},CH);
  let task;
  for(let n=0;n<40&&!task;n++){
    const devices=await (await admin('sessions')).json();
    task=devices.find(row=>row.code===first.code).tasks.find(t=>t.tool==='fetch_file');
    if(!task)await sleep(25);
  }
  assert.ok(task?.queued && task.cancelId);
  assert.equal((await admin('cancel-queued',{code:second.code,id:task.cancelId})).status,409);
  assert.equal((await admin('cancel-queued',{code:first.code,id:task.cancelId})).status,200);
  assert.equal((await cancelled).status,503);
  assert.equal((await admin('cancel-queued',{code:first.code,id:task.cancelId})).status,409);
  first.pausePolling=false;
  await sleep(120);
  assert.equal(commands.some(c=>c.args.path==='cancelled.bin'),false);
  const gesture='1'.repeat(32);
  assert.equal((await post(viewer+'/input',{a:'pointer',phase:'down',gesture,seq:1,x:10,y:20},CH)).status,200);
  assert.equal((await post(viewer+'/input',{a:'pointer',phase:'up',gesture,seq:2,x:40,y:50},CH)).status,200);
  assert.equal((await(await fetch(viewer+'/state')).json()).live_keyboard,true);
  assert.equal((await post(viewer+'/input',{a:'keyboard',phase:'down',vk:162,seq:3},CH)).status,200);
  assert.equal((await post(viewer+'/input',{a:'keyboard',phase:'up',vk:162,seq:4},CH)).status,200);
  assert.equal((await post(viewer+'/input',{a:'keyboard',phase:'down',vk:1000,seq:5},CH)).status,400);
  const pointer=commands.find(c=>c.tool==='viewer_pointer'&&c.args.op==='down'&&c.args.gesture===gesture);
  const keyboard=commands.find(c=>c.tool==='viewer_pointer'&&c.args.op==='kdown');
  assert.equal(keyboard.args.x,162);assert.equal(keyboard.args.owner,pointer.args.owner);
  const pointerLog=await(await fetch(viewer+'/log')).json();
  assert.ok(pointerLog.filter(e=>e.tool==='viewer_pointer').every(e=>!e.args.includes('owner')&&!e.args.includes('gesture')),'pointer logs leaked protocol identifiers');
  assert.match(pointer.args.owner,/^[a-f0-9]{64}$/);assert.equal(pointer.args.gesture,gesture);
  assert.equal((await post(viewer+'/input',{a:'pointer',phase:'down',gesture,seq:-1},CH)).status,400);
  assert.equal((await post(viewer+'/takeover',{on:false},CH)).status,200);
  assert.equal((await post(viewer+'/input',{a:'pointer',phase:'down',gesture,seq:3,x:10,y:20},CH)).status,409,'pointer reacquired control after handback');
  assert.equal((await post(viewer+'/takeover',{on:true},CH)).status,200);
  assert.equal((await post(viewer+'/input',{a:'move',x:10,y:20},CH)).status,200);
  assert.deepEqual(commands.find(c=>c.tool==='move').args,{x:10,y:20,raw:true,viewer_input:true},'human input entered the slow AI path');
  assert.equal((await post(viewer+'/input',{a:'drag',x:1,y:2,x2:3,y2:4,button:'right'},CH)).status,200);
  assert.equal(commands.find(c=>c.tool==='drag').args.button,'right','completed-drag fallback lost the selected mouse button');
  assert.equal((await post(viewer+'/takeover',{on:false},{'x-ctl':ctl,'x-viewer-client':other})).status,409,'another tab stole ownership');
  const live=await fetch(viewer+'/live',{headers:{'x-viewer-client':client}});assert.equal(live.status,200);const reader=live.body.getReader();await reader.read();
  assert.equal((await(await fetch(viewer+'/state')).json()).stream.codec,'h264','legacy video-capable viewer blocked video');
  const guestHeaders={'x-viewer-client':other};
  for (const query of ['codec=jpeg','codec=h264&mon=1']) {
    const conflict=await fetch(viewer+'/live?'+query,{headers:guestHeaders});
    assert.equal(conflict.status,409);
    assert.equal((await conflict.json()).error,'stream-conflict');
  }
  const snapshots=viewer+'/frame?mon=1&prev=';
  const guestFrame=await fetch(snapshots,{headers:guestHeaders});
  assert.equal(guestFrame.status,200);
  assert.equal(guestFrame.headers.get('x-ox'),'960','guest snapshot came from the live viewer monitor');
  const hash=guestFrame.headers.get('x-frame-hash');
  assert.equal(hash,'fixture-monitor-one');
  await guestFrame.arrayBuffer();
  assert.equal((await fetch(snapshots+hash,{headers:guestHeaders})).status,204);
  const freshFrame=await fetch(snapshots,{headers:{'x-viewer-client':'b'.repeat(32)}});
  assert.equal(freshFrame.status,200,'another tab suppressed the first frame');
  await freshFrame.arrayBuffer();
  const sharedAbort=new AbortController();
  const compatible=await fetch(viewer+'/live?codec=h264',{headers:guestHeaders,signal:sharedAbort.signal});
  assert.equal(compatible.status,200,'compatible viewers cannot share the live feed');
  await compatible.body.getReader().read();
  assert.equal((await(await fetch(viewer+'/state')).json()).stream.codec,'h264','guest reconfigured the live codec');
  assert.ok(commands.filter(c=>c.code===first.code&&c.tool==='stream'&&c.args.on).every(c=>c.args.mon===-1&&c.args.codec==='h264'),'guest reconfigured the live monitor or codec');
  sharedAbort.abort();
  for(let n=0;n<30;n++){if((await(await fetch(viewer+'/state')).json()).stream.viewers===1)break;await sleep(20);if(n===29)assert.fail('closed guest stream stayed attached');}
  // Replace only this tab's stream before the previous HTTP connection closes.
  const replacement=await fetch(viewer+'/live?codec=jpeg&mon=1',{headers:{'x-viewer-client':client}});
  assert.equal(replacement.status,200,'own old stream blocked monitor switch');
  for(let n=0;n<30;n++){if((await reader.read()).done)break;if(n===29)assert.fail('old stream remained open');}
  assert.equal((await(await fetch(viewer+'/state')).json()).stream.viewers,1);
  const nextReader=replacement.body.getReader();
  assert.equal((await post(viewer+'/disconnect',{},CH)).status,200);
  for(let n=0;n<30;n++){if((await nextReader.read()).done)break;if(n===29)assert.fail('stream remained open');}
  const state=await(await fetch(viewer+'/state')).json();assert.equal(!!state.takeover,false,'disconnect left manual takeover active');
  assert.equal((await post(viewer+'/input',{a:'key',keys:'x'},CH)).status,409,'disconnected client sent input');
  assert.equal((await fetch(viewer+'/frame',{headers:{'x-viewer-client':client}})).status,409,'disconnected client kept polling frames');
  assert.equal((await post(viewer+'/network',{kind:'jobs'},CH)).status,409,'disconnected viewer issued network command');
  assert.equal((await fetch(viewer+'/state',{headers:{'x-viewer-client':other}})).status,200,'disconnect affected another tab');
  await sleep(300);assert.ok(commands.some(c=>c.tool==='stream'&&c.args.on===false));
  const guestLive=await fetch(viewer+'/live?codec=jpeg&mon=1',{headers:guestHeaders});
  assert.equal(guestLive.status,200,'a guest could not start a new feed after the first viewer left');
  const guestReader=guestLive.body.getReader();
  await guestReader.read();await guestReader.cancel();
  assert.ok(commands.some(c=>c.code===first.code&&c.tool==='stream'&&c.args.on&&c.args.mon===1&&c.args.codec==='jpeg'));
  assert.ok(commands.some(c=>c.tool==='viewer_pointer'&&c.args.op==='release'),'disconnect did not release native pointer');
  first.pausePolling=true;await sleep(100);
  const OH={'x-ctl':ctl,'x-viewer-client':other};
  assert.equal((await post(viewer+'/takeover',{on:true},OH)).status,200);
  const beforeInput=commands.filter(c=>c.tool==='press_key').length;
  const queued=post(viewer+'/input',{a:'key',keys:'x'},OH);
  await sleep(100);await post(viewer+'/disconnect',{},OH);
  assert.equal((await queued).status,503,'queued input was not cancelled');
  first.pausePolling=false;await sleep(200);
  assert.equal(commands.filter(c=>c.tool==='press_key').length,beforeInput,'disconnected queued input reached agent');
  console.log('Global/local toggles, guarded network UI, viewer ownership, actual stream close, handback and disconnected-input rejection PASS');
  const realtime=await fakeAgent('Realtime-Desk',1,1);
  const rtUrls=await(await admin('open',{code:realtime.code})).json(),rtViewer=rtUrls.watch,rtSecret=new URL(rtUrls.control).hash.slice(3),rtClient='c'.repeat(32),RH={'x-ctl':rtSecret,'x-viewer-client':rtClient};
  assert.equal((await(await fetch(rtViewer+'/state')).json()).live_realtime,true);
  await post(rtViewer+'/takeover',{on:true},RH);
  async function socket(auth=rtSecret,client=rtClient,origin=base){const ws=new WebSocket(rtViewer.replace('http:','ws:')+'/input-ws',{origin});await new Promise((resolve,reject)=>{ws.once('open',resolve);ws.once('error',reject);});const ready=new Promise(resolve=>{ws.once('message',data=>resolve(JSON.parse(data)));ws.once('close',()=>resolve(null));});ws.send(JSON.stringify({auth,client}));return {ws,ready};}
  const invalid=await socket('wrong-secret');assert.equal(await invalid.ready,null,'watch/control authentication bypass');
  const wrongOwner=await socket(rtSecret,'d'.repeat(32));assert.equal(await wrongOwner.ready,null,'another tab got live input');
  const liveInput=await socket();assert.equal((await liveInput.ready).ready,true);
  for(const action of [{a:'keyboard',phase:'down',vk:162,seq:1},{a:'keyboard',phase:'up',vk:162,seq:2},{a:'pointer',phase:'hover',gesture:'0'.repeat(32),seq:3,x:123,y:456}])liveInput.ws.send(JSON.stringify(action));
  for(let n=0;n<40&&realtime.inputLines.length<3;n++)await sleep(25);
  assert.deepEqual(realtime.inputLines.slice(0,3).map(line=>line.split('|')[1].split(' ')[3]),['kdown','kup','hover'],'WebSocket input lost ordering');
  assert.ok(realtime.inputLines.every(line=>/^\d+\|[a-f0-9]{64} [a-f0-9]{32} /.test(line)),'input protocol lacks owner or expiry');
  const beforeRealtime=commands.filter(c=>c.code===realtime.code&&c.tool==='viewer_pointer').length;
  assert.equal(beforeRealtime,0,'live input still waits in the command polling queue');
  const closed=new Promise(resolve=>liveInput.ws.once('close',resolve));await post(rtViewer+'/takeover',{on:false},RH);await closed;
  assert.ok(realtime.inputLines.some(line=>line.includes(' release ')),'WebSocket handback did not release input');
  await post(rtViewer+'/takeover',{on:true},RH);const closing=await socket();assert.equal((await closing.ready).ready,true);
  const socketGone=new Promise(resolve=>closing.ws.once('close',resolve));closing.ws.close();await socketGone;await sleep(3300);
  assert.equal(!!(await(await fetch(rtViewer+'/state')).json()).takeover,false,'closed browser kept control locked');
  assert.equal((await post(rtViewer+'/takeover',{on:true},{'x-ctl':rtSecret,'x-viewer-client':'e'.repeat(32)})).status,200,'new tab could not acquire control after close');
  await post(rtViewer+'/takeover',{on:false},{'x-ctl':rtSecret,'x-viewer-client':'e'.repeat(32)});
  await post(base+'/a/state',{paused:true},{Authorization:'Bearer '+realtime.token});
  for(let n=0;n<40&&(await(await fetch(rtViewer+'/state')).json()).live_realtime;n++)await sleep(25);
  assert.equal((await(await fetch(rtViewer+'/state')).json()).live_realtime,false,'pause left live input available');
  console.log('Live input WebSocket authentication, owner isolation, ordered direct delivery, handback release and pause PASS');
  assert.equal((await post(rtViewer+'/end',{})).status,403,'watch link ended the session');
  assert.equal((await post(rtViewer+'/end',{},RH)).status,200);
  const stopped=await(await admin('sessions')).json();
  assert.ok(stopped.some(s=>s.code===first.code),'end closed another device');
  assert.ok(!stopped.some(s=>s.code===realtime.code),'end retained the session');
  assert.ok(commands.some(c=>c.code===realtime.code&&c.tool==='bye'),'end did not tell the agent to exit');
  console.log('Viewer end requires the control link and closes only the selected session PASS');
  // Secure standby on modes 1 and 2, with approval delivered by the paired agent.
  const denied = await fakeAgent('Consent-denied',0,0,{access_request:1,mode:'confirm',local_approval:true});
  assert.equal((await admin('request-access',{code:denied.code})).status,409);
  assert.equal((await admin('open',{code:denied.code})).status,403);
  const consent = await fakeAgent('Consent-approved',0,0,{access_request:1,device_id:'consent-fixture-device'});
  const preview = () => admin('preview?code='+consent.code);
  assert.equal((await preview()).status,403);
  assert.equal((await admin('open',{code:consent.code})).status,403);
  assert.equal((await fetch(base+'/a/input',{headers:{Authorization:'Bearer '+consent.token}})).status,409);
  consent.approveAccess=true;
  consent.pausePolling=true;
  const ask = () => admin('request-access',{code:consent.code});
  const firstAsk = ask();
  let pending = false;
  for (let n=0; n<40 && !pending; n++) {
    const devices = await (await admin('sessions')).json();
    pending = devices.find(s => s.code === consent.code)?.access === 'pending';
    if (!pending) await sleep(25);
  }
  assert.ok(pending,'waiting for approval was not exposed to the admin');
  const secondAsk = ask();
  assert.equal(await Promise.race([secondAsk.then(r => r.status), sleep(200).then(() => 'pending')]), 'pending',
    'duplicate request did not join the pending approval');
  consent.pausePolling=false;
  assert.deepEqual((await Promise.all([firstAsk,secondAsk])).map(r => r.status),[200,200]);
  assert.equal(commands.filter(c => c.code === consent.code && c.tool === 'request_access').length,1,'duplicate access dialog');
  // A queued request gets only its remaining lifetime. Local approval is saved only after acknowledgement.
  const prompt = commands.find(c=>c.code===consent.code&&c.tool==='request_access').args;
  const remaining = prompt.deadline_ms - prompt.relay_sent_ms;
  assert.ok(remaining > 0 && remaining < 40000,'queued consent received a fresh deadline');
  for(let n=0;n<50&&(consent.consentAck===undefined||denied.consentAck===undefined);n++)await sleep(20);
  assert.equal(denied.consentAck,false,'decline acknowledged as a grant');
  assert.equal(consent.consentAck,true,'missing acknowledgement of explicit approval');
  const granted = await (await admin('open',{code:consent.code})).json();
  assert.equal((await preview()).status,200);
  const resumed = await post(base+'/a/register',{resume:consent.code,resume_token:consent.token,mode:'auto',persist:true,access_request:1});
  assert.equal(resumed.status,200);
  assert.equal((await fetch(granted.watch)).status,404,'a pre-reconnect viewer survived');
  assert.equal((await preview()).status,403,'cached preview survived a reconnect');
  const locallyApproved = await fakeAgent('Locally-approved-mode-2',0,0,{access_request:1,mode:'auto',local_approval:true});
  assert.equal(locallyApproved.access_granted,true,'relay did not acknowledge the device-side choice');
  assert.equal((await admin('open',{code:locallyApproved.code})).status,200,'local Mode 2 choice still required an operator request');
  assert.equal(commands.filter(c=>c.code===locallyApproved.code&&c.tool==='request_access').length,0);
  const resumeLocal = await post(base+'/a/register',{resume:locallyApproved.code,resume_token:locallyApproved.token,mode:'auto',access_request:1,local_approval:true});
  assert.equal(resumeLocal.status,200);
  assert.equal((await admin('open',{code:locallyApproved.code})).status,403,'resumed client reused local approval');
  const savedApproval = {resume:locallyApproved.code,resume_token:locallyApproved.token,mode:'auto',access_request:1,resume_approval:true};
  assert.equal((await post(base+'/a/register',{...savedApproval,resume_token:'wrong-token'})).status,403);
  const restoredApproval = await post(base+'/a/register',savedApproval);
  assert.equal(restoredApproval.status,200);
  assert.equal((await restoredApproval.json()).access_granted,true);
  assert.equal((await admin('open',{code:locallyApproved.code})).status,200,'authenticated mode 2 could not restore approval');
  assert.equal((await post(base+'/a/access/revoke',{}, {Authorization:'Bearer '+locallyApproved.token})).status,200);
  assert.equal((await admin('open',{code:locallyApproved.code})).status,403,'local revocation did not close access');
  const afterRevocation = await post(base+'/a/register',{...savedApproval,resume_approval:false});
  assert.equal((await afterRevocation.json()).access_granted,false);
  assert.equal((await admin('open',{code:locallyApproved.code})).status,403,'registration silently restored revoked access');
  assert.equal((await admin('end',{code:locallyApproved.code})).status,200);
  let finishMode;
  consent.holdMode = new Promise(resolve => { finishMode = resolve; });
  const modeChange = admin('mode',{code:consent.code,mode:'unattended'});
  try {
    let issued;
    for(let n=0;n<40&&!issued;n++){
      issued=commands.find(c=>c.code===consent.code&&c.tool==='set_mode');
      if(!issued)await sleep(25);
    }
    assert.ok(issued && issued.args.deadline_ms-Date.now()>35_000,'the local consent deadline is shorter than the dialog');
    assert.equal((await admin('mode',{code:consent.code,mode:'confirm'})).status,409,'overlapping mode change started');
    assert.equal((await admin('open',{code:consent.code})).status,403,'access changed before the device answered');
  } finally { consent.holdMode=null; finishMode(); }
  assert.equal((await modeChange).status,200);
  console.log('Admin mode changes allow the local consent window, reject duplicates and wait for the device result PASS');
  assert.equal((await admin('forget',{code:consent.code})).status,200);
  assert.equal((await post(base+'/a/register',{resume:consent.code,resume_token:consent.token,access_request:1})).status,410);
  const fresh = await (await post(base+'/a/register',{device_id:'consent-fixture-device',access_request:1})).json();
  assert.ok(fresh.code && fresh.code !== consent.code,'forgotten device inherited the old code');
  console.log('Consent gates preview, viewer and native input, resets on reconnect and forget revokes the old code PASS');
  const unattended = await fakeAgent('Unattended-reconnect',0,0,{access_request:1,mode:'unattended'});
  const retained = await (await admin('open',{code:unattended.code})).json();
  const resume = {resume:unattended.code,resume_token:unattended.token,persist:true,access_request:1};
  assert.equal((await post(base+'/a/register',{...resume,mode:'unattended'})).status,200);
  assert.equal((await fetch(retained.watch+'/state')).status,200,'unattended viewer requires a page restart after agent reconnect');
  assert.equal((await post(base+'/a/register',{...resume,mode:'auto'})).status,200);
  assert.equal((await fetch(retained.watch+'/state')).status,404,'switching to consent mode left existing unattended access valid');
  console.log('Viewer link survives authenticated unattended reconnect and is revoked when local consent becomes required PASS');
  if(process.argv.includes('--serve')) {
    const out=process.env.UI_FIXTURE_PATH;
    if(out)fs.writeFileSync(out,JSON.stringify({base,user:creds.user,password:creds.password,control:urls.control,watch:urls.watch,temp}));
    console.log('Synthetic UI fixture running at '+base);
    await new Promise(()=>{});
  }
}finally{stop();}
