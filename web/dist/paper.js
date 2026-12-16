'use strict';
const paperRoot=document.documentElement;
const calm=matchMedia('(prefers-reduced-motion: reduce)');
let sheet=null;
function changeTheme(force){
 const next=force||(paperRoot.dataset.theme==='dark'?'light':'dark');
 if(next===paperRoot.dataset.theme)return;
 const paint=()=>{
  paperRoot.dataset.theme=next;
  try{localStorage.setItem('push.theme',next)}catch{}
  themeLabel();
  document.querySelectorAll('[data-do="chooseTheme"]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.value===next)));
 };
 if(sheet)sheet.skipTransition();
 if(!document.startViewTransition||calm.matches){paint();return}
 const turn=sheet=document.startViewTransition(paint);
 turn.ready.then(()=>{
   const edge=Array.from({length:103},(_,i)=>[i/102,Math.sin(i*12.341)*3+Math.sin(i*4.76)*4+Math.sin(i*.2)*4]);
   const cut=x=>'polygon(0 0,'+edge.map(([y,n])=>
    `calc(${x+(y-.5)*12}% + ${n}px) ${y*100}%`).join(',')+',0 100%)';
   paperRoot.animate([{clipPath:cut(113)},{clipPath:cut(-13)}],{
    duration:790,easing:'cubic-bezier(.58,.07,.22,.97)',fill:'both',pseudoElement:'::view-transition-old(root)'
   });
 }).catch(()=>{});
 turn.finished.finally(()=>{if(sheet===turn)sheet=null});
}

function drawMargins(){
 const paths=[
  ['sky','M9 49Q30 36 96 10L63 88 47 60 29 72 30 55Z M30 55 96 10 47 60M30 71l9-15 M7 72l11-12m-5 25 7-9'],
  ['coral','M42 13q6 23 10 29l26 2-23 13 3 26-18-19-24 9 13-21L9 34l26 6Z M79 8v22M68 19l21-1M78 77l3 13m-9-6 15-2'],
  ['ink','M9 39l12-1v22l-12 1ZM22 29l11 1-1 40-10-1ZM33 45l34 2v10L32 55ZM69 30l11 1-2 41-11-2ZM80 40l11 1-2 22-10-1M13 18 5 9m26 8 2-12m49 78 7 9m-19-9 1 11'],
  ['sky','M3 19C49 1 85 61 48 62 12 63 42 13 76 41Q99 59 79 90M65 70 77 94 96 77'],
  ['green','M19 11 15 79M35 13 33 78M52 15 51 84M71 17 70 82M8 70 87 27M14 78 83 36'],
  ['ink','M23 35C39 10 85 26 77 58 70 86 26 87 20 57Q16 44 26 32 M39 42l-1 7m22-9-1 6M34 57q18 23 33-1M12 28 4 21M30 15l-4-10M54 15l3-12M76 22l8-10M86 44l10-4M83 69l10 5M64 83l5 11M39 85l-3 10M17 76l-7 9M12 52l-9 1']
 ];
 document.querySelector('#doodles').innerHTML=paths.map(([color,d],i)=>`<svg class="sketch s${i} ${color}" viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="2.9" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/><path opacity=".36" transform="translate(1.6 -1.3)" stroke-width="1.4" d="${d}"/></svg>`).join('');
}
drawMargins();
function goalRing(done,goal){
 const percent=Math.min(100,Math.floor(done/goal*100));
 return `<div class="ring" role="progressbar" aria-label="Дневная цель" aria-valuenow="${Math.min(done,goal)}" aria-valuemax="${goal}">
 <svg viewBox="0 0 200 200" aria-hidden="true">
 <defs><pattern id="shading" patternUnits="userSpaceOnUse" width="5" height="6" patternTransform="rotate(32)"><path d="M1 0v6" stroke="#264b4b" opacity=".27" stroke-width="1.7"/></pattern></defs>
 <g fill="none" transform="rotate(-91 100 100)">
 <circle cx="100" cy="100" r="77" stroke="var(--pencil)" stroke-width="26"/>
 <circle cx="100" cy="100" r="77" stroke="var(--track)" stroke-width="21"/>
 ${percent?`<circle cx="100" cy="100" r="77" pathLength="100" stroke="var(--green)" stroke-width="21" stroke-dasharray="${percent} 100"/><circle cx="100" cy="100" r="77" pathLength="100" stroke="url(#shading)" stroke-width="21" stroke-dasharray="${percent} 100"/>`:''}
 <ellipse cx="99" cy="101" rx="89" ry="90" stroke="var(--pencil)" stroke-width="1.6"/>
 <ellipse cx="101" cy="99" rx="66" ry="65" stroke="var(--pencil)" stroke-width="1.4"/>
 </g></svg><strong>${percent}<small>%</small></strong>
 <svg class="sparks" viewBox="0 0 65 54" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="4"><path d="m8 24 6-20m7 28L44 9M31 43l25-6"/></svg>
 </div>`;
}

function passField(label,name='password',current=false){
 return `<label>${label}<span class="secret"><input type="password" name="${name}" autocomplete="${current?'current-password':'new-password'}" placeholder="${current?'Твой пароль':'Не меньше 10 символов'}" minlength="10" maxlength="128" required><button type="button" class="iconBtn" aria-label="Показать пароль" data-do="eye">${icon('eye',20)}</button></span></label>`;
}
const gate=document.querySelector('#gate');
let gateMode='',limitReached=false,resendTimer;
function gateForm(step){
 clearTimeout(resendTimer);
 const previous=gate.querySelector('input[name=email], #loginForm input[name=login]')?.value.trim()||'';
 const email=previous.includes('@')?previous:'';
 const moving=gate.contains(document.activeElement);
 gateMode=step;
 const locked=step==='setup',enter=step==='login';
 const title=locked?'Клуб на разминке':enter?'Вход в клуб':'Регистрация';
 let form;
 if(locked)form='<p>Готовим почту для подтверждения регистрации. Загляни чуть позже.</p>';
 else if(enter)form=`<form id="loginForm">
 <label>Почта или логин<input name="login" inputmode="email" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="254" placeholder="name@example.com" value="${escapeText(email)}" required></label>
 ${passField('Пароль','password',true)}<button class="primary wide">Войти</button></form>
 ${limitReached?'<p class="hint">Все семь мест уже заняты.</p>':'<div class="alternate">Впервые здесь? <button data-do="signup">Создать аккаунт</button></div>'}`;
 else form=`<form id="signupForm">
 <fieldset name="details" aria-label="Данные аккаунта">
 <label>Почта<input type="email" name="email" maxlength="254" autocomplete="email" autocapitalize="none" spellcheck="false" placeholder="name@example.com" value="${escapeText(email)}" required></label>
 <label>Логин<input name="login" autocomplete="username" minlength="3" maxlength="24" autocapitalize="none" spellcheck="false" placeholder="От 3 до 24 символов" required></label>
 ${passField('Пароль')}
 </fieldset>
 <fieldset name="confirmation" aria-label="Подтверждение почты" hidden disabled>
 <p>Код для <b id="codeEmail"></b> действует 10 минут.</p>
 <label>Код из письма<input name="code" autocomplete="one-time-code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" placeholder="000000" required></label>
 </fieldset>
 <button class="primary wide">${icon('mail')}Получить код</button></form>
 <div class="alternate" id="signupLogin">Уже есть аккаунт? <button data-do="login">Войти</button></div>
 <div class="alternate codeActions" hidden><button data-do="resend">Отправить код ещё раз</button><button data-do="editSignup">Изменить данные</button></div>`;
 gate.innerHTML=`<section class="paper entryCard" role="dialog" aria-labelledby="gateTitle"><span class="tape"></span><img class="sticker" src="assets/mark.svg" width="74" height="74" alt=""><h1 id="gateTitle">${title}</h1>${form}</section>`;
 (gate.querySelector('form')||gate.firstElementChild).insertAdjacentHTML('beforeend','<p class="error" role="alert"></p>');
 gate.scrollTop=0;
 if(moving)gate.querySelector('input')?.focus({preventScroll:true});
}
function signupStep(confirm){
 clearTimeout(resendTimer);
 const form=gate.querySelector('#signupForm'),fields=form.elements;
 gateMode=confirm?'confirm':'signup';
 fields.details.hidden=fields.details.disabled=confirm;
 fields.confirmation.hidden=fields.confirmation.disabled=!confirm;
 gate.querySelector('#gateTitle').textContent=confirm?'Проверь почту':'Регистрация';
 gate.querySelector('#codeEmail').textContent=fields.email.value.trim();
 gate.querySelector('#signupLogin').hidden=confirm;
 gate.querySelector('.codeActions').hidden=!confirm;
 gate.querySelector('.error').textContent='';
 form.querySelector('.primary').innerHTML=confirm?'Подтвердить код':icon('mail')+'Получить код';
 fields.code.value='';
 gate.scrollTop=0;
 (confirm?fields.code:fields.email).focus({preventScroll:true});
 if(!confirm)return;
 const resend=gate.querySelector('[data-do=resend]'),until=Number(form.dataset.sentAt)+60000;
 function tick(){
  const left=Math.ceil((until-Date.now())/1000);
  resend.disabled=left>0;
  resend.textContent=left>0?'Новый код через '+left+' с':'Отправить код ещё раз';
  if(left>0)resendTimer=setTimeout(tick,1000);
 }
 tick();
}
function behindGate(){
 document.body.classList.add('locked');
 main.inert=true;gate.hidden=false;
 document.querySelector('#account').hidden=true;
 document.querySelector('#nav').innerHTML='';
 if(!gateMode){
   const example=seed();
   people=example.people.map(p=>({...p,m:metrics(p,today)}));me=view=people[0];
   main.innerHTML=dashboard(false);
   me=view=null;people=[];
   gateForm(setupMode?'setup':'login');
 }
}
function unlock(){
 document.body.classList.remove('locked');
 clearTimeout(resendTimer);
 main.inert=false;gate.hidden=true;gate.innerHTML='';gateMode='';
}
function settings(){
 const paired=isIsland&&me.id==='island'&&journal?.link?.linked;
 const actions=isClub?`${session.download?'<a class="minor" href="/download/windows" download>Скачать установщик для Windows</a>':''}
 <button class="primary wide" data-do="pair">${icon('laptop')}Подключить островок</button>
 ${session.devices.map(d=>`<div class="device">ПК · ${escapeText(d.tag)} <button data-do="unpair" data-id="${d.tag}">Отключить</button></div>`).join('')}
 <button class="minor" data-do="import">Загрузить журнал вручную</button>`:
 isIsland&&me.id==='island'?`<p class="hint">${escapeText(journal?.link?.status||'Открой личный кабинет на сайте и получи код для этого ПК.')}</p>
 ${paired?'<button class="minor" data-do="unlink">Отключить этот ПК</button>':'<form id="linkForm"><label>Код с сайта<input name="code" required placeholder="XXXXXX-XXXXXX" maxlength="16" autocomplete="off"></label><button class="primary">Связать с сайтом</button></form>'}
 <a class="minor" href="https://push-ups.fun/#profile" target="_blank" rel="noopener">Открыть push-ups.fun</a>
 <button class="minor" data-do="export">Скачать журнал</button>`:
 `<p class="hint">${mode==='demo'?'Сейчас открыты вымышленные результаты.':'Этот профиль хранится только в этом браузере.'}</p><button class="minor" data-do="${mode==='demo'?'real':'accountList'}">${mode==='demo'?(local.me?'К своему дневнику':'Создать свой профиль'):'Выбрать профиль'}</button>`;
 const palette=paperRoot.dataset.accent||'sun';
 return `<div class="settings"><section class="paper identity">
 <div class="who">${avatar(me.avatar,79)}<div><h1>${escapeText(me.name)}</h1>${isClub?`<span>Логин · ${escapeText(session.login)}</span>`:'<span>Личный кабинет</span>'}</div></div>
 <div class="summary"><span>Цель на день</span><strong>${number(me.goal)}</strong></div>
 ${paired?'<p class="hint">Имя, аватар и цель меняются на сайте.</p>':'<button class="primary wide" data-do="edit">'+icon('edit',19)+'Изменить профиль</button>'}
 ${isClub?'<button class="minor" data-do="password">Изменить пароль</button><button class="textAction" data-do="logout">Выйти из аккаунта</button>':'<button class="minor" data-do="accountList">Дневники на устройстве</button>'}
 </section><section class="paper appearance"><h2>Оформление</h2>
 <div class="toggleRow">${[['light','sun','Светлая'],['dark','moon','Тёмная']].map(([value,sym,name])=>`<button data-do="chooseTheme" data-value="${value}" aria-pressed="${paperRoot.dataset.theme===value}">${icon(sym)}${name}</button>`).join('')}</div>
 <h3>Цвет маркера</h3><div class="swatches">${[['sun','Медовый','#ffd158'],['lilac','Сиреневый','#c1abff'],['mint','Мятный','#86dfbe'],['peach','Персиковый','#ffab86']].map(([id,name,c])=>`<button aria-label="${name}" aria-pressed="${palette===id}" data-do="accent" data-value="${id}" style="--swatch:${c}">${palette===id?icon('check'):''}</button>`).join('')}</div>
 <button class="textAction" data-do="doodle" aria-pressed="${paperRoot.dataset.doodles!=='off'}">${paperRoot.dataset.doodles!=='off'?icon('check'):icon('plus')}Рисунки на полях</button>
 </section><section class="paper windows"><h2>${icon('laptop',30)}Островок на ПК</h2>
 ${isClub?'<p class="hint">Запусти push-ups-Setup.exe и введи код в профиле дневника на ПК. Подходы попадут сюда автоматически.</p>':''}${actions}</section></div>`;
}

function menu(type,current,choices,label){
 const chosen=choices.find(([id])=>current===id)||choices[0];
 return `<div class="picker"><button type="button" id="${type}" data-do="drop" aria-expanded="false" aria-label="${label}, ${chosen[1]}"><span>${chosen[1]}</span>${icon('down',17)}</button><div class="options" hidden>${choices.map(([val,text])=>`<button type="button" data-do="option" data-key="${type}" data-value="${escapeText(val)}" aria-pressed="${val===current}">${text}${val===current?icon('check',16):''}</button>`).join('')}</div></div>`;
}
function closePickers(inside=null){
 document.querySelectorAll('.picker .options:not([hidden]),.pickPanel:not([hidden])').forEach(p=>{
  if(p.parentElement===inside)return;
  p.hidden=true;p.parentElement.querySelector('[aria-expanded]').setAttribute('aria-expanded','false');
 });
}
function datePanel(ym){
 const d=date(ym+'-01'),n=new Date(d.getFullYear(),d.getMonth()+1,0).getDate();
 const first=(d.getDay()+6)%7;
 const chosen=document.querySelector('#setForm input[name=day]').value;
 return `<div class="pickerMonth"><button type="button" aria-label="Назад на месяц" data-do="pickMonth" data-value="${key(shiftMonth(d,-1)).slice(0,7)}" ${ym<='2000-01'?'disabled':''}>${icon('back')}</button><b>${d.toLocaleDateString('ru-RU',{month:'long',year:'numeric'})}</b><button type="button" aria-label="Вперёд на месяц" data-do="pickMonth" data-value="${key(shiftMonth(d,1)).slice(0,7)}" ${ym>=today.slice(0,7)?'disabled':''}>${icon('next')}</button></div>
 <div class="miniCal">${['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map(t=>'<b>'+t+'</b>').join('')}${'<i></i>'.repeat(first)}${Array.from({length:n},(_,i)=>{
 const tag=ym+'-'+pad(i+1);return `<button type="button" data-do="pickDate" data-day="${tag}" aria-pressed="${tag===chosen}" ${tag>today?'disabled':''}>${i+1}</button>`
 }).join('')}</div>`;
}
function shiftMonth(d,n){return new Date(d.getFullYear(),d.getMonth()+n,1,12)}
function timePanel(time){
 return `<div class="clock">${['Часы','Минуты'].map((label,i)=>`<div><b>${label}</b><div class="clockList">${Array.from({length:i?60:24},(_,n)=>`<button type="button" data-do="pickTime" data-id="${i}" data-value="${pad(n)}" aria-pressed="${time.split(':')[i]===pad(n)}">${pad(n)}</button>`).join('')}</div></div>`).join('')}</div><button type="button" data-do="doneTime" class="minor">Готово</button>`;
}
function dateTimeFields(day,time){
 return `<div class="fields">${[['day','Дата',day,dayLabel(day),'calendar'],['time','Время',time,time,'clock']].map(([field,label,value,text,sym])=>`<div class="choice"><b>${label}</b><input type="hidden" name="${field}" value="${value}"><button type="button" data-do="pop" data-id="${field}" aria-expanded="false"><span>${text}</span>${icon(sym,20)}</button><div class="pickPanel" hidden></div></div>`).join('')}</div>`;
}
document.addEventListener('pointerdown',e=>closePickers(e.target.closest('.picker,.choice')));
document.addEventListener('keydown',e=>{
 const open=document.querySelector('.options:not([hidden]),.pickPanel:not([hidden])');
 if(!open)return;
 if(e.key==='Escape'){e.preventDefault();open.parentElement.querySelector('[aria-expanded]').focus();closePickers()}
 if(['ArrowDown','ArrowUp'].includes(e.key)&&open.parentElement.contains(e.target)){
  e.preventDefault();
  const items=[...(e.target.closest('.clockList')||open).querySelectorAll('button:not(:disabled)')];
  const i=items.indexOf(e.target);
  items[(i+(e.key==='ArrowDown'?1:-1)+items.length)%items.length]?.focus();
 }
});
document.addEventListener('focusin',e=>closePickers(e.target.closest('.picker,.choice')));
function pickerAction(button,act,id,value,day){
 switch(act){
 case 'drop':case 'pop':{
   const pane=button.nextElementSibling;
   closePickers(button.parentElement);
   pane.hidden=!pane.hidden;
   button.setAttribute('aria-expanded',String(!pane.hidden));
   if(pane.hidden)return true;
   if(act==='drop'){pane.querySelector('[aria-pressed=true]')?.focus({preventScroll:true});return true}
   const stored=button.parentElement.querySelector('input').value;
   pane.innerHTML=id==='day'?datePanel(stored.slice(0,7)):timePanel(stored);
   pane.querySelectorAll('.clockList').forEach(c=>c.scrollTop=c.querySelector('[aria-pressed=true]').offsetTop-c.offsetTop-45);
   pane.scrollIntoView({block:'nearest'});return true;
 }
 case 'option':{
   const type=button.dataset.key;
   if(type==='range')range=+value;
   if(type==='ranking')ranking=+value;
   if(type==='person')selected=value;
   render();document.getElementById(type)?.focus({preventScroll:true});return true;
 }
 case 'pickMonth':button.closest('.pickPanel').innerHTML=datePanel(value);return true;
 case 'pickDate':case 'pickTime':case 'doneTime':{
  const area=button.closest('.choice'),field=area.querySelector('input'),trigger=area.querySelector('[aria-expanded]');
  if(act==='pickDate'){field.value=day;trigger.querySelector('span').textContent=dayLabel(day)}
  if(act==='pickTime'){
   const parts=field.value.split(':');parts[+id]=value;field.value=parts.join(':');
   trigger.querySelector('span').textContent=field.value;
   button.parentElement.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));
  }else{closePickers();trigger.focus({preventScroll:true})}
  return true;
 }
 }
 return false;
}
