import {createServer} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {promisify} from 'node:util';
import {scrypt,createHash,randomInt,randomUUID,randomBytes,timingSafeEqual} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {mkdirSync,existsSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import nodemailer from 'nodemailer';

const directory=dirname(fileURLToPath(import.meta.url));
const root=resolve(directory,'../web/dist');
const download=resolve(directory,'push-ups-Setup.exe');
const hash=s=>createHash('sha256').update(s).digest('hex');
const cookieName='__Host-pushups';
const lifetime=30*24*3600;
const clubCapacity=8;
const fullMessage=`В клубе уже ${clubCapacity} участников.`;
const normalize=v=>typeof v==='string'?v.toLowerCase().trim():'';
const validEmail=s=>s.length<=254&&/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(s);
const allowedType={js:'text/javascript',html:'text/html',css:'text/css',svg:'image/svg+xml',woff2:'font/woff2',webp:'image/webp',txt:'text/plain'};
class Problem extends Error {
  constructor(status,message){super(message);this.status=status}
}
function check(condition,message='Проверь данные.',status=400){if(!condition)throw new Problem(status,message)}
function validSet(s,today) {
 return s && Number.isInteger(s.reps)&&s.reps>=1&&s.reps<=9999
   && typeof s.day==='string' && /^20\d{2}-\d\d-\d\d$/.test(s.day) && s.day<=today
   && !isNaN(Date.parse(s.day)) && new Date(s.day).toISOString().slice(0,10)===s.day
   && typeof s.time==='string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s.time);
}
async function body(req,limit){
 check(req.headers['content-type']?.split(';')[0]==='application/json','Нужен JSON.',415);
 const chunks=[];let size=0;
 for await(const part of req){size+=part.length;check(size<=limit,'Файл слишком большой.',413);chunks.push(part)}
 try{const data=JSON.parse(Buffer.concat(chunks).toString());if(data&&typeof data==='object'&&!Array.isArray(data))return data}catch{}
 throw new Problem(400,'Не удалось прочитать данные.');
}

const derive=promisify(scrypt);
const validatePassword=p=>check(typeof p==='string'&&p.length>=10&&p.length<=128&&p.trim().length>=10,'Пароль должен содержать от 10 до 128 символов.');
const loginKey=value=>normalize(value).normalize('NFKC');
const validLogin=value=>/^[а-яёa-z0-9][а-яёa-z0-9._-]{2,23}$/u.test(value);
function validateLogin(login){
 check(validLogin(login),'Логин от 3 до 24 символов. Подойдут буквы, цифры, точка, дефис и подчёркивание.');
}
const hex=()=>randomBytes(16).toString('hex');
async function keyFor(password,salt){
 return derive(password,Buffer.from(salt,'hex'),32,{N:32768,r:8,p:3,maxmem:48*1024*1024});
}

export function createClub({dbPath,origin,emails=[],deliver,timezone='Europe/Minsk',now=Date.now,setup=false,open=false}){
 const invited=new Set(emails.map(normalize).filter(Boolean));
 const preview=dbPath===':memory:'&&/^http:\/\/127\.0\.0\.1:\d+$/.test(origin);
 if(!setup){
  if(!open&&(!invited.size||invited.size>clubCapacity||![...invited].every(validEmail)))throw Error(`Укажи от 1 до ${clubCapacity} адресов в CLUB_EMAILS.`);
  if(!origin||new URL(origin).origin!==origin||(!preview&&!origin.startsWith('https://')))throw Error('Нужен PUBLIC_ORIGIN в формате https://имя-домена без завершающего слеша.');
  if(typeof deliver!=='function')throw Error('Не настроена отправка почты.');
 }
 const permitted=email=>open||invited.has(email);
 const calendar=new Intl.DateTimeFormat('sv-SE',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'});
 const day=()=>calendar.format(now());
 if(dbPath!==':memory:')mkdirSync(dirname(dbPath),{recursive:true,mode:0o700});
 const db=new DatabaseSync(dbPath);
 db.exec(`PRAGMA journal_mode=WAL;
   PRAGMA foreign_keys=ON;
   PRAGMA busy_timeout=3000;
   CREATE TABLE IF NOT EXISTS members(
     id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, avatar INTEGER NOT NULL,
     goal INTEGER NOT NULL CHECK(goal BETWEEN 1 AND 9999), joined TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS sessions(
     digest TEXT PRIMARY KEY, member TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
     expires INTEGER NOT NULL);
   CREATE TABLE IF NOT EXISTS credentials(
     member TEXT PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,
     login TEXT UNIQUE NOT NULL, salt TEXT NOT NULL, verifier BLOB NOT NULL);
   CREATE TABLE IF NOT EXISTS islands(
     device TEXT PRIMARY KEY, digest TEXT UNIQUE NOT NULL, member TEXT NOT NULL REFERENCES members(id)
     ON DELETE CASCADE, paired INTEGER NOT NULL);
   CREATE TABLE IF NOT EXISTS workouts(
     member TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE, id TEXT NOT NULL,
     day TEXT NOT NULL, time TEXT NOT NULL, reps INTEGER NOT NULL CHECK(reps BETWEEN 1 AND 9999),
     device TEXT, PRIMARY KEY(member,id));
   CREATE INDEX IF NOT EXISTS on_day ON workouts(member,day);
   CREATE TABLE IF NOT EXISTS imports(member TEXT NOT NULL REFERENCES members(id),
     device TEXT NOT NULL, revision INTEGER NOT NULL, PRIMARY KEY(member,device));`);
 const query=sql=>db.prepare(sql);
 db.exec('DELETE FROM sessions WHERE member NOT IN (SELECT member FROM credentials)');
 const getCredentials=query('SELECT * FROM credentials WHERE login=?');
 const credentialsByEmail=query('SELECT c.* FROM members m JOIN credentials c ON c.member=m.id WHERE m.email=?');
 const fakeSalt=hex();
 const attempts=new Map();
 let authBusy=false;
 async function deriveOnce(password,salt){
   check(!authBusy,'Вход занят. Попробуй через пару секунд.',429);
   authBusy=true;
   try{return await keyFor(password,salt)}finally{authBusy=false}
 }
 function throttle(key){
   const t=now();
   for(const [k,x] of attempts)if(x.until<=t)attempts.delete(k);
   for(const [id,max] of [['*',60],[key,8]]){
    const limit=attempts.get(id)||{until:t+900000,count:0};
    check(limit.count<max,'Слишком много попыток. Попробуй через 15 минут.',429);
    limit.count++;attempts.set(id,limit);
   }
 }
 const codes=new Map(), links=new Map();
 const countMembers=query('SELECT COUNT(*) AS n FROM members');
 const full=()=>countMembers.get().n>=clubCapacity;
 let sends=[];
 function validateProfile({name,avatar,goal}){
    check(typeof name==='string'&&name.trim().length>=1&&name.trim().length<=20&&!/[\u0000-\u001f]/.test(name),'Введи имя от 1 до 20 символов.');
    check(Number.isInteger(avatar)&&avatar>=0&&avatar<10&&Number.isInteger(goal)&&goal>=1&&goal<=9999,'Выбери аватар и цель от 1 до 9999.');
 }
 const validDevice=d=>typeof d==='string'&&/^[a-f0-9]{32}$/.test(d);
 const requests=new Map();
 // One server process writes this database. Never reuse a revision after a restart.
 let revision=randomUUID();
 const changed=()=>{revision=randomUUID()};
 const health=query('SELECT 1 FROM members LIMIT 1');
 const getSession=query('SELECT m.* FROM sessions s JOIN members m ON m.id=s.member WHERE s.digest=? AND s.expires>?');
 function reserveDelivery(email){
  const t=now();
  sends=sends.filter(ts=>ts>t-3600000);
  check(sends.length<35,'Слишком много запросов на отправку писем. Попробуй позже.',429);
  for(const [k,v] of requests)if(v.at(-1)<=t-3600000)requests.delete(k);
  for(const [k,v] of codes)if(v.expires<=t)codes.delete(k);
  const times=(requests.get(email)||[]).filter(ts=>ts>t-3600000);
  check(times.length<5,'Можно получить до пяти кодов за час. Попробуй позже.',429);
  check(t-(times.at(-1)??-Infinity)>=60000,'Новый код можно запросить через минуту после предыдущего.',429);
  sends.push(t);requests.set(email,[...times,t]);
 }
 function state(me){
  const today=day();
  if(!me)return {me:null,today,open,full:open&&full()};
  const people=query('SELECT * FROM members ORDER BY rowid').all().filter(p=>permitted(p.email)).map(p=>{
   const sets=query('SELECT id,day,time,reps,device IS NOT NULL AS island FROM workouts WHERE member=? ORDER BY day,time').all(p.id);
   return {id:p.id,name:p.name,avatar:p.avatar,goal:p.goal,joined:p.joined,sets};
  });
  const devices=query('SELECT substr(device,1,8) AS tag,paired FROM islands WHERE member=? ORDER BY paired').all(me.id);
  return {me:me.id,login:query('SELECT login FROM credentials WHERE member=?').get(me.id)?.login,people,today,devices,open,full:open&&full(),download:existsSync(download)};
 }
 function readMember(req){
   const digest=hash((req.headers.cookie||'').split(';').map(v=>v.trim()).find(v=>v.startsWith(cookieName+'='))?.slice(cookieName.length+1)||'');
   const me=getSession.get(digest,now());
   return {me:me&&permitted(me.email)?me:null,digest};
 }
 function reimport(member,data){
   const {device,revision,sets}=data, today=day();
   check(typeof device==='string'&&/^[a-f0-9]{32}$/.test(device)&&Number.isSafeInteger(revision)&&revision>=0);
   check(Array.isArray(sets)&&sets.length<=15000&&sets.every(s=>validSet(s,today)&&typeof s.id==='string'&&/^[a-f0-9]{32}$/.test(s.id)),'Выбери корректный журнал островка без будущих дат.');
   check(new Set(sets.map(s=>s.id)).size===sets.length,'В журнале повторяются подходы.');
   const old=query('SELECT revision FROM imports WHERE member=? AND device=?').get(member,device);
   check(!old||old.revision<=revision,'В клубе уже есть более свежая версия.',409);
   if(old?.revision===revision)return;
   db.exec('BEGIN IMMEDIATE');
   try{
    query('DELETE FROM workouts WHERE member=? AND device=?').run(member,device);
    const insert=query('INSERT INTO workouts(member,id,day,time,reps,device) VALUES(?,?,?,?,?,?)');
    for(const s of sets)insert.run(member,device+'-'+s.id,s.day,s.time,s.reps,device);
    query('INSERT OR REPLACE INTO imports(member,device,revision) VALUES(?,?,?)').run(member,device,revision);
    db.exec('COMMIT');
   }catch(error){db.exec('ROLLBACK');throw error}
 }
 const server=createServer(async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'; img-src 'self' data:");
  const respond=(data,code=200)=>{res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data))};
  const setCookie=(value,ttl)=>res.setHeader('Set-Cookie',cookieName+'='+value+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age='+ttl);
  try{
   if(preview)check(req.socket.remoteAddress==='127.0.0.1'&&'http://'+req.headers.host===origin,'Открой локальный адрес клуба.',403);
   const path=(req.url||'/').split('?')[0];
   if(path==='/healthz'&&req.method==='GET'){
    health.get();
    return respond({ok:true,service:'push-ups',mode:setup?'setup':'club',database:'ok'});
   }
   if(path==='/download/windows'){
    check(!setup&&req.method==='GET'&&readMember(req).me,'Сначала войди в клуб.',401);
    const bytes=await readFile(download);
    res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Disposition':'attachment; filename="push-ups-Setup.exe"','Content-Length':bytes.length});
    return res.end(bytes);
   }
   if(!path.startsWith('/api/')){
    const file=path==='/'?'/index.html':path;
    const type=allowedType[file.split('.').at(-1)];
    check(['GET','HEAD'].includes(req.method)&&/^\/(assets\/)?[\w-]+\.[\w]+$/.test(file)&&typeof type==='string','Не найдено.',404);
    let bytes=await readFile(root+file);
    if(file==='/mode.js')bytes=Buffer.concat([bytes,Buffer.from("\nwindow.PUSH_MODE='club';\n")]);
    res.writeHead(200,{'Content-Type':type,'Content-Length':bytes.length});res.end(bytes);return;
   }
   check(req.headers['x-push-ups']==='1','Открой сайт клуба.',403);
   if(setup){
    if(path==='/api/state'&&req.method==='GET')return respond({me:null,today:day(),setup:true});
    return respond({error:'Регистрация откроется после настройки клуба.'},503);
   }
   // A paired desktop can only publish its own journal and read its owner's daily goal.
   if(path==='/api/island/pair'||path==='/api/island/sync'||path==='/api/island/unlink'){
    check(req.method==='POST'&&!req.headers.origin,'Нужен островок Windows.',403);
    const data=await body(req,path.endsWith('/sync')?2500000:2048);
    check(validDevice(data.device),'Проверь идентификатор устройства.');
    const device=data.device;
    if(path.endsWith('/pair')){
     const key=hash(String(data.code||'').toUpperCase().replace(/[\s-]/g,''));
     const link=links.get(key);
     check(link&&link.expires>now(),'Код неверный или устарел.',401);
     links.delete(key);
     const previous=query('SELECT member FROM islands WHERE device=?').get(device);
     check(!previous||previous.member===link.member,'Отключи островок от предыдущего профиля.',409);
     check(previous||query('SELECT count(*) AS n FROM islands WHERE member=?').get(link.member).n<5,'Отключи один из старых островков.',409);
     const token=randomBytes(32).toString('base64url');
     query('INSERT OR REPLACE INTO islands VALUES(?,?,?,?)').run(device,hash(token),link.member,now());
     changed();
     return respond({token});
    }
    const token=(req.headers.authorization||'').match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];
    const owner=token&&query('SELECT m.* FROM islands i JOIN members m ON m.id=i.member WHERE i.device=? AND i.digest=?').get(device,hash(token));
    check(owner&&permitted(owner.email),'Подключи островок заново.',401);
    if(path.endsWith('/unlink')){
     query('DELETE FROM islands WHERE device=?').run(device);
     changed();return respond({ok:true});
    }
    const last=query('SELECT revision FROM imports WHERE member=? AND device=?').get(owner.id,device)?.revision;
    if(data.sets!==undefined&&last!==data.revision){
     reimport(owner.id,data);
     changed();
    }else if(last!==data.revision)return respond({resend:true});
    const today=day();
    const extra=query('SELECT coalesce(sum(reps),0) AS n FROM workouts WHERE member=? AND day=? AND (device IS NULL OR device<>?)').get(owner.id,today,device).n;
    return respond({goal:owner.goal,name:owner.name,avatar:owner.avatar,today,extra,revision:data.revision});
   }
   const {me,digest}=readMember(req);
   if(path==='/api/state'&&req.method==='GET'){
    // Validate membership before honoring a conditional read. The day affects streaks.
    const tag='"'+hash([revision,day(),me?.id||'guest'].join('|'))+'"';
    res.setHeader('ETag',tag);
    if(req.headers['if-none-match']===tag){res.writeHead(304);res.end();return}
    return respond(state(me));
   }
   check(req.method==='POST'&&req.headers.origin===origin,'Открой сайт клуба.',403);
   const input=await body(req,path==='/api/import'&&me?2000000:2048);
   const email=normalize(input.email);
   function startSession(member,welcome=false){
    const token=randomBytes(32).toString('base64url');
    query('DELETE FROM sessions WHERE expires<=?').run(now());
    query('INSERT INTO sessions VALUES(?,?,?)').run(hash(token),member.id,now()+lifetime*1000);
    setCookie(token,lifetime);
    return respond({...state(member),welcome});
   }
   if(path==='/api/login'){
    const raw=normalize(input.login??input.email);
    const byEmail=raw.includes('@');
    const identifier=byEmail?raw:loginKey(raw);
    const bad='Не удалось войти. Проверь оба поля.';
    check((byEmail?validEmail(identifier):validLogin(identifier))&&typeof input.password==='string'&&input.password.length<=128,bad,401);
    const auth=(byEmail?credentialsByEmail:getCredentials).get(identifier);
    // Both ways of signing in must share the same attempt limit.
    const attemptKey=auth?.login??identifier;
    throttle(attemptKey);
    const key=await deriveOnce(input.password,auth?.salt||fakeSalt);
    const valid=timingSafeEqual(auth?.verifier||Buffer.alloc(32),key);
    const member=auth&&query('SELECT * FROM members WHERE id=?').get(auth.member);
    check(valid&&member&&permitted(member.email),bad,401);
    attempts.delete(attemptKey);
    return startSession(member);
   }
   if(path==='/api/request-code'){
    check(validEmail(email),'Введи адрес электронной почты.');
    if(open&&full())throw new Problem(409,fullMessage);
    if(input.login!==undefined)validateLogin(loginKey(input.login));
    if(permitted(email)){
     reserveDelivery(email);
     const code=String(randomInt(1000000)).padStart(6,'0');
     const entry={code:Buffer.from(code),expires:now()+600000,attempts:5};
     const previous=codes.get(email);
     codes.set(email,entry);
     try{await deliver(email,code)}catch{
       if(codes.get(email)===entry){
        if(previous&&previous.expires>now())codes.set(email,previous);
        else codes.delete(email);
       }
       throw new Problem(503,'Почта временно недоступна. Попробуй через минуту.');
     }
    }
    return respond({ok:true});
   }
   if(path==='/api/verify'){
    const entry=codes.get(email);
    const message='Код неверный или устарел. Проверь последнее письмо или запроси новый код.';
    check(permitted(email)&&entry&&entry.expires>now()&&entry.attempts>0,message,401);
    entry.attempts--;
    check(typeof input.code==='string'&&/^\d{6}$/.test(input.code)&&timingSafeEqual(entry.code,Buffer.from(input.code)),message,401);
    const login=loginKey(input.login);
    validateLogin(login);
    validatePassword(input.password);
    const profile=input.profile===undefined?{name:input.login.trim().slice(0,20),avatar:1,goal:100}:input.profile;
    check(profile&&typeof profile==='object','Заполни профиль.');
    validateProfile(profile);
    const old=query('SELECT * FROM members WHERE email=?').get(email);
    check(!old||!query('SELECT member FROM credentials WHERE member=?').get(old.id),'Эта почта уже зарегистрирована. Открой вход.',409);
    check(!getCredentials.get(login),'Этот логин занят. Выбери другой.',409);
    const salt=hex();
    const verifier=await deriveOnce(input.password,salt);
    check(codes.get(email)===entry&&entry.expires>now(),message,401);
    check(!getCredentials.get(login),'Этот логин занят.',409);
    codes.delete(email);
    const id=old?.id||randomUUID();
    db.exec('BEGIN IMMEDIATE');
    try{
     // Codes never reserve seats. Check again under the write lock after hashing.
     check(old||!full(),fullMessage,409);
     if(!old)query('INSERT INTO members VALUES(?,?,?,?,?,?)').run(id,email,profile.name.trim(),profile.avatar,profile.goal,day());
     query('INSERT INTO credentials VALUES(?,?,?,?)').run(id,login,salt,verifier);
     db.exec('COMMIT');
    }catch(error){db.exec('ROLLBACK');throw error}
    changed();
    return startSession(query('SELECT * FROM members WHERE id=?').get(id),true);
   }
   if(path==='/api/logout'){
    if(me)for(const [k,l] of links)if(l.member===me.id)links.delete(k);
    query('DELETE FROM sessions WHERE digest=?').run(digest);setCookie('',0);return respond({ok:true});
   }
   check(me,'Войди в клуб ещё раз.',401);
   if(path==='/api/password'){
    const auth=query('SELECT * FROM credentials WHERE member=?').get(me.id);
    validatePassword(input.password);
    check(typeof input.current==='string'&&input.current.length<=128);
    throttle(auth.login);
    check(timingSafeEqual(auth.verifier,await deriveOnce(input.current,auth.salt)),'Старый пароль не подошёл.',400);
    const salt=hex(),verifier=await deriveOnce(input.password,salt);
    check(getSession.get(digest,now()),'Войди снова.',401);
    query('UPDATE credentials SET salt=?,verifier=? WHERE member=?').run(salt,verifier,me.id);
    query('DELETE FROM sessions WHERE member=? AND digest<>?').run(me.id,digest);
    attempts.delete(auth.login);return respond({ok:true});
   }
   if(path==='/api/pair-code'){
    for(const [k,l] of links)if(l.member===me.id||l.expires<=now())links.delete(k);
    const code=randomBytes(6).toString('hex').toUpperCase();
    links.set(hash(code),{member:me.id,expires:now()+300000});
    return respond({code:code.slice(0,6)+'-'+code.slice(6)});
   }
   if(path==='/api/disconnect'){
    check(typeof input.tag==='string'&&/^[0-9a-f]{8}$/.test(input.tag));
    check(query('DELETE FROM islands WHERE member=? AND substr(device,1,8)=?').run(me.id,input.tag).changes===1,'Островок уже отключён.',404);
   }else if(path==='/api/profile'){
    const {name,avatar,goal}=input;
    validateProfile(input);
    query('UPDATE members SET name=?,avatar=?,goal=? WHERE id=?').run(name.trim(),avatar,goal,me.id);
   }else if(path==='/api/add'){
    const today=day();
    check(input.day===today,'Новый подход можно записать только за сегодня.');
    check(validSet(input,today),'Проверь время и количество отжиманий.');
    query('INSERT INTO workouts(member,id,day,time,reps) VALUES(?,?,?,?,?)').run(me.id,randomUUID(),input.day,input.time,input.reps);
   }else if(path==='/api/split'){
    const {id,total,first}=input;
    check(typeof id==='string'&&Number.isInteger(first)&&Number.isInteger(total)&&first>0&&first<total,'Проверь число повторений.');
    const entry=query('SELECT day,time,reps FROM workouts WHERE member=? AND id=? AND device IS NULL').get(me.id,id);
    check(entry&&entry.day===day()&&entry.reps===total,'Подход изменился или недоступен. Обнови дневник.',409);
    db.exec('BEGIN IMMEDIATE');
    try{
     query('UPDATE workouts SET reps=? WHERE member=? AND id=?').run(first,me.id,id);
     query('INSERT INTO workouts(member,id,day,time,reps) VALUES(?,?,?,?,?)').run(me.id,randomUUID(),entry.day,entry.time,total-first);
     db.exec('COMMIT');
    }catch(error){db.exec('ROLLBACK');throw error}
   }else if(path==='/api/remove'){
    check(typeof input.id==='string'&&query('DELETE FROM workouts WHERE device IS NULL AND member=? AND id=?').run(me.id,input.id).changes===1,'Подход не найден.',404);
   }else if(path==='/api/import')reimport(me.id,input);
   else throw new Problem(404,'Не найдено.');
   changed();
   respond(state(me));
  }catch(error){
   if(error instanceof Problem)respond({error:error.message},error.status);
   else if(error.code==='ENOENT')respond({error:'Не найдено.'},404);
   else {console.error('Не удалось выполнить операцию',error.code||error.name);respond({error:'Сбой на сервере. Повтори попытку.'},500)}
  }
 });
 server.requestTimeout=30000;
 server.headersTimeout=15000;
 server.on('close',()=>db.close());
 return server;
}

export function smtpDelivery(env,createTransport=nodemailer.createTransport){
 for(const k of ['SMTP_HOST','SMTP_USER','SMTP_PASS','SMTP_FROM'])if(!env[k])throw Error('Не задан '+k);
 const port=Number(env.SMTP_PORT||587);
 if(![465,587].includes(port))throw Error('Для почты нужен порт 465 или 587.');
 const transport=createTransport({host:env.SMTP_HOST,port,secure:port===465,requireTLS:true,auth:{user:env.SMTP_USER,pass:env.SMTP_PASS},disableFileAccess:true,disableUrlAccess:true,connectionTimeout:15000});
 return (to,code)=>transport.sendMail({from:env.SMTP_FROM,to,subject:'Подтверждение почты в push-ups',text:`Твой код для регистрации в push-ups\n\n${code}\n\nОн действует 10 минут. Никому его не сообщай.\nЕсли ты не регистрировался, просто пропусти это письмо.`});
}

export function configuredClub(env){
 const settings={dbPath:resolve(env.DB_PATH||'data/club.sqlite'),timezone:env.CLUB_TZ||'Europe/Minsk'};
 if(env.CLUB_MODE==='setup')return createClub({...settings,setup:true});
 if(env.CLUB_MODE && env.CLUB_MODE!=='club')throw Error('Неизвестный режим CLUB_MODE.');
 const open=env.CLUB_REGISTRATION==='open';
 const deliver=smtpDelivery(env);
 for(const k of ['PUBLIC_ORIGIN',...(open?[]:['CLUB_EMAILS'])])if(!env[k])throw Error('Не задан '+k);
 return createClub({...settings,origin:env.PUBLIC_ORIGIN,open,emails:(env.CLUB_EMAILS||'').split(','),deliver});
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const server=configuredClub(process.env);
 server.listen(Number(process.env.PORT||3387),'127.0.0.1',()=>console.log('push-ups работает на 127.0.0.1:'+server.address().port));
 for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>server.close());
}
