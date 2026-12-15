'use strict';
const Stats = (() => {
  const pad = x => String(x).padStart(2, '0');
  const key = d => [d.getFullYear(),pad(d.getMonth()+1),pad(d.getDate())].join('-');
  const date = day => new Date(day + 'T12:00:00');
  const shift = (day,n) => {const d = date(day); d.setDate(d.getDate()+n); return key(d)};
  const period = (end,n) => Array.from({length:n}, (_,i)=>shift(end,i+1-n));
  function sum(sets) {
    const days = Object.create(null);
    let total=0, bestSet=0, bestDay=0;
    for(const s of sets) {
      days[s.day]=(days[s.day]||0)+s.reps;
      total+=s.reps;
      bestSet=Math.max(bestSet,s.reps);
      bestDay=Math.max(bestDay,days[s.day]);
    }
    return {days,total,bestSet,bestDay};
  }
  function metrics(person,today) {
    const m=sum(person.sets);
    let latest=m.days[today]?today:shift(today,-1), streak=0;
    while(m.days[latest]) {streak++;latest=shift(latest,-1)}
    const since=person.sets.reduce((d,s)=>s.day<d?s.day:d,person.joined||today);
    return {...m,since,streak,today:m.days[today]||0,all:m.total+(person.baseline||0)};
  }
  const span = (m,today,n)=>period(today,n).reduce((a,d)=>a+(m.days[d]||0),0);
  function rank(people,today,n) {
    let last=null,place=0;
    return people.map(p=>({p,score:span(p.m,today,n)})).sort((a,b)=>b.score-a.score)
      .map((row,i)=>{if(row.score!==last){last=row.score;place=i+1}return {...row,place:row.score?place:null}});
  }
  function wins(p,people,today){
    if(people.length<2) return 0;
    let d=shift(today,-1),count=0;
    while(p.m.days[d] && people.some(other=>other.id!==p.id && other.m.since<=d)
      && people.every(other=>other.id===p.id || (other.m.days[d]||0)<p.m.days[d])){
      count++; d=shift(d,-1);
    }
    return count;
  }
  function plural(n,one,two,many) {
    const mod=n%100;
    return mod>=11 && mod<=14 ? many : n%10===1 ? one : n%10>=2 && n%10<=4 ? two : many;
  }
  return {pad,key,date,shift,period,metrics,rank,wins,span,plural};
})();
if(typeof module!=='undefined') module.exports=Stats;
