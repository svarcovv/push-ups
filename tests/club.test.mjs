import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {createClub,smtpDelivery} from '../cloud/server.mjs';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

async function fixture(t,send){
 const origin='https://club.example.org',inbox=new Map();
 const folder=mkdtempSync(join(tmpdir(),'push-test-')),dbPath=join(folder,'test.sqlite');
 let time=Date.parse('2026-12-15T12:00:00Z');
 const server=createClub({origin,dbPath,now:()=>time,open:true,deliver:async(email,code)=>{
  if(send)await send(email,code);
  inbox.set(email,code);
 }});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(async()=>{server.close();await once(server,'close');rmSync(folder,{recursive:true,force:true})});
 async function api(route,body,auth){
  const headers={'Content-Type':'application/json','X-Push-Ups':'1'};
  if(route.startsWith('island/')){if(auth)headers.Authorization='Bearer '+auth}
  else {headers.Origin=origin;if(auth)headers.Cookie=auth}
  const response=await fetch('http://127.0.0.1:'+server.address().port+'/api/'+route,{headers,method:body?'POST':'GET',body:body?JSON.stringify(body):undefined});
  const setCookie=response.headers.get('set-cookie');
  return {status:response.status,data:await response.json(),cookie:setCookie?.split(';')[0],setCookie};
 }
 async function start(n){
  const email='person'+n+'@example.com';
  await api('request-code',{email});
  return {login:'user'+n,email,code:inbox.get(email),password:randomUUID(),profile:{name:'Друг '+n,goal:100,avatar:2}};
 }
 return {api,start,dbPath,inbox,advance:n=>time+=n};
}
test('Письмо с кодом регистрации сохраняет ведущие нули и не содержит пароля',async()=>{
 let message;
 const env={SMTP_HOST:'smtp.example.org',SMTP_PORT:'465',SMTP_USER:'mail',SMTP_PASS:'private-test-value',SMTP_FROM:'club@example.org'};
 const deliver=smtpDelivery(env,options=>{
  assert.equal(options.secure,true);
  assert.equal(options.requireTLS,true);
  return {sendMail:async data=>{message=data}};
 });
 await deliver('friend@example.org','001234');
 assert.equal(message.to,'friend@example.org');
 assert.match(message.text,/\n001234\n/);
 assert.match(message.text,/10 минут/);
 assert.doesNotMatch(JSON.stringify(message),/private-test-value|[\u2013\u2014]/);
});
test('Регистрация в два шага, два способа входа и защищённый сеанс на 30 дней',async t=>{
 const {api,inbox,advance}=await fixture(t);
 const email='friend.with.a.long.address@example.com',login='Друг_42',password=randomUUID();
 assert.equal((await api('request-code',{email,login:'х'})).status,400);
 assert.equal(inbox.size,0);
 assert.equal((await api('request-code',{email,login})).status,200);
 const code=inbox.get(email);
 assert.match(code,/^\d{6}$/);
 assert.equal((await api('request-code',{email,login})).status,429);
 assert.equal((await api('state')).data.me,null);
 const fields={email,login,password};
 assert.equal((await api('verify',{...fields,code:'bad'})).status,401);
 const saved=await api('verify',{...fields,code});
 assert.equal(saved.status,200);
 assert.equal(saved.data.people[0].name,login);
 assert.equal(saved.data.people[0].email,undefined);
 assert.match(saved.setCookie,/^__Host-pushups=.+; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=2592000$/);
 assert.equal((await api('verify',{...fields,code})).status,401);
 // Login availability is only disclosed after the caller has confirmed their email.
 assert.equal((await api('request-code',{email:'second@example.com',login})).status,200);
 const member=saved.data.me;
 assert.equal((await api('state',null,saved.cookie)).data.me,member);
 await api('logout',{},saved.cookie);
 assert.equal((await api('state',null,saved.cookie)).data.me,null);
 const byEmail=await api('login',{login:' '+email.toUpperCase()+' ',password});
 assert.equal(byEmail.data.me,member);
 assert.equal((await api('login',{login:login.toUpperCase(),password})).data.me,member);
 assert.equal((await api('login',{email,password})).data.me,member);
 advance(29*86400000);
 assert.equal((await api('state',null,byEmail.cookie)).data.me,member);
 advance(86400000);
 assert.equal((await api('state',null,byEmail.cookie)).data.me,null);
});
test('Почта и логин делят лимит попыток. Неверный пароль не выдаёт существование почты',async t=>{
 const {api,start,advance}=await fixture(t);
 const a=await start(1);
 await api('verify',a);
 const wrong=async login=>api('login',{login,password:'incorrect-password'});
 const unknown=await wrong('no-such-user@example.com');
 assert.equal(unknown.status,401);
 for(let i=0;i<8;i++){
  const result=await wrong(i%2?a.email:a.login);
  assert.equal(result.status,401);
  assert.deepEqual(result.data,unknown.data);
  assert.equal(result.cookie,undefined);
 }
 assert.equal((await api('login',{login:a.email,password:a.password})).status,429);
 advance(900001);
 assert.equal((await api('login',{login:a.email,password:a.password})).status,200);
});
test('Повторная отправка через минуту, прежний код остаётся рабочим при сбое почты',async t=>{
 let canSend=true;
 const {api,inbox,advance}=await fixture(t,async()=>{if(!canSend)throw Error('SMTP unavailable')});
 const email='invite@example.com',login='panda',password=randomUUID();
 const send=()=>api('request-code',{email,login});
 const checkCode=code=>api('verify',{email,login,password,code});
 assert.equal((await send()).status,200);
 const first=inbox.get(email);
 advance(59999);
 assert.equal((await send()).status,429);
 advance(1);
 assert.equal((await send()).status,200);
 const next=inbox.get(email);
 if(first!==next)assert.equal((await checkCode(first)).status,401);
 advance(60000);canSend=false;
 assert.equal((await send()).status,503);
 assert.equal((await checkCode(next)).status,200);
});
test('Пять ошибок аннулируют код. Локальный HTTP доступен только для временной базы',async t=>{
 const {api,start}=await fixture(t);
 const entry=await start(1);
 for(let i=0;i<5;i++)assert.equal((await api('verify',{...entry,code:'bad'})).status,401);
 assert.equal((await api('verify',entry)).status,401);
 for(const [dbPath,origin] of [[':memory:','http://example.org'],['club.sqlite','http://127.0.0.1:3388']]){
  assert.throws(()=>createClub({open:true,dbPath,origin,deliver:async()=>{}}),/PUBLIC_ORIGIN/);
 }
});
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
test('Восемь мест, даже если девятый код получен до заполнения клуба',async t=>{
 const {api,start}=await fixture(t);
 const accounts=await Promise.all(Array.from({length:9},(_,n)=>start(n)));
 for(const a of accounts.slice(0,7))assert.equal((await api('verify',a)).status,200);
 assert.equal((await api('state')).data.full,false);
 const last=await Promise.all(accounts.slice(7).map(a=>api('verify',a)));
 assert.equal(last.filter(r=>r.status===200).length,1);
 const loser=last.findIndex(r=>r.status!==200);
 assert.ok([409,429].includes(last[loser].status));
 assert.equal((await api('verify',accounts[7+loser])).status,409);
 const guest=(await api('state')).data;
 assert.equal(guest.full,true);
 assert.equal(guest.people,undefined);
 assert.equal((await api('request-code',{email:'another@example.com'})).status,409);
 const login=await api('login',{login:accounts[0].email,password:accounts[0].password});
 assert.equal(login.status,200);
 assert.equal(login.data.people.length,8);
 assert.equal(login.data.full,true);
 assert.equal((await api('login',{login:accounts[0].login,password:accounts[0].password})).status,200);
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
