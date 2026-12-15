const test=require('node:test');
const assert=require('node:assert/strict');
const S=require('../web/dist/stats.js');
const today='2026-03-01';
function player(id,sets,baseline=0){
 const p={id,baseline,sets:sets.map(([offset,reps])=>({day:S.shift(today,offset),reps}))};
 return {...p,m:S.metrics(p,today)};
}
test('Дневной рекорд, подход и старый остаток независимы',()=>{
 const {m}=player('a',[[-1,20],[-1,15],[0,30]],70);
 assert.deepEqual([m.bestDay,m.bestSet,m.today,m.all,m.streak],[35,30,30,135,2]);
 assert.equal(S.span(m,today,7),65);
});
test('Текущий день ещё не считается пропуском, вчерашний уже считается',()=>{
 assert.equal(player('a',[[-2,5],[-1,1]]).m.streak,2);
 assert.equal(player('b',[[-2,5]]).m.streak,0);
 assert.equal(player('c',[[-2,5],[0,1]]).m.streak,1);
});
test('Рейтинг учитывает ничью, серия побед требует соперника и завершённого дня',()=>{
 const a=player('a',[[-3,5],[-2,8],[-1,11],[0,5]]);
 const b=player('b',[[-3,5],[-2,4],[-1,4],[0,5]]);
 assert.equal(S.wins(a,[a,b],today),2);
 assert.equal(S.wins(a,[a],today),0);
 assert.deepEqual(S.rank([a,b],today,1).map(x=>x.place),[1,1]);
 assert.equal(S.rank([b,a],today,7)[0].p.id,'a');
});
test('Неделя включает ровно семь дат, в том числе високосное 29 февраля',()=>{
 assert.equal(S.shift('2024-03-01',-1),'2024-02-29');
 assert.equal(S.shift('2026-01-01',-1),'2025-12-31');
 const p=player('a',[[-7,77],[-6,10],[0,1]]);
 assert.equal(S.span(p.m,today,7),11);
});
test('Нет активности - нет фиктивного первого места',()=>{
 const p=player('a',[],70);
 assert.equal(S.rank([p],today,7)[0].place,null);
 assert.equal(p.m.bestDay,0);
});
test('Первые победы возможны только после появления соперника',()=>{
 const a=player('a',[[-3,5],[-2,8],[-1,11]]);
 const b=player('b',[[-1,3]]);
 assert.equal(S.wins(a,[a,b],today),1);
});
