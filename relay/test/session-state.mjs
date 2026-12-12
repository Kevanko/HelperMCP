// Real relay lifecycle, synthetic PC: no native input or network changes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
import {createAdmin} from '../admin.mjs';

// Video can stay online after command polling stops. A later short result
// must not erase the oldest unanswered command, even at its timeout.
{
  const src=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');
  const health=vm.runInNewContext(src.slice(src.indexOf('function oldestDispatch('),src.indexOf('function flush('))+';commandHealth',
    {Date:{now:()=>100000},isOnline:s=>s.online});
  const s={online:true,lastPoll:5000,pending:new Map([
    ['a',{tool:'run',sentAt:1000,dispatched:true}],
    ['b',{tool:'sysinfo',sentAt:2000,dispatched:true}],
    ['c',{tool:'write_file',dispatched:false}],
  ])};
  s.pending.delete('b');
  assert.equal(health(s).stuck_in,'run');
  s.pending.delete('a');
  s.expiredDispatch={id:'a',tool:'run',t:1000};
  assert.equal(health(s).stuck_s,95);
  assert.equal(health(s).stuck_in,'run');
  s.lastPoll=99000;
  assert.equal(health(s).stuck_s,undefined);
  assert.equal(health({online:true,registeredAt:5000}).stuck_in,'startup');
  s.lastPoll=5000;s.online=false;
  assert.equal(health(s).stuck_s,undefined);
}

const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hm-session-state-'));
const port=22000+Math.floor(Math.random()*1000), base=`http://127.0.0.1:${port}`, key='state-fixture-only';
const credentials=createAdmin(dir);
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let child, output='';
async function start() {
  child=spawn(process.execPath,[fileURLToPath(new URL('../server.js',import.meta.url))],{
    env:{...process.env,PORT:String(port),OPERATOR_KEY:key,STATE_FILE:path.join(dir,'state.json'),ADMIN_DIR:dir},stdio:'pipe'});
  child.stdout.on('data',b=>output+=b);child.stderr.on('data',b=>output+=b);
  for(let n=0;n<80;n++){try{if((await fetch(base+'/health')).ok)return;}catch{}await sleep(100);}
  throw Error('Relay did not start: '+output);
}
async function halt(){if(!child||child.exitCode!==null)return;const done=once(child,'exit');child.kill();await done;}
const post=(url,b,token)=>fetch(base+url,{method:'POST',headers:{'content-type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify(b)});
const status=async()=>{const r=await fetch(base+'/admin/status',{headers:{Authorization:'Bearer '+key}});assert.equal(r.status,200);return r.json();};
async function loginAdmin() {
  const login = await post('/admin/api/login',{user:credentials.user,pass:credentials.password},'');
  assert.equal(login.status,200);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const {csrf} = await login.json();
  return (route, body) => fetch(base+'/admin/api/'+route, body === undefined
    ? {headers:{cookie}}
    : {method:'POST',headers:{cookie,'x-csrf':csrf,'content-type':'application/json'},body:JSON.stringify(body)});
}
try {
  await start();
  const reg=await(await post('/a/register',{os:'Windows (synthetic)',host:'Offline-fixture',user:'Test',mode:'auto',persist:true},'')).json();
  assert.equal((await status()).counts.online,1);
  let admin = await loginAdmin();
  assert.equal((await post('/a/bye',{final:false},reg.token)).status,200);
  assert.equal((await admin('look',{code:reg.code,note:'Connect after reboot',color:'#28a078',banner:true})).status,200);
  let s=await status();assert.equal(s.counts.online,0,'normal window close remained online');
  assert.ok(s.sessions[0].last_seen_s<3,'normal close erased the last contact timestamp');
  await sleep(10500); // include an actual server maintenance sweep
  s=await status();assert.equal(s.counts.sessions,1,'normal window close deleted the kept session');
  const age=s.sessions[0].last_seen_s;
  await halt();await start();
  s=await status();assert.equal(s.counts.sessions,1);assert.equal(s.counts.online,0,'restart invented an online PC');
  assert.ok(s.sessions[0].last_seen_s>=age,'restart reset last-seen age');
  admin = await loginAdmin();
  const [appearance] = await (await admin('sessions')).json();
  assert.equal(appearance.note,'Connect after reboot');
  assert.equal(appearance.color,'#28a078');
  assert.equal(appearance.banner,true);
  const poll=await fetch(base+'/a/poll?w=0',{headers:{Authorization:'Bearer '+reg.token}});
  assert.ok([200,204].includes(poll.status),'saved token stopped working');
  if(poll.status===200){const command=await poll.json();await post('/a/result',{id:command.id,ok:true,data:{text:'ok'}},reg.token);}
  s=await status();assert.equal(s.counts.online,1);assert.equal(s.sessions[0].code,reg.code);
  await post('/a/bye',{final:true},reg.token);
  assert.equal((await status()).counts.sessions,0,'confirmed end retained the session');

  // Relay restart requires both a prior grant and matching live device consent.
  const approved = {os:'Windows synthetic', mode:'auto', access_request:1, persist:true, local_approval:true, parallel_run:1};
  const devices = [];
  for (const props of [{}, {local_approval:false}, {mode:'confirm'}, {}, {}]) {
    devices.push(await (await post('/a/register',{...approved,...props},'')).json());
  }
  assert.equal((await post('/a/access/revoke',{},devices[3].token)).status,200);
  await sleep(500);
  await halt();await start();
  admin=await loginAdmin();
  const accessOf=async code=>(await (await admin('sessions')).json()).find(s=>s.code===code).access;
  for (const [i,device] of devices.entries()) {
    assert.equal(await accessOf(device.code),'required');
    const response=await fetch(base+'/a/poll?short=1'+(i===4?'':'&resume_approval=1'),{headers:{Authorization:'Bearer '+device.token}});
    assert.ok([200,204].includes(response.status));
    assert.equal(await accessOf(device.code),i===0?'active':'required','consent case '+i);
    await post('/a/bye',{final:true},device.token);
  }

  const fixture = { os:'Windows synthetic', host:'Forgotten fixture', mode:'auto', persist:true, device_id:'forgotten-test-device' };
  const previous = await (await post('/a/register',fixture,'')).json();
  assert.equal((await post('/a/bye',{final:false},previous.token)).status,200);
  assert.equal((await admin('end',{code:previous.code})).status,200);
  assert.equal((await admin('look',{code:previous.code,glow:true})).status,200);
  await halt();await start();
  admin = await loginAdmin();
  const remembered = (await (await admin('sessions')).json()).find(row=>row.code===previous.code);
  assert.ok(remembered?.ended && remembered.glow && !remembered.online,'End or relay restart lost the device record or its appearance');
  assert.equal((await admin('open',{code:previous.code})).status,404,'ended device offered a control link');
  const pollWith = (token) => fetch(base+'/a/poll?w=0',{headers:{Authorization:'Bearer '+token}});
  assert.equal((await pollWith(previous.token)).status,410,'an ended agent was sent through registration again');
  assert.equal((await pollWith('unknown-fixture-token')).status,401,'an unknown credential was treated as an explicit End');
  assert.equal((await post('/a/register',{...fixture,resume:previous.code,resume_token:previous.token},'')).status,410);
  const forgotten = await (await post('/a/register',fixture,'')).json();
  assert.equal(forgotten.code,previous.code,'an intentional fresh run lost its remembered device');
  assert.notEqual(forgotten.token,previous.token);
  assert.equal(forgotten.look.glow,true,'a new session lost its remembered appearance');
  assert.equal((await post('/a/bye',{final:false},forgotten.token)).status,200);
  const forget = await admin('forget',{code:forgotten.code});
  assert.equal(forget.status,200);
  await halt();await start();
  const resume = { ...fixture, resume:forgotten.code, resume_token:forgotten.token };
  assert.equal((await status()).counts.sessions,0,'a relay restart restored a forgotten offline session');
  assert.equal((await post('/a/register',resume,'')).status,410,'a restart lost the revocation');
  const fresh = await post('/a/register',fixture,'');
  assert.equal(fresh.status,200,'the device could not start a fresh session');
  assert.notEqual((await fresh.json()).code,forgotten.code,'a clean start inherited the forgotten code');
  await halt();
  const legacyToken='legacy-fixture-token';
  const created=Date.now()-86400_000;
  fs.writeFileSync(path.join(dir,'state.json'),JSON.stringify({
    sessions:[{code:'LEGA-CY23',th:createHash('sha256').update(legacyToken).digest('hex'),created,persist:true,info:{os:'Windows synthetic legacy'},events:[]}],
    revoked:[createHash('sha256').update(forgotten.token).digest('hex')],
    devices:[{dh:'remembered-fixture',code:'SAVE-TEST'}],
    endedDevices:[{code:'SAVE-TEST',info:{host:'Stopped fixture'},mode:'auto',lastSeen:created,ended:true}],
  }));
  await start();
  assert.equal((await post('/a/register',resume,'')).status,410,'token worked after the temporary code cooldown was absent');
  admin = await loginAdmin();
  assert.equal((await admin('forget',{code:'SAVE-TEST'})).status,200,'an ended device cannot be forgotten without a live session');
  assert.ok(!(await (await admin('sessions')).json()).some(row=>row.code==='SAVE-TEST'));
  s=await status();assert.equal(s.counts.online,0);
  assert.equal(s.sessions[0].last_seen_s,null,'legacy creation time was presented as last contact');
  const legacyPoll=await fetch(base+'/a/poll?w=0',{headers:{Authorization:'Bearer '+legacyToken}});
  assert.ok([200,204].includes(legacyPoll.status));
  if(legacyPoll.status===200){const command=await legacyPoll.json();await post('/a/result',{id:command.id,ok:true,data:{text:'ok'}},legacyToken);}
  s=await status();assert.equal(s.counts.online,1);assert.ok(s.sessions[0].last_seen_s!==null&&s.sessions[0].last_seen_s<3,'real contact did not replace legacy unknown');
  await post('/a/bye',{final:true},legacyToken);
  console.log('Kept window-close survives cleanup, restart stays offline until authenticated poll, same token/code PASS');
  console.log('Offline Forget persists before acknowledgement, and old credentials stay revoked after the code cooldown PASS');
}catch(e){console.error(output);throw e;}finally{await halt();fs.rmSync(dir,{recursive:true,force:true});}
