import {test} from 'node:test';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {createClub} from '../cloud/server.mjs';

const origin='https://club.example.com';
const a='a@example.com', b='b@example.com';
async function setup(t){
 let time=Date.parse('2026-12-15T10:00:00Z');
 const sent=new Map();
 const server=createClub({emails:[a,b],dbPath:':memory:',origin,now:()=>time,deliver:async(email,code)=>sent.set(email,code)});
 server.listen(0,'127.0.0.1');
 await once(server,'listening');
 t.after(()=>server.close());
 const url='http://127.0.0.1:'+server.address().port;
 async function call(path,body,cookie=''){
  const headers={'X-Push-Ups':'1',Origin:origin,Cookie:cookie,'Content-Type':'application/json'};
  const r=await fetch(url+'/api/'+path,{method:body?'POST':'GET',headers,body:JSON.stringify(body)});
  return {status:r.status,data:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};
 }
 async function join(email){
   assert.equal((await call('request-code',{email})).status,200);
   const r=await call('verify',{email,code:sent.get(email),login:'id_'+email[0],password:crypto.randomUUID(),profile:{name:'Игрок',goal:100,avatar:1}});
   assert.equal(r.status,200);assert.equal(r.data.welcome,true);
   return r.cookie;
 }
 return {url,call,join,sent,advance:ms=>time+=ms};
}
test('Сервер раздаёт сайт клуба и не отдаёт записи до входа',async t=>{
 const {url,call}=await setup(t);
 assert.match(await (await fetch(url+'/mode.js')).text(),/PUSH_MODE='club'/);
 assert.match(await (await fetch(url+'/')).text(),/<title>push-ups<\/title>/);
 assert.equal((await call('state')).data.me,null);
});
test('Письмо получает только приглашённый участник, код одноразовый, выход завершает сеанс',async t=>{
 const {call,join,sent}=await setup(t);
 await call('request-code',{email:'visitor@example.com'});
 assert.equal(sent.size,0);
 const auth=await join(a);
 assert.equal((await call('verify',{email:a,code:sent.get(a)})).status,401);
 const state=(await call('state',undefined,auth)).data;
 assert.equal(state.people.length,1);assert.equal(state.people[0].email,undefined);
 await call('logout',{},auth);
 assert.equal((await call('state',undefined,auth)).data.me,null);
});
test('Код теряет силу через десять минут',async t=>{
 const {call,sent,advance}=await setup(t);
 await call('request-code',{email:a});advance(601000);
 assert.equal((await call('verify',{email:a,code:sent.get(a)})).status,401);
});
test('Участники видят общий зачёт, каждый меняет только свои записи',async t=>{
 const {call,join}=await setup(t);
 const alex=await join(a),nat=await join(b);
 const set={time:'11:05',day:'2026-12-15',reps:21};
 await call('profile',{name:'Саша',goal:150,avatar:2},alex);
 const r=await call('add',set,alex);
 assert.equal(r.status,200);
 const people=(await call('state',undefined,nat)).data.people;
 assert.equal(people[0].name,'Саша');assert.equal(people[0].sets[0].reps,21);
 const id=people[0].sets[0].id;
 assert.equal((await call('remove',{id},nat)).status,404);
 assert.equal((await call('remove',{id},alex)).status,200);
 for(const input of [{...set,reps:-2},{...set,reps:2.5},{...set,day:'2026-12-14'},{...set,day:'2026-12-16'},{...set,day:'2026-02-31'}])
  assert.equal((await call('add',input,alex)).status,400);
});
test('Повторная загрузка с островка не удваивает подход и не меняет записи с телефона',async t=>{
 const {call,join}=await setup(t);
 const login=await join(a);
 const entry={time:'08:05',day:'2026-12-14',reps:15};
 assert.equal((await call('add',{...entry,day:'2026-12-15'},login)).status,200);
 const batch={device:'a'.repeat(32),revision:1,sets:[{...entry,id:'b'.repeat(32)}]};
 for(let i=0;i<2;i++)assert.equal((await call('import',batch,login)).data.people[0].sets.length,2);
 const r=await call('import',{...batch,revision:2,sets:[]},login);
 assert.equal(r.data.people[0].sets.length,1);
 assert.equal((await call('import',batch,login)).status,409);
});
test('Можно разделить только свой сегодняшний подход с сохранением суммы',async t=>{
 const {call,join,advance}=await setup(t);
 const one=await join(a),two=await join(b);
 const add=()=>call('add',{day:'2026-12-15',time:'13:10',reps:40},one);
 const id=(await add()).data.people[0].sets[0].id;
 const input={id,total:40,first:20};
 assert.equal((await call('split',input,two)).status,409);
 for(const first of [0,40,1.5,-1])assert.equal((await call('split',{...input,first},one)).status,400);
 const result=await call('split',input,one);
 assert.deepEqual(result.data.people[0].sets.map(s=>s.reps),[20,20]);
 assert.equal((await call('split',input,one)).status,409);
 advance(86400000);
 assert.equal((await call('split',{...input,total:20,first:10},one)).status,409);
 assert.equal((await add()).status,400);
});
test('Петух, утка и свинка сохраняются в профиле',async t=>{
 const {call,join}=await setup(t);
 const auth=await join(a);
 for(const avatar of [7,8,9,10]){
  const result=await call('profile',{name:'Игрок',goal:100,avatar},auth);
  if(avatar===10)assert.equal(result.status,400);
  else assert.equal(result.data.people[0].avatar,avatar);
 }
});
