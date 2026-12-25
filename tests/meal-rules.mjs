import { mealForTime, mealTimeProblems, DEFAULT_MEAL_STARTS as S, DEFAULT_MEAL_ENDS as E } from '../src/services/mealTimes.ts'
let pass=0,fail=0;const c=(n,ok,x='')=>{ok?pass++:fail++;if(!ok)console.log('FAIL',n,x)}
const cases=[['04:59','snack'],['05:00','breakfast'],['09:59','breakfast'],['10:00','snack'],['10:30','snack'],['11:00','lunch'],['14:59','lunch'],['15:00','snack'],['16:59','snack'],['17:00','dinner'],['20:59','dinner'],['21:00','snack'],['23:30','snack'],['00:30','snack']]
for(const [t,m] of cases)c('default '+t,mealForTime(t)===m,mealForTime(t))
const s2={...S,lunch:'12:00'},e2={...E,lunch:'13:30'}
c('custom lunch in',mealForTime('13:00',s2,e2)==='lunch');c('custom lunch out',mealForTime('14:00',s2,e2)==='snack');c('before custom lunch',mealForTime('11:30',s2,e2)==='snack')
const s3={...S,lunch:'09:00'};c('overlap goes to the earlier start',mealForTime('09:30',s3,E)==='breakfast');c('after overlap is lunch',mealForTime('10:30',s3,E)==='lunch')
const e4={...E,dinner:'01:00'};c('dinner past midnight',mealForTime('00:30',S,e4)==='dinner');c('and ends',mealForTime('01:30',S,e4)==='snack');c('late evening',mealForTime('23:00',S,e4)==='dinner')
c('defaults have no problems',mealTimeProblems(S,E).length===0)
c('past midnight is warned',mealTimeProblems(S,e4).length===1,mealTimeProblems(S,e4))
c('touching meals are not an overlap',mealTimeProblems({...S,lunch:'10:00'},E).length===0)
c('overlap warned',mealTimeProblems(s3,E).some(p=>p.includes('overlap')))
c('same start and end warned',mealTimeProblems(S,{...E,lunch:'11:00'}).length===1)
console.log('MEALS',pass,'passed',fail,'failed')
process.exit(fail?1:0)
