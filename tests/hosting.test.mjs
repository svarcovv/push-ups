import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {configuredClub,createClub} from '../cloud/server.mjs';

const origin='https://club.example.com';
const account='test@example.com',rival='friend@example.com';
async function run(server){
 server.listen(0,'127.0.0.1');
 await once(server,'listening');
 const url='http://127.0.0.1:'+server.address().port;
 async function api(route,body,cookie='',tag=''){
  const headers={'X-Push-Ups':'1',Origin:origin,Cookie:cookie,'Content-Type':'application/json'};
  if(tag)headers['If-None-Match']=tag;
  const r=await fetch(url+'/api/'+route,{method:body?'POST':'GET',headers,body:body?JSON.stringify(body):undefined});
  return {code:r.status,data:r.status===304?null:await r.json(),tag:r.headers.get('etag'),cookie:r.headers.get('set-cookie')?.split(';')[0]};
 }
 return {url,api,stop:()=>new Promise(resolve=>server.close(resolve))};
}
async function live(t,dbPath=':memory:'){
 let clock=Date.parse('2026-12-15T11:00:00Z');
 const sent=new Map();
 const app=await run(createClub({dbPath,origin,emails:[account,rival],now:()=>clock,deliver:async(email,code)=>sent.set(email,code)}));
 t.after(app.stop);
 const login=async email=>{
  await app.api('request-code',{email});
  return (await app.api('verify',{email,code:sent.get(email),login:'id_'+email.split('@')[0],password:crypto.randomUUID(),profile:{name:'Игрок',goal:100,avatar:1}})).cookie;
 };
 return {...app,login,nextDay:()=>{clock+=86400000}};
}
test('Закрытый запуск без домена, писем и доступа к данным',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'push-ups-'));
 const db=join(dir,'club.sqlite');
 try{
  const server=await run(configuredClub({DB_PATH:db,CLUB_MODE:'setup'}));
  try{
   assert.deepEqual(await (await fetch(server.url+'/healthz')).json(),{ok:true,service:'push-ups',mode:'setup',database:'ok'});
   const info=(await server.api('state')).data;
   assert.equal(info.setup,true);assert.equal(info.me,null);assert.equal(info.people,undefined);
   for(const action of ['request-code','verify','profile','add','remove','import']){
    assert.equal((await server.api(action,{email:account})).code,503);
   }
  }finally{await server.stop()}
  const app=await run(createClub({dbPath:db,origin,emails:[account],deliver:async()=>{}}));
  try{assert.equal((await (await fetch(app.url+'/healthz')).json()).mode,'club')}finally{await app.stop()}
 }finally{rmSync(dir,{recursive:true,force:true})}
});
test('Конфигурация клуба без почты не запускается',()=>{
 assert.throws(()=>configuredClub({CLUB_MODE:'club'}),/SMTP_HOST/);
 assert.throws(()=>configuredClub({CLUB_MODE:'unknown'}),/CLUB_MODE/);
});
test('Если нет изменений, история не передаётся повторно. Новая запись и полночь сбрасывают метку',async t=>{
 const {api,login,nextDay}=await live(t);
 const first=await login(account),second=await login(rival);
 const saved=await api('state',null,first);
 assert.equal(saved.code,200);assert.ok(saved.tag);
 assert.equal((await api('state',null,first,saved.tag)).code,304);
 assert.equal((await api('state',null,second,saved.tag)).code,200);
 await api('add',{reps:21,day:'2026-12-15',time:'13:10'},second);
 const after=await api('state',null,first,saved.tag);
 assert.equal(after.code,200);assert.equal(after.data.people[1].sets[0].reps,21);
 nextDay();
 const midnight=await api('state',null,first,after.tag);
 assert.equal(midnight.code,200);assert.equal(midnight.data.today,'2026-12-16');
 await api('logout',{},first);
 const out=await api('state',null,first,midnight.tag);
 assert.equal(out.code,200);assert.equal(out.data.me,null);
});
test('Открытие регистрации сохраняет сеанс, профиль и тренировку после перезапуска',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'push-ups-'));
 const db=join(dir,'club.sqlite');
 try{
  let code;
  const start=(open=false)=>run(createClub({dbPath:db,origin,open,emails:[account],now:()=>Date.parse('2026-12-15T11:00:00Z'),deliver:async(_,v)=>{code=v}}));
  let app=await start();
  try{
   await app.api('request-code',{email:account});
   const {cookie}=await app.api('verify',{email:account,code,login:'me01',password:crypto.randomUUID(),profile:{name:'Игрок',goal:100,avatar:1}});
   await app.api('profile',{name:'Игрок',avatar:4,goal:30},cookie);
   await app.api('add',{reps:9,day:'2026-12-15',time:'10:00'},cookie);
   const before=await app.api('state',null,cookie);
   assert.equal(before.data.open,false);
   await app.stop();app=await start(true);
   const fresh=await app.api('state',null,cookie,before.tag);
   assert.equal(fresh.data.open,true);
   assert.equal(fresh.data.me,before.data.me);
   assert.equal(fresh.data.people[0].name,'Игрок');
   assert.equal(fresh.data.people[0].sets[0].reps,9);
   for(let i=1;i<=7;i++){
    const email='friend'+i+'@other.example';
    code=null;
    assert.equal((await app.api('request-code',{email})).code,200);
    assert.ok(code);
    const joined=await app.api('verify',{email,code,login:'friend'+i,password:crypto.randomUUID()});
    assert.equal(joined.code,200);
    assert.equal(joined.data.full,i===7);
   }
   await app.stop();app=await start(true);
   const full=(await app.api('state',null,cookie)).data;
   assert.equal(full.people.length,8);
   assert.equal(full.people[0].sets[0].reps,9);
   assert.equal((await app.api('request-code',{email:'ninth@example.com'})).code,409);
  }finally{await app.stop()}
 }finally{rmSync(dir,{recursive:true,force:true})}
});
test('Установщик доступен только после входа',async t=>{
 const {url,login}=await live(t);
 const file=url+'/download/windows';
 assert.equal((await fetch(file)).status,401);
 const cookie=await login(account);
 const data=await fetch(file,{headers:{Cookie:cookie}});
 if(data.status===404){
  const {existsSync}=await import('node:fs');
  assert.equal(existsSync(new URL('../cloud/push-ups-Setup.exe',import.meta.url)),false);
  return;
 }
 assert.equal(data.status,200);
 assert.equal(data.headers.get('content-disposition'),'attachment; filename="push-ups-Setup.exe"');
 assert.equal(Buffer.from(await data.arrayBuffer()).subarray(0,2).toString(),'MZ');
});
