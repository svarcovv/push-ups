import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {createClub} from '../cloud/server.mjs';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

async function fixture(t){
 const origin='https://club.example.org',inbox=new Map();
 const folder=mkdtempSync(join(tmpdir(),'push-test-')),dbPath=join(folder,'test.sqlite');
 let time=Date.parse('2026-12-15T12:00:00Z');
 const server=createClub({origin,dbPath,now:()=>time,open:true,deliver:async(email,code)=>inbox.set(email,code)});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(async()=>{server.close();await once(server,'close');rmSync(folder,{recursive:true,force:true})});
 async function api(route,body,auth){
  const headers={'Content-Type':'application/json','X-Push-Ups':'1'};
  if(route.startsWith('island/')){if(auth)headers.Authorization='Bearer '+auth}
  else {headers.Origin=origin;if(auth)headers.Cookie=auth}
  const response=await fetch('http://127.0.0.1:'+server.address().port+'/api/'+route,{headers,method:body?'POST':'GET',body:body?JSON.stringify(body):undefined});
  return {status:response.status,data:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};
 }
 async function start(n){
  const email='person'+n+'@example.com';
  await api('request-code',{email});
  return {login:'user'+n,email,code:inbox.get(email),password:randomUUID(),profile:{name:'Друг '+n,goal:100,avatar:2}};
 }
 return {api,start,dbPath,advance:n=>time+=n};
}
test('Почта подтверждается один раз, логин и пароль обязательны, в SQLite только соль и хеш',async t=>{
 const {api,start,dbPath}=await fixture(t);
 const a=await start(1);
 assert.equal((await api('verify',{...a,password:''})).status,400);
 const saved=await api('verify',a);assert.equal(saved.status,200);
 assert.equal((await api('verify',a)).status,401);
 const db=new DatabaseSync(dbPath);
 const row=db.prepare('SELECT * FROM credentials').get();db.close();
 assert.equal(row.verifier.length,32);assert.notEqual(row.salt,a.password);
 assert.equal(JSON.stringify(saved.data).includes(a.password),false);
 assert.equal((await api('login',{login:a.login,password:randomUUID()})).status,401);
 const login=await api('login',{login:a.login.toUpperCase(),password:a.password});
 assert.equal(login.data.me,saved.data.me);
 const password=randomUUID();
 assert.equal((await api('password',{current:a.password,password},login.cookie)).status,200);
 assert.equal((await api('state',null,saved.cookie)).data.me,null);
 assert.equal((await api('login',{login:a.login,password:a.password})).status,401);
 assert.equal((await api('login',{login:a.login,password})).status,200);
 const b=await start(2);
 assert.equal((await api('verify',{...b,login:a.login.toUpperCase()})).status,409);
 const other=await api('verify',b);
 assert.equal(other.data.people[0].login,undefined);
 assert.equal(other.data.people[0].email,undefined);
});
test('Семь мест, даже если восьмой код получен до заполнения клуба',async t=>{
 const {api,start}=await fixture(t);
 const accounts=await Promise.all(Array.from({length:8},(_,n)=>start(n)));
 for(const a of accounts.slice(0,7))assert.equal((await api('verify',a)).status,200);
 assert.equal((await api('verify',accounts[7])).status,409);
 assert.equal((await api('state')).data.full,true);
 assert.equal((await api('request-code',{email:'another@example.com'})).status,409);
});
test('Синхронизация учитывает телефон, повторы, коррекцию, смену цели и отзыв подключения',async t=>{
 const {api,start,advance}=await fixture(t);
 const {cookie}=await api('verify',await start(1)),other=await api('verify',await start(2));
 const device=randomUUID().replaceAll('-','');
 const issue=async()=>(await api('pair-code',{},cookie)).data.code;
 const first=await issue();advance(301000);
 assert.equal((await api('island/pair',{device,code:first})).status,401);
 const code=await issue(),paired=await api('island/pair',{device,code}),token=paired.data.token;
 assert.equal((await api('island/pair',{device,code})).status,401);
 const entry={day:'2026-12-15',time:'13:45',reps:21};
 await api('add',entry,cookie);
 const journal={revision:1,device,sets:[{...entry,id:'a'.repeat(32)}]};
 assert.equal((await api('island/sync',journal)).status,401);
 for(let i=0;i<2;i++){
  const r=await api('island/sync',journal,token);
  assert.equal(r.data.extra,21);assert.equal(r.data.goal,100);assert.equal(r.data.people,undefined);
 }
 const state=(await api('state',null,cookie)).data;
 assert.equal(state.people[0].sets.length,2);
 const record=state.people[0].sets.find(s=>s.island);
 assert.equal((await api('remove',{id:record.id},cookie)).status,404);
 await api('profile',{name:'Игрок',goal:150,avatar:4},cookie);
 assert.equal((await api('island/sync',{device,revision:1},token)).data.goal,150);
 await api('island/sync',{device,revision:2,sets:[]},token);
 assert.equal((await api('state',null,cookie)).data.people[0].sets.length,1);
 assert.equal((await api('island/sync',journal,token)).status,409);
 const tag=state.devices[0].tag;
 assert.equal((await api('disconnect',{tag},other.cookie)).status,404);
 assert.equal((await api('disconnect',{tag},cookie)).status,200);
 assert.equal((await api('island/sync',journal,token)).status,401);
});
