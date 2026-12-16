// 海湖排課求解器
if(typeof module!=="undefined"){const _d=require("./data.js");global.CLASSES=_d.CLASSES;global.GRADE=_d.GRADE;global.HOMEROOM=_d.HOMEROOM;}
// 一天7節：上午第1-4節、下午第5-7節。下午上課日依114學年度課表：低年級僅週二、中年級週一二四、高年級週一二四五（週三全校下午無課）
const AFTERNOON_DAYS={1:[1],2:[1],3:[0,1,3],4:[0,1,3],5:[0,1,3,4],6:[0,1,3,4]};
function isSlot(cls,d,p){if(p<1||p>7||d<0||d>4)return false;if(p<=4)return true;return AFTERNOON_DAYS[GRADE[cls[0]]].includes(d)}
function slotsFor(cls){const s=[];for(let d=0;d<5;d++)for(let p=1;p<=7;p++)if(isSlot(cls,d,p))s.push([d,p]);return s}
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
 // 四年級週四游泳課：第2節必須體育（第3、4節導師課在 solve 預排、checkAll 核對）
 ...CLASSES.filter(c=>GRADE[c[0]]===4).map(c=>[c,3,2,"體育",null]),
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
   if(i<0&&subj==="打鼓")for(let alt of["生活","彈性","綜合"]){i=tasks.findIndex(t=>t.cls===cls&&t.subj===alt&&t.len===1&&!t.opt.foreign);if(i>=0)break;}
   let orig=i>=0?tasks.splice(i,1)[0]:null; let t=orig?{...orig,subj,drumFrom:subj==="打鼓"?orig.subj:undefined,teacher:teacher||(subj==="打鼓"?"（固定活動）":orig.teacher)}:{teacher:teacher||"（固定活動）",cls,subj,len:1,opt:{}};
   place(t,d,p,true);
 });
 // 四年級週四游泳課：第3、4節預排該班導師的課（優先國語/數學等導師主科，避開外師協同課）
 CLASSES.filter(c=>GRADE[c[0]]===4).forEach(cls=>{
   [3,4].forEach(p=>{
     if(grid[key(cls,3,p)])return;
     let pref=["國語","數學","社會","神機妙算","飛閱時空","綜合"];
     let i=-1;
     for(let s of pref){i=tasks.findIndex(t=>t.cls===cls&&t.teacher===HOMEROOM[cls]&&t.subj===s&&t.len===1&&!t.opt.foreign);if(i>=0)break;}
     if(i<0)i=tasks.findIndex(t=>t.cls===cls&&t.teacher===HOMEROOM[cls]&&t.len===1&&!t.opt.foreign);
     if(i>=0)place(tasks.splice(i,1)[0],3,p,true);
   });
 });
 function can(t,d,p){
   for(let k=0;k<t.len;k++){let pp=p+k;if(pp>7)return false;
     if(!isSlot(t.cls,d,pp))return false;
     if(pp===5&&d===1)return false; // 週二5固定已放
     if(grid[key(t.cls,d,pp)])return false;
     if(teacherBusy[t.teacher+"|"+d+"|"+pp])return false;
     if(t.opt.room&&roomBusy[t.opt.room+"|"+d+"|"+pp])return false;
     if(t.opt.foreign&&foreignBusy[d+"|"+pp])return false;
     if(t.opt.foreign&&![1,2,4].includes(d))return false;
     if(t.subj==="本土語"&&GRADE[t.cls[0]]===1&&d===1)return false;
     // 四年級週四游泳：第3、4節只排導師課
     if(GRADE[t.cls[0]]===4&&d===3&&(pp===3||pp===4)&&t.teacher!==HOMEROOM[t.cls])return false;
   }
   if(t.len===2&&(p===4||p===6))return false; // 連堂不跨午休（第4-5節）、不跨整潔活動（第6-7節）
   return true;
 }
 function place(t,d,p,fixed){
   for(let k=0;k<t.len;k++){let pp=p+k;let cell={teacher:t.teacher,cls:t.cls,subj:t.subj,day:d,period:pp,room:t.opt.room||"",foreign:!!t.opt.foreign,fixed:!!fixed,drumFrom:t.drumFrom||""};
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
   for(let d=0;d<5;d++)for(let p=1;p<=7;p++)if(can(t,d,p)){
     let s=rnd()*2+(dayCount[t.teacher+"|"+d]||0)*3;
     // 同科目同日避免重複（連堂除外）
     if(slotsFor(t.cls).some(([dd,pp])=>dd===d&&grid[key(t.cls,dd,pp)]&&grid[key(t.cls,dd,pp)].subj===t.subj))s+=4;
     // 低年級導師每天至少一堂科任：科任課優先補沒有科任的日子
     if(GRADE[t.cls[0]]<=2&&t.teacher!==HOMEROOM[t.cls]){
       let hasSpec=[1,2,3,4,5,6,7].some(pp=>{let c=grid[key(t.cls,d,pp)];return c&&c.teacher!==HOMEROOM[t.cls]});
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
// 統一衝堂核對：拖拉即時檢查（validate）與全校核對（index runCheck）共用
function checkAll(result,assignments){
 let issues=[];let{grid,placed,unplaced}=result;const D="一二三四五";
 const add=(msg,cls,day,period)=>issues.push({msg,cls,day,period});
 (unplaced||[]).forEach(t=>add(`📚 未排入：${t.cls} ${t.subj}（${t.teacher}）`,t.cls,0,1));
 // 老師衝堂 / 教室衝堂 / 外師衝堂與時段
 let seen={};
 placed.forEach(c=>{
  if(c.teacher!=="（固定活動）"){
   let k=c.teacher+"|"+c.day+"|"+c.period;
   if(seen[k])add(`👩‍🏫 老師衝堂：${c.teacher} 週${D[c.day]}第${c.period}節同時上 ${seen[k].cls} 與 ${c.cls}（${c.subj}）`,c.cls,c.day,c.period);
   else seen[k]=c;
  }
  if(c.room){let r="room|"+c.room+"|"+c.day+"|"+c.period;
   if(seen[r])add(`🏫 教室衝堂：${c.room} 週${D[c.day]}第${c.period}節 ${seen[r].cls} 與 ${c.cls} 同時使用`,c.cls,c.day,c.period);
   else seen[r]=c;}
  if(c.foreign){let f="foreign|"+c.day+"|"+c.period;
   if(seen[f])add(`🌍 外師衝堂：週${D[c.day]}第${c.period}節 ${seen[f].cls} 與 ${c.cls} 同時需要外師`,c.cls,c.day,c.period);
   else seen[f]=c;
   if(![1,2,4].includes(c.day))add(`🌍 外師時段錯誤：${c.cls} ${c.subj} 排在週${D[c.day]}第${c.period}節，外師只在週二三五`,c.cls,c.day,c.period);
   let g=GRADE[c.cls[0]];
   let okSubj=g<=2?["生活"]:g<=4?["健康"]:["美勞","健康"];
   if(!okSubj.includes(c.subj))add(`🌍 外師科目錯誤：${c.cls} 外師課是「${c.subj}」，應為${okSubj.join("或")}（單週低年級生活/高年級美勞、雙週中高年級健康）`,c.cls,c.day,c.period);
  }
 });
 // 排在非上課時段（低年級非週二下午、中年級週三五下午、高年級週三下午、第8節以後）
 placed.forEach(c=>{if(!isSlot(c.cls,c.day,c.period))
  add(`🚫 非上課時段：${c.cls} ${c.subj} 排在週${D[c.day]}第${c.period}節，該時段不上課`,c.cls,c.day,c.period);});
 // 空堂未排滿（每班應排滿所有上課時段）
 CLASSES.forEach(cls=>{let empty=slotsFor(cls).filter(([d,p])=>!grid[cls+"|"+d+"|"+p]);
  if(empty.length)add(`📚 空堂未排滿：${cls} 還有 ${empty.length} 節空堂（${empty.map(([d,p])=>"週"+D[d]+"第"+p+"節").join("、")}）`,cls,empty[0][0],empty[0][1]);});
 // 打鼓多班同節＝打鼓老師/場地衝堂（打鼓老師欄為「（固定活動）」，不能用老師衝堂判定）
 let drum={};
 placed.filter(c=>c.subj==="打鼓").forEach(c=>{let k=c.day+"|"+c.period;(drum[k]=drum[k]||[]).push(c)});
 Object.values(drum).forEach(list=>{if(list.length>1)
  add(`🥁 打鼓衝堂：週${D[list[0].day]}第${list[0].period}節 ${list.map(c=>c.cls).join("、")} 同時打鼓（打鼓老師/場地只有一組）`,list[list.length-1].cls,list[0].day,list[0].period);});
 // 固定課程時段：打鼓、創課（五六年級科創學堂）、各語（二年級以上本土語）、週二第5節
 const fixedSet=new Set(FIXED.map(([cls,d,p,subj])=>cls+"|"+d+"|"+p+"|"+subj));
 FIXED.forEach(([cls,d,p,subj])=>{
  if(GRADE[cls[0]]===4&&d===3&&p===2&&subj==="體育")return; // 游泳規則下方專門判定，避免重複訊息
  let c=grid[cls+"|"+d+"|"+p];
  if(!c||c.subj!==subj)
   add(`📌 固定課程被移動：${cls} 週${D[d]}第${p}節應為「${subj}」，目前是「${c?c.subj:"空堂"}」`,cls,d,p);
 });
 placed.forEach(c=>{
  let g=GRADE[c.cls[0]];
  let isFixedCourse=c.subj==="打鼓"||(c.subj==="科創學堂"&&g>=5)||(c.subj==="本土語"&&g>=2);
  if(isFixedCourse&&!fixedSet.has(c.cls+"|"+c.day+"|"+c.period+"|"+c.subj)){
   let name=c.subj==="打鼓"?"打鼓":c.subj==="科創學堂"?"創課":"各語";
   let home=FIXED.find(([cls,d,p,subj])=>cls===c.cls&&subj===c.subj);
   add(`📌 ${name}不在固定時段：${c.cls} ${c.subj} 目前在週${D[c.day]}第${c.period}節`+(home?`，固定時段是週${D[home[1]]}第${home[2]}節`:""),c.cls,c.day,c.period);
  }
 });
 // 四年級週四游泳課：第2節體育、第3/4節導師課
 CLASSES.filter(c=>GRADE[c[0]]===4).forEach(cls=>{
  let c2=grid[cls+"|3|2"];
  if(!c2||c2.subj!=="體育")
   add(`🏊 游泳課規則：${cls} 週四第2節必須是體育課，目前是「${c2?c2.subj+"（"+c2.teacher+"）":"空堂"}」`,cls,3,2);
  [3,4].forEach(p=>{
   let c=grid[cls+"|3|"+p];
   if(!c||c.teacher!==HOMEROOM[cls])
    add(`🏊 游泳課規則：${cls} 週四第${p}節必須是導師（${HOMEROOM[cls]}）的課，目前是「${c?c.subj+"（"+c.teacher+"）":"空堂"}」`,cls,3,p);
  });
 });
 if(assignments){
  // 自然/美勞連堂被拆
  assignments.forEach(a=>{let[teacher,cls,subj,n,opt={}]=a;
   if(!opt.double)return;
   let cells=placed.filter(c=>c.cls===cls&&c.subj===subj&&c.teacher===teacher);
   let hasPair=cells.some(c=>cells.some(o=>o.day===c.day&&o.period===c.period+1&&c.period!==4&&c.period!==6));
   if(cells.length>=2&&!hasPair)add(`🔗 連堂被拆：${cls} ${subj}（${teacher}）${cells.length}節沒有兩節連堂`,cls,cells[0].day,cells[0].period);
  });
  // 節數排滿（打鼓由生活節數抵扣）
  let exp={},got={};
  assignments.forEach(a=>{let k=a[1]+"|"+a[2];exp[k]=(exp[k]||0)+a[3]});
  placed.forEach(c=>{let subj=c.subj==="打鼓"?(c.drumFrom||"生活"):c.subj;let k=c.cls+"|"+subj;got[k]=(got[k]||0)+1});
  Object.keys(exp).forEach(k=>{let[cls,subj]=k.split("|");let g=got[k]||0;
   if(g<exp[k])add(`📚 節數未排滿：${cls} ${subj} 應排 ${exp[k]} 節，實際 ${g} 節`,cls,0,1);
   if(g>exp[k])add(`📚 節數超出：${cls} ${subj} 應排 ${exp[k]} 節，實際 ${g} 節`,cls,0,1);});
 }
 // 低年級導師每天科任課
 CLASSES.filter(c=>GRADE[c[0]]<=2).forEach(cls=>{for(let d=0;d<5;d++){
   let has=placed.some(c=>c.cls===cls&&c.day===d&&c.teacher!==HOMEROOM[cls]);
   if(!has)add(`🧑‍🏫 ${cls} 週${D[d]}導師整天無科任課（低年級導師每天至少一堂）`,cls,d,1);}});
 return issues;
}
function validate(result,assignments){
 return checkAll(result,assignments).map(i=>i.msg);
}
function autoSchedule(assignments,tries=300){
 let best=null;
 for(let i=0;i<tries;i++){let r=repair(solve(assignments,1000+i*77));let iss=validate(r,assignments);
   let score=r.unplaced.length*100+iss.length;
   if(!best||score<best.score)best={result:r,issues:iss,score};
   if(score===0)break;}
 return best;
}
if(typeof module!=="undefined"){const d=require("./data.js");
 module.exports={solve,validate,checkAll,autoSchedule,FIXED,slotsFor,isSlot,AFTERNOON_DAYS};
 if(require.main===module){let b=autoSchedule(d.ASSIGNMENTS,500);
   let total=d.ASSIGNMENTS.reduce((s,a)=>s+a[3],0);
   console.log("總節數",total,"已排",b.result.placed.length,"未排",b.result.unplaced.length);
   console.log("問題",b.issues.length);b.issues.slice(0,30).forEach(x=>console.log(x));}}
