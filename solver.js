// 海湖排課求解器
if(typeof module!=="undefined"){const _d=require("./data.js");global.CLASSES=_d.CLASSES;global.GRADE=_d.GRADE;global.HOMEROOM=_d.HOMEROOM;}
function slotsFor(cls){const g=GRADE[cls[0]];const s=[];for(let d=0;d<5;d++)for(let p=1;p<=6;p++){if(g<=2&&p>4&&d!==1)continue;s.push([d,p])}return s}
const FIXED=[ // [班級,星期0-4,節,科目,老師或null]
 // 週二第5節全校固定
 ...CLASSES.map(c=>[c,1,5,GRADE[c[0]]<=2?"樂活愛玩客":"綜合",HOMEROOM[c]]),
 // 各語 週二依序2年1節3年2節4年3節5年4節6年6節（本土語）
 ...CLASSES.filter(c=>GRADE[c[0]]>=2).map(c=>[c,1,{2:1,3:2,4:3,5:4,6:6}[GRADE[c[0]]],"本土語",null]),
 // 打鼓
 ["三甲",0,2,"打鼓",null],["三乙",0,3,"打鼓",null],["四甲",0,4,"打鼓",null],["四乙",0,5,"打鼓",null],["四丙",0,6,"打鼓",null],
 ["一甲",1,2,"打鼓",null],["一乙",1,3,"打鼓",null],["一丙",1,4,"打鼓",null],
 // 創課（科創學堂）
 ["五甲",3,2,"科創學堂",null],["五乙",3,3,"科創學堂",null],["六甲",3,4,"科創學堂",null],["六乙",3,5,"科創學堂",null],["六丙",3,6,"科創學堂",null],
];
function solve(assignments,seed){
 let rnd=mulberry(seed);
 let grid={},teacherBusy={},roomBusy={},foreignBusy={},placed=[],unplaced=[];
 const key=(c,d,p)=>c+"|"+d+"|"+p;
 // 複製待排
 let tasks=[];
 assignments.forEach(a=>{let[teacher,cls,subj,n,opt={}]=a;
   if(opt.double&&n>=2){tasks.push({teacher,cls,subj,len:2,opt});n-=2}
   for(let i=0;i<n;i++)tasks.push({teacher,cls,subj,len:1,opt});
 });
 // 先放固定時段（從 tasks 扣除對應一節）
 FIXED.forEach(([cls,d,p,subj,teacher])=>{
   let i=tasks.findIndex(t=>t.cls===cls&&t.subj===subj&&t.len===1&&(!teacher||t.teacher===teacher));
   if(i<0&&subj==="打鼓")i=tasks.findIndex(t=>t.cls===cls&&t.subj==="生活"&&t.len===1);
   let orig=i>=0?tasks.splice(i,1)[0]:null; let t=orig?{...orig,subj,teacher:teacher||(subj==="打鼓"?"（固定活動）":orig.teacher)}:{teacher:teacher||"（固定活動）",cls,subj,len:1,opt:{}};
   place(t,d,p,true);
 });
 function can(t,d,p){
   for(let k=0;k<t.len;k++){let pp=p+k;if(pp>6)return false;
     if(GRADE[t.cls[0]]<=2&&pp>4&&d!==1)return false;
     if(pp===5&&d===1)return false; // 週二5固定已放
     if(grid[key(t.cls,d,pp)])return false;
     if(teacherBusy[t.teacher+"|"+d+"|"+pp])return false;
     if(t.opt.room&&roomBusy[t.opt.room+"|"+d+"|"+pp])return false;
     if(t.opt.foreign&&foreignBusy[d+"|"+pp])return false;
     if(t.opt.foreign&&![1,2,4].includes(d))return false;
     if(t.subj==="本土語"&&GRADE[t.cls[0]]===1&&d===1)return false;
   }
   if(t.len===2&&(p===4))return false; // 連堂不跨午休
   return true;
 }
 function place(t,d,p,fixed){
   for(let k=0;k<t.len;k++){let pp=p+k;let cell={teacher:t.teacher,cls:t.cls,subj:t.subj,day:d,period:pp,room:t.opt.room||"",foreign:!!t.opt.foreign,fixed:!!fixed};
     grid[key(t.cls,d,pp)]=cell;teacherBusy[t.teacher+"|"+d+"|"+pp]=1;
     if(t.opt.room)roomBusy[t.opt.room+"|"+d+"|"+pp]=1;
     if(t.opt.foreign)foreignBusy[d+"|"+pp]=1;
     placed.push(cell);}
 }
 // 排序：連堂、科任、外師優先，導師課最後
 tasks.sort((a,b)=>{
   const score=t=>(GRADE[t.cls[0]]<=2&&t.teacher!==HOMEROOM[t.cls]?-10:0)+(t.len===2?0:2)+(t.teacher!==HOMEROOM[t.cls]?0:4)+(t.opt.foreign?-1:0)+(t.opt.room?-1:0);
   return score(a)-score(b)||rnd()-.5;
 });
 // 每日節數計數（均衡）
 let dayCount={};
 placed.forEach(c=>{dayCount[c.teacher+"|"+c.day]=(dayCount[c.teacher+"|"+c.day]||0)+1});
 tasks.forEach(t=>{
   let cands=[];
   for(let d=0;d<5;d++)for(let p=1;p<=6;p++)if(can(t,d,p)){
     let s=rnd()*2+(dayCount[t.teacher+"|"+d]||0)*3;
     // 同科目同日避免重複（連堂除外）
     if(slotsFor(t.cls).some(([dd,pp])=>dd===d&&grid[key(t.cls,dd,pp)]&&grid[key(t.cls,dd,pp)].subj===t.subj))s+=4;
     // 低年級導師每天至少一堂科任：科任課優先補沒有科任的日子
     if(GRADE[t.cls[0]]<=2&&t.teacher!==HOMEROOM[t.cls]){
       let hasSpec=[1,2,3,4,5,6].some(pp=>{let c=grid[key(t.cls,d,pp)];return c&&c.teacher!==HOMEROOM[t.cls]});
       s+=hasSpec?40:-20;
     }
     cands.push([s,d,p]);
   }
   if(!cands.length){unplaced.push(t);return}
   cands.sort((a,b)=>a[0]-b[0]);
   let[,d,p]=cands[0];place(t,d,p,false);
   dayCount[t.teacher+"|"+d]=(dayCount[t.teacher+"|"+d]||0)+t.len;
 });
 return{grid,placed,unplaced};
}
function mulberry(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}

function repair(result){
 let {placed}=result;
 for(let iter=0;iter<50;iter++){
  let changed=false;
  for(let cls of CLASSES.filter(c=>GRADE[c[0]]<=2)){
   for(let d=0;d<5;d++){
    let dayCells=placed.filter(c=>c.cls===cls&&c.day===d);
    if(dayCells.some(c=>c.teacher!==HOMEROOM[cls]))continue;
    // 找其他天可移入的科任課（該天至少2節科任或固定打鼓那天）
    outer:
    for(let c of placed.filter(x=>x.cls===cls&&x.teacher!==HOMEROOM[cls]&&!x.fixed)){
      let srcDay=placed.filter(x=>x.cls===cls&&x.day===c.day&&x.teacher!==HOMEROOM[cls]);
      if(srcDay.length<2)continue;
      for(let h of dayCells.filter(x=>x.teacher===HOMEROOM[cls]&&!x.fixed)){
        // 交換 c 與 h 的時段，檢查老師/外師衝突
        let conflict=placed.some(x=>x!==c&&x!==h&&((x.teacher===c.teacher&&x.day===d&&x.period===h.period)||(x.teacher===h.teacher&&x.day===c.day&&x.period===c.period)||(c.foreign&&x.foreign&&x.day===d&&x.period===h.period)));
        if(conflict)continue;
        if(c.foreign&&![1,2,4].includes(d))continue;
        let cd=c.day,cp=c.period;c.day=d;c.period=h.period;h.day=cd;h.period=cp;
        changed=true;break outer;
      }
    }
   }
  }
  if(!changed)break;
 }
 result.grid={};placed.forEach(c=>result.grid[c.cls+"|"+c.day+"|"+c.period]=c);
 return result;
}
function validate(result){
 let issues=[];let{grid,placed,unplaced}=result;
 unplaced.forEach(t=>issues.push(`未排入：${t.cls} ${t.subj}（${t.teacher}）`));
 // 老師/教室衝堂
 let seen={};
 placed.forEach(c=>{let k=c.teacher+"|"+c.day+"|"+c.period;if(seen[k])issues.push(`老師衝堂：${c.teacher} 週${c.day+1}第${c.period}節`);seen[k]=1;
   if(c.room){let r=c.room+"|"+c.day+"|"+c.period;if(seen[r])issues.push(`教室衝堂：${c.room} 週${c.day+1}第${c.period}節`);seen[r]=1}});
 // 低年級導師每天科任
 CLASSES.filter(c=>GRADE[c[0]]<=2).forEach(cls=>{for(let d=0;d<5;d++){
   let has=[1,2,3,4,5,6].some(p=>{let c=grid[cls+"|"+d+"|"+p];return c&&c.teacher!==HOMEROOM[cls]});
   if(!has)issues.push(`${cls} 週${d+1} 導師整天無科任課`);}});
 return issues;
}
function autoSchedule(assignments,tries=300){
 let best=null;
 for(let i=0;i<tries;i++){let r=repair(solve(assignments,1000+i*77));let iss=validate(r);
   let score=r.unplaced.length*100+iss.length;
   if(!best||score<best.score)best={result:r,issues:iss,score};
   if(score===0)break;}
 return best;
}
if(typeof module!=="undefined"){const d=require("./data.js");
 module.exports={solve,validate,autoSchedule,FIXED,slotsFor};
 if(require.main===module){let b=autoSchedule(d.ASSIGNMENTS,500);
   let total=d.ASSIGNMENTS.reduce((s,a)=>s+a[3],0);
   console.log("總節數",total,"已排",b.result.placed.length,"未排",b.result.unplaced.length);
   console.log("問題",b.issues.length);b.issues.slice(0,30).forEach(x=>console.log(x));}}
