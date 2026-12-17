'use strict';
const {icon,avatar,pic}=Art;
const {date,key,pad,shift,period,metrics,rank,wins,plural}=Stats;
const $=q=>document.querySelector(q);
const escapeText=s=>String(s).replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const number=n=>n.toLocaleString('ru-RU');
const dayLabel=d=>date(d).toLocaleDateString('ru-RU',{day:'numeric',month:'long'});
const daysLabel=n=>plural(n,'день','дня','дней');
const week=['Вс','Пн','Вт','Ср','Чт','Пт','Сб'];
const uid=()=>crypto.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36).slice(2);
const storage={
  read(k,fallback){try{return JSON.parse(localStorage.getItem('push.'+k))??fallback}catch{return fallback}},
  save(k,v){localStorage.setItem('push.'+k,JSON.stringify(v))}
};
const platform=window.PUSH_MODE;
const isClub=platform==='club',isIsland=platform==='island';
const localKey=isIsland?'desktop':'local';
let local=storage.read(localKey,{people:[],me:null});
let demo=storage.read('demo',null), session=null, journal=null, mode=isClub?'club':isIsland||local.me?'local':'demo';
let today=key(new Date()),people=[],me,view,selected=null,range=7,ranking=7,month=today.slice(0,7),busy=false;
const modal=$('#dialog'),main=$('#main');
let msgTimer,loading=false,setupMode=false,stateTag=null,stateGeneration=0;
function toast(message){
  $('#message').textContent=message;
  $('#message').classList.add('on');
  clearTimeout(msgTimer);
  msgTimer=setTimeout(()=>$('#message').classList.remove('on'),3600);
}
function themeLabel(){
 const dark=document.documentElement.dataset.theme==='dark';
 $('#theme').innerHTML=icon(dark?'sun':'moon',22);
 $('#theme').setAttribute('aria-label',dark?'Светлая тема':'Тёмная тема');
 $('meta[name="theme-color"]').content=dark?'#202126':'#faf9f2';
}
$('#theme').onclick=()=>changeTheme();
themeLabel();
try{
 paperRoot.dataset.accent=localStorage.getItem('push.accent')||'sun';
 paperRoot.dataset.doodles=localStorage.getItem('push.doodles')||'on';
}catch{}

function seed(){
 const data=[
  ['Саня',0,[40,75,0,85,55,90,65]],
  ['Мишка',1,[55,70,65,90,45,65,80]],
  ['Лера',2,[0,45,70,60,55,50,45]],
  ['Костя',3,[25,60,50,35,0,40,0]]
 ];
 const profiles=data.map(([name,avatar,week],i)=>{
    const sets=[];
    const values=[...Array.from({length:28},(_,j)=>(j+i*3)%6===1?0:((j*7+i*5)%14+5)*5),...week];
    if(i===0) values[9]=120;
    values.forEach((v,j)=>{
      const day=shift(today,j+1-values.length);
      const n=Math.ceil(v/35);
      for(let k=0;k<n;k++){
        const reps=Math.ceil(v/(n-k));
        sets.push({id:uid(),day,time:['08:15','11:30','15:45','19:20'][k],reps});v-=reps;
      }
    });
    return {id:'sample'+i,name,avatar,goal:100,sets,joined:shift(today,-34)};
 });
 return {people:profiles,me:'sample0',day:today};
}

async function api(path,body) {
 const opts={method:body?'POST':'GET',headers:{'X-Push-Ups':'1'},cache:'no-store'};
 if(isClub && body){stateGeneration++;stateTag=null}
 const generation=stateGeneration;
 if(path==='state'&&stateTag)opts.headers['If-None-Match']=stateTag;
 if(body){opts.body=JSON.stringify(body);opts.headers['Content-Type']='application/json'}
 const res=await fetch('./api/'+path,opts);
 if(path==='state'&&res.status===304)return null;
 const data=await res.json().catch(()=>({}));
 if(path==='state'&&res.ok){
  if(generation!==stateGeneration||busy||modal.open)return null;
  stateTag=res.headers.get('etag');
 }
 if(res.status===401 && isClub && session){session=null;modal.close();render()}
 if(!res.ok) throw new Error(data.error||'Не удалось обновить дневник. Попробуй ещё раз.');
 return data;
}
function syncState(){
 const data=mode==='club'?session:mode==='demo'?demo:local;
 people=data.people.map(p=>{
   const linked=journal?.link?.linked&&journal.link.goal;
   const player=(p.id==='island'&&journal)?{...p,sets:journal.sets,baseline:journal.baseline,
      ...(linked?{name:journal.link.name,avatar:journal.link.avatar,goal:journal.link.goal}:{})}:p;
   const m=metrics(player,today);
   if(p.id==='island'&&linked&&journal.link.today===today&&journal.link.extra){
     m.today+=journal.link.extra;m.days[today]=m.today;m.all+=journal.link.extra;m.bestDay=Math.max(m.bestDay,m.today);
   }
   return {...player,m};
 });
 me=people.find(p=>p.id===data.me)||people[0];
 view=people.find(p=>p.id===selected)||me;
}
function navigation(){
 const current=page();
 $('#nav').innerHTML=[['home','home','Обзор'],['calendar','calendar','Календарь'],['friends','group','Друзья']].map(([id,sym,label])=>
  `<a href="#${id}" ${current===id?'aria-current="page"':''}>${icon(sym,20)}${label}</a>`).join('');
}
function page(){return ['calendar','friends','profile'].includes(location.hash.slice(1))?location.hash.slice(1):'home'}
function dashboard(preview){
 const done=view.m.today,goal=view.goal;
 const label=done>=goal?(done>goal?'Сверх цели +'+number(done-goal):'Цель выполнена!'):'Ещё '+number(goal-done)+' до цели';
 const present=dayLabel(today);
 return `<div class="dashboard"><section class="hero paper">
  <div class="score">
   <h1>Сегодня <span>${present}</span></h1>
   <div class="big ${String(done).length+String(goal).length>6?'compact':''}"><strong>${number(done)}</strong><span> / ${number(goal)}</span>
    ${preview?'':`<button class="edit" aria-label="Изменить дневную цель" data-do="edit">${icon('edit',19)}</button>`}
   </div>
   <p class="caption">${label}</p>
  </div>
  ${goalRing(done,goal)}
  ${preview?'<button class="primary lift" data-do="mine"><span>К моим подходам</span></button>':`<button class="primary lift" data-do="add"><span>${icon('plus',22)}Добавить подход</span></button>`}
 </section>${records()}${chart()}${board(false)}${history(view,today,true)}</div>`;
}
let lastPage='';
function render(){
 if(isClub&&!session){behindGate();lastPage='';return}
 if(!gate.hidden)unlock();
 navigation();syncState();
 $('#account').hidden=false;
 $('#account').innerHTML=`${avatar(me.avatar,42)}<span>${escapeText(me.name)}${mode==='demo'?'<small>Демо</small>':''}</span>${icon('down',16)}`;
 const preview=view.id!==me.id&&page()!=='profile';
 const notice=preview?`<div class="viewing">${avatar(view.avatar,36)}<b>${escapeText(view.name)}</b><button data-do="mine">Мой дневник</button></div>`:'';
 let body;
 if(page()==='home')body=dashboard(preview);
 else if(page()==='calendar')body=calendar();
 else if(page()==='profile')body=settings();
 else body=`<div class="friendsGrid">${board(true)}${friendActivity()}</div>`;
 main.innerHTML=notice+body+footer();
 if(lastPage!==page()&&!calm.matches){
  main.firstElementChild?.animate([{opacity:0},{opacity:1}],{duration:150,easing:'ease-out'});
 }
 lastPage=page();
}
function footer(){
 const label=mode==='demo'?'Демо с вымышленными результатами':mode==='club'?'push-ups.fun':isIsland?'Дневник на этом ПК':'Данные хранятся в этом браузере';
 return `<footer>${label}<span>·</span><button data-do="accountList">${mode==='demo'?(isIsland?'Вернуться к островку':local.me?'Мой профиль':'Создать свой профиль'):'Мой профиль'}</button></footer>`;
}
function records(){
 const p=view.m;
 return `<section class="paper records"><h2>Личные рекорды</h2><div class="recordGrid">
  ${[['cup','За день',p.bestDay],['arm','За подход',p.bestSet],['fire','Без пропусков',`${p.streak} ${daysLabel(p.streak)}`],['star','Побед подряд',wins(view,people,today)]].map(([image,title,val])=>`<div class="rec">${pic(image,34)}<span>${title}</span><b>${val}</b></div>`).join('')}
  </div><div class="grand"><span>Всего отжиманий</span><b>${number(p.all)}</b></div>
  ${view.baseline?`<p class="hint">Из них ${number(view.baseline)} без даты, до начала дневника.</p>`:''}
 </section>`;
}
const selector=menu;
function board(full){
 const rows=rank(people,today,ranking);
 const head=`<div class="heading"><${full?'h1':'h2'}>${pic('crown',34)}Рейтинг${full?' друзей':''}</${full?'h1':'h2'}>${selector('ranking',ranking,[[1,'Сегодня'],[7,'7 дней'],[30,'30 дней']],'Период рейтинга')}</div>`;
 const items=rows.map(({p,score,place})=>`<button class="player ${p.id===me.id?'self':''}" data-do="player" data-id="${p.id}"><span class="place p${place||0}">${place||'-'}</span>${avatar(p.avatar,40)}<span class="name">${escapeText(p.name)}${p.id===me.id?'<small>ты</small>':''}</span><b>${number(score)}</b></button>`).join('');
 return `<section class="paper board">${head}<div class="players">${items}</div>${people.length===1?'<p class="hint">Пока ты здесь один. Позови напарника или посмотри пример с друзьями.</p>':''}${full?'<p class="hint">Побеждает тот, у кого больше отжиманий. Ничья прерывает серию побед. Сегодняшний день засчитаем завтра.</p>':''}
 <button class="minor lift" data-do="invite"><span>${icon('userPlus',20)}${isClub?'Пригласить друга':mode==='demo'?(isIsland?'Мой дневник':'Создать свой профиль'):isIsland&&people.length===1?'Пример с друзьями':'Добавить друга'}</span></button></section>`;
}
function chart(){
 const days=period(today,range);
 const values=days.map(d=>view.m.days[d]||0);
 const peak=Math.max(40,...values);
 const step=peak<=100?Math.ceil(peak/20)*5:Math.ceil(peak/40)*10;
 const max=step*4;
 const lines=Array.from({length:5},(_,i)=>`<div class="line" style="bottom:${i*25}%"><span>${number(i*step)}</span></div>`).join('');
 const bars=days.map((d,i)=>{
   const v=values[i],current=d===today;
   const label=range===7?week[date(d).getDay()]:(i%5===0||current?date(d).getDate():'');
   return `<button type="button" class="column ${current?'now':''}" data-do="day" data-day="${d}" title="${dayLabel(d)} · ${v}" aria-label="${dayLabel(d)}, ${v} отжиманий">
    ${v?`<span class="bar" style="height:${100*v/max}%"><span>${v}</span></span>`:`<span class="zero">${current||d<view.m.since?'<span class="blank">-</span>':icon('close',20)}</span>`}
    <span class="tick">${label}</span></button>`;
 }).join('');
 return `<section class="paper chart"><div class="heading"><h2>${pic('graph',35)}Активность</h2>${selector('range',range,[[7,'7 дней'],[30,'30 дней']],'Период графика')}</div>
  <div class="plot ${range===30?'dense':''}">${lines}<div class="bars">${bars}</div></div>
  <div class="chartFoot"><span><i></i>Отжимания</span><span class="miss">${icon('close',17)}Без подходов</span><strong>Всего ${number(Stats.span(view.m,today,range))}</strong></div></section>`;
}
function entryActions(p,s){
 if(s.island)return '<small class="fromPC">с ПК</small>';
 if(p.id!==me.id)return '';
 const split=s.day===today&&s.reps>1?`<button class="iconBtn" title="Разделить подход" aria-label="Разделить подход в ${s.time}" data-do="split" data-id="${s.id}">${icon('split',19)}</button>`:'';
 return `<span class="entryActions">${split}<button class="iconBtn" aria-label="Удалить подход в ${s.time}" data-do="remove" data-id="${s.id}">${icon('trash',19)}</button></span>`;
}
function list(p,day){
 const entries=p.sets.filter(s=>s.day===day).sort((a,b)=>b.time.localeCompare(a.time));
 return entries.length?entries.map(s=>`<div class="entry"><time>${s.time}</time><b>${s.reps} ${plural(s.reps,'отжимание','отжимания','отжиманий')}</b>${entryActions(p,s)}</div>`).join(''):'<p class="hint">В этот день подходов пока нет.</p>';
}
function history(p,day,home){
 return `<section class="paper history"><div class="heading"><h2>${icon('history',26)}${home?'Подходы за сегодня':dayLabel(day)}</h2>${home?'<a href="#calendar">Календарь</a>':''}</div>${list(p,day)}</section>`;
}
function personPicker(){
 return selector('person',view.id,people.map(p=>[p.id,escapeText(p.name)]),'Чей календарь');
}
function calendar(){
 const first=month+'-01',d=date(first);
 const n=new Date(d.getFullYear(),d.getMonth()+1,0).getDate();
 const before=(d.getDay()+6)%7;
 const names=['Пн','Вт','Ср','Чт','Пт','Сб','Вс'];
 const joined=view.m.since;
 const cells=Array.from({length:n},(_,i)=>{
  const day=month+'-'+pad(i+1),count=view.m.days[day]||0;
  const skip=day<today&&day>=joined&&!count;
  return `<button class="calDay ${count?'active':''} ${day===today?'today':''}" data-do="day" data-day="${day}" ${day>today?'disabled':''} aria-label="${dayLabel(day)}, ${count} отжиманий"><span>${i+1}</span>${count?`<b>${count}</b>`:skip?icon('close',19):''}</button>`;
 }).join('');
 return `<div class="calendarGrid"><section class="paper calendar"><div class="heading"><h1>Календарь</h1>${personPicker()}</div>
 <div class="month"><button class="iconBtn" aria-label="Предыдущий месяц" data-do="prev">${icon('back')}</button><b>${d.toLocaleDateString('ru-RU',{month:'long',year:'numeric'})}</b><button class="iconBtn" data-do="next" aria-label="Следующий месяц" ${month>=today.slice(0,7)?'disabled':''}>${icon('next')}</button></div>
 <div class="grid7">${names.map(n=>`<b>${n}</b>`).join('')}${'<span></span>'.repeat(before)}${cells}</div>
 <p class="hint">Крестиком отмечены завершённые дни без подходов после начала дневника.</p></section>${records()}</div>`;
}
function friendActivity(){
 return `<section class="paper activity"><h2>Кто отжимался?</h2>
 <div class="dots headDots"><span>Игрок</span>${period(today,7).map(d=>`<span>${week[date(d).getDay()]}</span>`).join('')}</div>
 ${people.map(p=>`<div class="dots"><button data-do="player" data-id="${p.id}">${escapeText(p.name)}</button>${period(today,7).map(d=>{
 const v=p.m.days[d],status=v?'yes':d===today?'pending':d<p.m.since?'none':'no';
 return `<button data-do="peerday" data-id="${p.id}" data-day="${d}" class="${status}" aria-label="${escapeText(p.name)}, ${dayLabel(d)}, ${v||0}">${v|| (status==='no'?icon('close',18):'-')}</button>`}).join('')}</div>`).join('')}
 <p class="hint">Крестик отмечает дни без подходов. Прочерк ставим за сегодня и до создания профиля.</p></section>`;
}
function show(title,html){
 $('#inside').innerHTML=`<div class="heading"><h2 id="modalName">${title}</h2><button class="iconBtn" type="button" aria-label="Закрыть" data-do="close">${icon('close')}</button></div>${html}<p class="error" role="alert"></p>`;
 if(!modal.open)modal.showModal();
 const field=modal.querySelector('[autofocus]');
 if(field){field.focus();if(field.select && field.type!=='date')field.select()}
}
function localView(){
 if(local.me){mode='local';selected=null;modal.close();goHome()}
 else profile(true);
}
function account(){
 if(isClub){location.hash='profile';return}
 if(mode==='demo'){
  show('Пробный дневник',`<p>Здесь вымышленные друзья и результаты. Подходы в демо не попадут в твой дневник.</p>
   <button class="primary wide" data-do="real">${isIsland?'Вернуться к островку':local.me?'Открыть свой дневник':'Создать свой профиль'}</button>
   <button class="minor" data-do="edit">Изменить демо-профиль</button>`);return;
 }
 const list=mode==='local'?people.map(p=>`<button class="profileRow" data-do="switch" data-id="${p.id}">${avatar(p.avatar,40)}<b>${escapeText(p.name)}</b>${p.id==='island'?'<small>Островок</small>':''}${p.id===me.id?icon('check'):''}</button>`).join(''):'';
 show('Мой профиль',`${list}
 <button class="minor" data-do="edit">${icon('edit',18)}Изменить профиль и цель</button>
 ${isClub?`<button class="minor" data-do="import">Загрузить подходы с ПК</button><button class="minor" data-do="logout">Выйти</button>`:`
 ${people.length<7?'<button class="minor" data-do="new">Новый профиль на устройстве</button>':''}
 ${me.id==='island'?'<button class="minor" data-do="export">Скачать подходы для клуба</button>':''}
 <button class="minor" data-do="demo">Пример с друзьями</button>
 <p class="hint">Эти профили доступны на одном устройстве. Вход по почте работает в серверной версии клуба.${isIsland?' Кнопки островка всегда записывают подходы владельцу.':''}</p>`}`);
}
function profile(create=false){
 if(!create&&isIsland&&me.id==='island'&&journal?.link?.linked){location.hash='profile';toast('Цель меняется в профиле на сайте.');return}
 if(create&&local.people.length>=7)return show('Семь участников','<p>Клуб уже полон.</p>');
 const p=create?{name:'',avatar:local.people.length,goal:100}:me;
 show(create?'Новый профиль':'Мой профиль',`<form id="profileForm" data-create="${create}">
 <label>Имя<input name="name" value="${escapeText(p.name)}" maxlength="20" required autocomplete="nickname" autofocus></label>
 <fieldset><legend>Аватар</legend><div class="avatars">${Art.avatarNames.map((name,i)=>`<label><input type="radio" name="avatar" value="${i}" ${p.avatar===i?'checked':''} aria-label="${name}">${avatar(i,40)}</label>`).join('')}</div></fieldset>
 <label>Цель на день<input type="number" inputmode="numeric" name="goal" value="${p.goal}" min="1" max="9999" required></label>
 ${create?'<p class="hint">Локальный профиль без пароля. На этом устройстве все участники смогут переключаться между профилями.</p>':''}
 <button class="primary wide" type="submit">${create?'Создать профиль':'Сохранить'}</button></form>`);
}
function add(){
 const now=new Date();
 show('Добавить подход',`<form id="setForm">
 <label for="reps">Сколько отжиманий?</label>
 <div class="stepper"><button type="button" data-do="minus" aria-label="Убавить одно">${icon('minus')}</button><input id="reps" name="reps" type="text" maxlength="4" pattern="[1-9][0-9]{0,3}" required value="10" inputmode="numeric" autofocus><button type="button" data-do="plus" aria-label="Добавить одно">${icon('plus')}</button></div>
 <div class="quick">${[5,10,15,20,30].map(n=>`<button type="button" data-do="quick" data-value="${n}">${n}</button>`).join('')}</div>
 ${timeField(pad(now.getHours())+':'+pad(now.getMinutes()))}
 ${mode==='demo'?'<p class="hint">Подход сохранится в демо. <button data-do="real" type="button">Мой дневник</button></p>':''}
 <button type="submit" class="primary wide">Записать подход</button></form>`);
}
function showDay(day,p=view){
 show(dayLabel(day)+' · '+(p.m.days[day]||0),`<p class="person">${avatar(p.avatar,36)}${escapeText(p.name)}</p>${list(p,day)}${p.id===me.id&&day===today?`<button class="primary wide" data-do="add">${icon('plus')}Добавить подход</button>`:''}`);
}
function enterClub(data){
 session=data;today=data.today;month=today.slice(0,7);selected=null;
 if(data.welcome)location.hash='profile';else if(page()==='profile')location.hash='home';
 render();window.scrollTo(0,0);
 if(data.welcome)toast('Готово! Выбери аватар и цель на день.');
}
function saveLocal(data){
 if(mode==='demo'){storage.save('demo',data);demo=data}
 else {storage.save(localKey,data);local=data}
}
async function mutate(type,body){
 if(isClub){session=await api(type,body);today=session.today;return}
 if(me.id==='island' && type!=='profile'){
   journal=await api(type,body);
   return;
 }
 const current=mode==='demo'?demo:local;
 const data=structuredClone(mode==='local'?storage.read(localKey,current):current);
 data.me=current.me;
 const p=data.people.find(p=>p.id===data.me);
 if(type==='add')p.sets.push({...body,id:uid()});
 if(type==='remove')p.sets=p.sets.filter(s=>s.id!==body.id);
 if(type==='split'){
  const pos=p.sets.findIndex(s=>s.id===body.id),record=p.sets[pos];
  if(!record||record.reps!==body.total||record.day!==today||key(new Date())!==today)throw Error('Подход изменился. Открой его заново.');
  p.sets.splice(pos,1,{...record,reps:body.first},{...record,id:uid(),reps:record.reps-body.first});
 }
 if(type==='profile')Object.assign(p,body);
 saveLocal(data);
}
function goHome(){
 if(page()!=='home')location.hash='home';
 else render();
 window.scrollTo(0,0);
}
function fail(err){
 let message=err.message;
 if(err instanceof TypeError && /fetch/i.test(message))message=isIsland?'Нет связи с островком. Запусти push-ups и повтори.':'Не удалось связаться с клубом. Проверь интернет.';
 const error=modal.open?$('#inside .error'):!gate.hidden?$('#gate .error'):$('#main .error');
 if(error)error.textContent=message;
 else toast(message);
}
async function requestSignupCode(form,resend=false){
 const {email,login,password,details}=form.elements;
 if(password.value.trim().length<10){password.focus();throw Error('Пароль должен содержать не меньше 10 символов.')}
 const address=email.value.trim().toLowerCase();
 // Keep a valid code when the user goes back to correct a login or password.
 if(!resend&&form.dataset.sentTo===address&&Date.now()-Number(form.dataset.sentAt)<600000){
  signupStep(true);return;
 }
 // Keep the password in the form until verification. Never store it with the guest diary.
 details.disabled=true;
 try{
  await api('request-code',{email:address,login:login.value.trim()});
  form.dataset.sentTo=address;
  form.dataset.sentAt=String(Date.now());
  signupStep(true);
 }finally{details.disabled=gateMode==='confirm'}
}
document.addEventListener('submit',async e=>{
 e.preventDefault();if(busy)return;
 const form=e.target,data=Object.fromEntries(new FormData(form));
 const btn=form.querySelector('button.primary');
 busy=true;btn.disabled=true;
 try{
  const error=form.parentElement.querySelector('.error');if(error)error.textContent='';
  if(form.id==='loginForm'){enterClub(await api('login',{login:data.login,password:data.password}));return}
  if(form.id==='signupForm'){
   if(gateMode==='signup'){
    const label=btn.innerHTML;
    btn.textContent='Отправляем код…';
    try{await requestSignupCode(form)}finally{if(gateMode==='signup')btn.innerHTML=label}
    return;
   }
   const {email,login,password,code}=form.elements;
   btn.textContent='Проверяем код…';
   try{
    enterClub(await api('verify',{email:email.value.trim(),login:login.value.trim(),password:password.value,code:data.code}));
   }catch(error){code.focus();code.select();throw error}
   finally{btn.textContent='Подтвердить код'}
   return;
  }
  if(form.id==='passwordForm'){
   if(data.password!==data.repeat)throw Error('Пароли не совпадают.');
   await api('password',{current:data.current,password:data.password});modal.close();$('#inside').replaceChildren();toast('Пароль изменён. Другие сеансы завершены.');return;
  }
  if(form.id==='linkForm'){
   const response=await api('pair',{code:data.code.trim()});
   if(response.error)throw Error(response.error);
   journal=response;render();toast('Островок подключён');return;
  }
  if(form.id==='importForm'){
   const f=data.file;
   if(!f || f.size>2e6)throw Error('Выбери файл журнала до 2 МБ.');
   let content;
   try{content=JSON.parse(await f.text())}catch{throw Error('Не удалось прочитать файл журнала.')}
   session=await api('import',content);
   modal.close();render();toast('Подходы с ПК загружены');return;
  }
  if(form.id==='profileForm'){
   const p={name:data.name.trim(),goal:+data.goal,avatar:+data.avatar};
   if(!p.name)throw Error('Введи имя.');
   if(form.dataset.create==='true'){
     if(local.people.length>=7)throw Error('Уже есть семь профилей.');
     p.id=uid();p.sets=[];p.joined=today;
     const stored=storage.read(localKey,local);
     if(stored.people.length>=7)throw Error('Уже есть семь профилей.');
     const next={me:p.id,people:[...stored.people,p]};
     storage.save(localKey,next);local=next;mode='local';selected=null;
   }else await mutate('profile',p);
   modal.close();if(form.dataset.create==='true')goHome();else render();toast('Профиль сохранён');return;
  }
  if(form.id==='splitForm'){
   const first=Number(data.first),total=Number(form.dataset.total);
   if(!Number.isInteger(first)||first<1||first>=total)throw Error('В каждом подходе должно быть хотя бы одно повторение.');
   await mutate('split',{id:form.dataset.id,total,first});
   modal.close();render();toast('Записано два подхода. Сумма не изменилась.');return;
  }
  if(form.id==='setForm'){
   if(!isClub&&today!==key(new Date()))throw Error('День сменился. Открой форму заново.');
   await mutate('add',{day:today,time:data.time,reps:+data.reps});
   modal.close();render();toast('Подход записан · +'+data.reps);
  }
 }catch(err){fail(err)}finally{busy=false;btn.disabled=false}
});
document.addEventListener('input',e=>{
 if(e.target.id==='splitFirst'){
  const n=Number(e.target.value),total=Number(e.target.form.dataset.total);
  $('#splitRest').textContent=Number.isInteger(n)&&n>0&&n<total?total-n:'…';
 }
 if(e.target.id==='reps')e.target.value=e.target.value.replace(/[^0-9]/g,'').replace(/^0+/,'').slice(0,4);
 if(e.target.matches('#signupForm input[name=code]')){
  e.target.value=e.target.value.replace(/[^0-9]/g,'').slice(0,6);
  if(e.target.value.length===6&&!busy)e.target.form.requestSubmit();
 }
});
modal.addEventListener('close',()=>{if(!modal.open)$('#inside').replaceChildren()});
modal.addEventListener('cancel',e=>{if(busy)e.preventDefault()});
document.addEventListener('click',async e=>{
 const button=e.target.closest('[data-do]');
 if(!button||busy)return;
 const {do:act,id,day,value}=button.dataset;
 try{
  if(pickerAction(button,act,id,value,day))return;
  switch(act){
   case 'chooseTheme':changeTheme(value);break;
   case 'accent':paperRoot.dataset.accent=value;try{localStorage.setItem('push.accent',value)}catch{}render();break;
   case 'doodle':paperRoot.dataset.doodles=paperRoot.dataset.doodles==='off'?'on':'off';try{localStorage.setItem('push.doodles',paperRoot.dataset.doodles)}catch{}render();break;
   case 'signup':case 'login':gateForm(act);break;
   case 'editSignup':signupStep(false);break;
   case 'resend':{
    busy=true;button.disabled=true;button.textContent='Отправляем код…';
    try{await requestSignupCode($('#signupForm'),true);toast('Новый код запрошен.')}
    catch(error){button.disabled=false;button.textContent='Отправить код ещё раз';throw error}
    break;
   }
   case 'eye':{
    const el=button.previousElementSibling,masked=el.type==='password';
    el.type=masked?'text':'password';button.innerHTML=icon(masked?'hide':'eye',20);
    button.setAttribute('aria-label',masked?'Скрыть пароль':'Показать пароль');break;
   }
   case 'password':show('Изменить пароль',`<form id="passwordForm">${passField('Сейчас','current',true)}${passField('Новый пароль')}${passField('Повтори пароль','repeat')}<button class="primary">Сохранить</button></form>`);break;
   case 'pair':{
    busy=true;const details=await api('pair-code',{});
    show('Подключить островок',`<p>Открой дневник островка на ПК. В личном кабинете введи этот одноразовый код в течение 5 минут.</p><output class="pairCode">${details.code}</output><p class="hint">В клуб попадут все подходы с датами с этого ПК. Код подходит только для твоего островка.</p><button class="minor" data-do="copyCode">Скопировать код</button>`);break;
   }
   case 'copyCode':await navigator.clipboard.writeText($('.pairCode').textContent);button.textContent='Скопировано';break;
   case 'unpair':case 'unlink':show('Отключить островок?',`<p>Записанные подходы останутся в дневнике. Новые подходы с ПК перестанут поступать.</p><button class="primary wide" data-do="disconnect" data-id="${id||''}">Отключить</button>`);break;
   case 'disconnect':busy=true;if(isClub)await mutate('disconnect',{tag:id});else {const result=await api('unlink',{});if(result.error)throw new Error(result.error);journal=result;}modal.close();render();break;
   case 'close':modal.close();break;
   case 'account':selected=null;location.hash='profile';break;
   case 'accountList':account();break;
   case 'real':localView();break;
   case 'new':profile(true);break;
   case 'edit':profile(false);break;
   case 'demo':mode='demo';selected=null;modal.close();goHome();break;
   case 'switch':storage.save(localKey,{...local,me:id});local.me=id;localView();break;
   case 'add':add();break;
   case 'quick':$('#reps').value=value;break;
   case 'plus':case 'minus':$('#reps').value=Math.min(9999,Math.max(1,Number($('#reps').value)+(act==='plus'?1:-1)));break;
   case 'mine':selected=null;goHome();break;
   case 'player':selected=id;goHome();break;
   case 'peerday':showDay(day,people.find(p=>p.id===id));break;
   case 'day':showDay(day);break;
   case 'split':{
    const set=me.sets.find(s=>s.id===id&&s.day===today&&!s.island);
    if(!set||set.reps<2)return;
    const first=Math.floor(set.reps/2);
    show('Разделить подход',`<form id="splitForm" data-id="${id}" data-total="${set.reps}">
     <p>Сегодня в ${set.time} · ${set.reps} ${plural(set.reps,'повторение','повторения','повторений')}</p>
     <label>Первый подход<input id="splitFirst" type="number" inputmode="numeric" name="first" min="1" max="${set.reps-1}" required autofocus value="${first}"></label>
     <div>Второй подход · <output id="splitRest" for="splitFirst">${set.reps-first}</output></div>
     <button class="primary wide">Разделить</button></form>`);break;
   }
   case 'remove':{
    const s=me.sets.find(s=>s.id===id);
    show('Удалить подход?',`<p>${dayLabel(s.day)} в ${s.time} · ${s.reps} отжиманий. Статистика пересчитается.</p><button class="primary wide" data-do="confirm" data-id="${id}">Удалить подход</button><button class="minor" data-do="close">Отмена</button>`);break;
   }
   case 'confirm':busy=true;await mutate('remove',{id});modal.close();render();toast('Подход удалён');break;
   case 'next':case 'prev':{
    const d=date(month+'-01');d.setMonth(d.getMonth()+(act==='prev'?-1:1));month=key(d).slice(0,7);render();break;
   }
   case 'invite':
    if(isClub)show('Пригласить друга',`<p>${session.full?'В клубе уже семь участников.':session.open?'Отправь другу ссылку. Он сможет зарегистрироваться и подтвердить почту.':'Приглашённый участник сможет подтвердить почту по этой ссылке.'}</p><label>Ссылка на клуб<input readonly value="${escapeText(location.origin)}"></label><button class="primary wide" data-do="copy">Скопировать ссылку</button>`);
    else if(mode==='demo')localView();
    else if(isIsland&&people.length===1){mode='demo';selected=null;goHome()}
    else profile(true);
    break;
   case 'copy':await navigator.clipboard.writeText(location.origin);button.textContent='Скопировано';break;
   case 'logout':busy=true;await api('logout',{});session=null;selected=null;modal.close();stateTag=null;render();gateForm('login');break;
   case 'export':{
    const obj={device:journal.device,revision:journal.revision,sets:journal.sets.map(({id,reps,day,time})=>({id,reps,day,time}))};
    const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([JSON.stringify(obj)],{type:'application/json'}));link.download='push-ups-'+today+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),2000);break;
   }
   case 'import':show('Подходы с ПК',`<form id="importForm"><p>Выбери журнал, скачанный из профиля островка. Заменим только прошлую загрузку с этого ПК. Записи с сайта сохранятся.</p><label>Журнал JSON<input name="file" type="file" accept=".json" required></label><button class="primary wide">Загрузить подходы</button></form>`);break;
  }
 }catch(err){fail(err)}finally{busy=false}
});
modal.addEventListener('click',e=>{if(e.target===modal&&!busy)modal.close()});
window.addEventListener('hashchange',()=>{if(me||isClub){modal.close();render();window.scrollTo(0,0)}});
async function refresh(first=false){
 if(loading||busy||modal.open||(!first&&(document.hidden||document.activeElement?.closest('#linkForm,.picker'))))return;
 loading=true;
 try{
   const previous=today;
   let changed=first;
   if(isClub){
    const fresh=await api('state');
    if(!fresh)return;
    const invitedOnly=fresh.open===false;
    if(setupMode!==!!fresh.setup||limitReached!==!!fresh.full||inviteOnly!==invitedOnly){
      setupMode=!!fresh.setup;limitReached=!!fresh.full;inviteOnly=invitedOnly;gateMode='';changed=true
    }
    if(!busy&&!modal.open){changed=changed||JSON.stringify(fresh)!==JSON.stringify(session);session=fresh.me?fresh:null;today=fresh.today||key(new Date())}
   }else{
    today=key(new Date());
    if(isIsland&&mode==='local'){
      const fresh=await api('island');
      if(!busy&&!modal.open&&(!journal||fresh.revision>journal.revision||fresh.device!==journal.device||JSON.stringify(fresh.link)!==JSON.stringify(journal.link))){journal=fresh;changed=true}
      if(first)local.me='island';
      if(!local.people.some(p=>p.id==='island')){
       local.people.unshift({id:'island',name:'Я',avatar:0,goal:100,joined:today,sets:[]});local.me='island';storage.save(localKey,local);
      }
    }
   }
   if(!demo||demo.day!==today)demo=seed();
   if(previous!==today&&month===previous.slice(0,7))month=today.slice(0,7);
   if(changed||previous!==today)render();
 }catch(err){if(first) main.innerHTML='<section class="paper"><h2>Дневник пока недоступен</h2><p>Проверь подключение и обнови страницу.</p></section>';fail(err)}
 finally{loading=false}
}
window.addEventListener('focus',()=>refresh());
window.addEventListener('storage',e=>{
 if(e.key==='push.'+localKey&&!busy&&!modal.open){
  const next=storage.read(localKey,local);
  if(next.people.some(p=>p.id===local.me))next.me=local.me;
  local=next;if(mode==='local')render();
 }
});
refresh(true);
setInterval(()=>refresh(),isIsland?3000:10000);
