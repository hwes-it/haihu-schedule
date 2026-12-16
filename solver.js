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
 // 音樂特色課（原打鼓）：週一第2節始依序3甲乙（合班）、4甲乙（合班）、4丙；週二第2節始依序1甲、1乙丙（合班）、2甲乙（合班，避開週二第5節全校固定）
 ["三甲",0,2,"音樂特色課",null],["三乙",0,2,"音樂特色課",null],
 ["四甲",0,3,"音樂特色課",null],["四乙",0,3,"音樂特色課",null],
 ["四丙",0,4,"音樂特色課",null],
 ["一甲",1,2,"音樂特色課",null],
 ["一乙",1,3,"音樂特色課",null],["一丙",1,3,"音樂特色課",null],
 ["二甲",1,4,"音樂特色課",null],["二乙",1,4,"音樂特色課",null],
 // 創課（科創學堂）
 ["五甲",3,2,"科創學堂",null],["五乙",3,3,"科創學堂",null],["六甲",3,4,"科創學堂",null],["六乙",3,5,"科創學堂",null],["六丙",3,6,"科創學堂",null],
 // 四年級週四游泳課：第2節必須體育（第3、4節導師課在 solve 預排、checkAll 核對）
 ...CLASSES.filter(c=>GRADE[c[0]]===4).map(c=>[c,3,2,"體育",null]),
];
const FEATURE="音樂特色課";
function normSubj(subj){return subj==="打鼓"?FEATURE:subj}
function normLocks(locks){let seen=new Set(),out=[];
 (locks||[]).forEach(l=>{if(!l||!CLASSES.includes(l.cls))return;let d=+l.day,pp=+l.period;
  if(!(d>=0&&d<=4&&pp>=1&&pp<=7))return;let k=l.cls+"|"+d+"|"+pp;
  if(seen.has(k))return;seen.add(k);out.push({cls:l.cls,day:d,period:pp,note:l.note||""});});
 return out;}
function solve(assignments,seed,resourceLocks){
 resourceLocks=normLocks(resourceLocks);
 const lockSet=new Set(resourceLocks.map(l=>l.cls+"|"+l.day+"|"+l.period));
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
   if(i<0&&subj===FEATURE)for(let alt of["生活","彈性","綜合"]){i=tasks.findIndex(t=>t.cls===cls&&t.subj===alt&&t.len===1&&!t.opt.foreign);if(i>=0)break;}
   let orig=i>=0?tasks.splice(i,1)[0]:null; let t=orig?{...orig,subj,featureFrom:subj===FEATURE?orig.subj:undefined,teacher:teacher||(subj===FEATURE?"（固定活動）":orig.teacher)}:{teacher:teacher||"（固定活動）",cls,subj,len:1,opt:{}};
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
 // 資源班先排（先綁定）：抽離鎖定格不排科任課，保留該班導師課（優先國語/數學），學生抽離時班上為導師課；全校仍排滿420節
 resourceLocks.forEach(l=>{
   let existing=grid[key(l.cls,l.day,l.period)];
   if(existing){if(existing.teacher===HOMEROOM[l.cls])existing.resourceLock=true;return;}
   let pref=["國語","數學","生活","社會","綜合","神機妙算","飛閱時空","Yu眾不同"];
   let i=-1;
   for(let s of pref){i=tasks.findIndex(t=>t.cls===l.cls&&t.teacher===HOMEROOM[l.cls]&&t.subj===s&&t.len===1&&!t.opt.foreign);if(i>=0)break;}
   if(i<0)i=tasks.findIndex(t=>t.cls===l.cls&&t.teacher===HOMEROOM[l.cls]&&t.len===1&&!t.opt.foreign);
   if(i>=0){let t=tasks.splice(i,1)[0];t.resourceLock=true;place(t,l.day,l.period,true);}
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
     // 音樂課固定星期三、四、五上午（第1-4節）
     if(t.subj==="音樂"&&(![2,3,4].includes(d)||pp>4))return false;
     // 資源班抽離鎖定格：只允許導師課，科任課避開
     if(lockSet.has(t.cls+"|"+d+"|"+pp)&&t.teacher!==HOMEROOM[t.cls])return false;
     // 四年級週四游泳：第3、4節只排導師課
     if(GRADE[t.cls[0]]===4&&d===3&&(pp===3||pp===4)&&t.teacher!==HOMEROOM[t.cls])return false;
   }
   if(t.len===2&&(p===4||p===6))return false; // 連堂不跨午休（第4-5節）、不跨整潔活動（第6-7節）
   return true;
 }
 function place(t,d,p,fixed){
   for(let k=0;k<t.len;k++){let pp=p+k;let cell={teacher:t.teacher,cls:t.cls,subj:t.subj,day:d,period:pp,room:t.opt.room||"",foreign:!!t.opt.foreign,fixed:!!fixed,featureFrom:t.featureFrom||"",resourceLock:!!t.resourceLock};
     grid[key(t.cls,d,pp)]=cell;teacherBusy[t.teacher+"|"+d+"|"+pp]=1;
     if(t.opt.room)roomBusy[t.opt.room+"|"+d+"|"+pp]=1;
     if(t.opt.foreign)foreignBusy[d+"|"+pp]=1;
     placed.push(cell);}
 }
 // 排序：連堂、科任、外師優先，導師課最後
 tasks.sort((a,b)=>{
   const score=t=>(GRADE[t.cls[0]]<=2&&t.teacher!==HOMEROOM[t.cls]?-10:0)+(t.subj==="音樂"?-8:0)+(t.len===2?0:2)+(t.teacher!==HOMEROOM[t.cls]?0:4)+(t.opt.foreign?-1:0)+(t.opt.room?-1:0);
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

function repair(result,resourceLocks){
 const lockSet=new Set(normLocks(resourceLocks).map(l=>l.cls+"|"+l.day+"|"+l.period));
 let {placed}=result;
 for(let iter=0;iter<50;iter++){
  let changed=false;
  for(let cls of CLASSES.filter(c=>GRADE[c[0]]<=2)){
   for(let d=0;d<5;d++){
    let dayCells=placed.filter(c=>c.cls===cls&&c.day===d);
    if(dayCells.some(c=>c.teacher!==HOMEROOM[cls]))continue;
    // 找其他天可移入的科任課（該天至少2節科任或固定音樂特色課那天）
    outer:
    for(let c of placed.filter(x=>x.cls===cls&&x.teacher!==HOMEROOM[cls]&&!x.fixed)){
      let srcDay=placed.filter(x=>x.cls===cls&&x.day===c.day&&x.teacher!==HOMEROOM[cls]);
      if(srcDay.length<2)continue;
      for(let h of dayCells.filter(x=>x.teacher===HOMEROOM[cls]&&!x.fixed)){
        // 交換 c 與 h 的時段，檢查老師/外師衝突
        let conflict=placed.some(x=>x!==c&&x!==h&&((x.teacher===c.teacher&&x.day===d&&x.period===h.period)||(x.teacher===h.teacher&&x.day===c.day&&x.period===c.period)||(c.foreign&&x.foreign&&x.day===d&&x.period===h.period)));
        if(conflict)continue;
        if(c.foreign&&![1,2,4].includes(d))continue;
        // 音樂課只能在週三四五上午，修復交換不可移出
        if(c.subj==="音樂"&&(![2,3,4].includes(d)||h.period>4))continue;
        // 資源班鎖定格不可被交換換入科任課或換出導師課
        if(lockSet.has(cls+"|"+d+"|"+h.period)||lockSet.has(cls+"|"+c.day+"|"+c.period))continue;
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
function checkAll(result,assignments,resourceLocks){
 resourceLocks=normLocks(resourceLocks);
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
 // 音樂課固定星期三、四、五上午（第1-4節）
 placed.filter(c=>c.subj==="音樂").forEach(c=>{
  if(![2,3,4].includes(c.day)||c.period>4)
   add(`🎵 音樂課時段錯誤：${c.cls} 音樂排在週${D[c.day]}第${c.period}節，音樂課固定星期三、四、五上午（第1-4節）`,c.cls,c.day,c.period);});
 // 資源班先排鎖定：抽離格必須保留導師課，不可排科任/固定活動課
 resourceLocks.forEach(l=>{
  let c=grid[l.cls+"|"+l.day+"|"+l.period];
  if(!c)add(`🔒 資源班鎖定衝突：${l.cls} 週${D[l.day]}第${l.period}節是資源班抽離鎖定格，目前是空堂，應保留導師（${HOMEROOM[l.cls]}）的課`,l.cls,l.day,l.period);
  else if(c.teacher!==HOMEROOM[l.cls])
   add(`🔒 資源班鎖定衝突：${l.cls} 週${D[l.day]}第${l.period}節是資源班抽離鎖定格，目前排「${c.subj}（${c.teacher}）」，應保留導師（${HOMEROOM[l.cls]}）的課、科任課避開`,l.cls,l.day,l.period);});
 // 音樂特色課多班同節：只有綁定的合班組合可以同節，其餘同節＝老師/場地衝堂
 let drum={},allowedGroups={};
 FIXED.filter(([cls,d,p,subj])=>subj===FEATURE).forEach(([cls,d,p])=>{let k=d+"|"+p;(allowedGroups[k]=allowedGroups[k]||[]).push(cls)});
 placed.filter(c=>normSubj(c.subj)===FEATURE).forEach(c=>{let k=c.day+"|"+c.period;(drum[k]=drum[k]||[]).push(c)});
 Object.entries(drum).forEach(([k,list])=>{
  let allowed=(allowedGroups[k]||[]).slice().sort().join(",");
  let actual=list.map(c=>c.cls).sort().join(",");
  if(list.length>1&&actual!==allowed)
   add(`🎵 音樂特色課衝堂：週${D[list[0].day]}第${list[0].period}節 ${list.map(c=>c.cls).join("、")} 同時上音樂特色課（只有綁定合班可以同節）`,list[list.length-1].cls,list[0].day,list[0].period);});
 // 固定課程時段（先綁定）：音樂特色課、創客/創課（五六年級科創學堂）、本土語（二年級以上）、週二第5節；資源班鎖定另查
 const fixedSet=new Set(FIXED.map(([cls,d,p,subj])=>cls+"|"+d+"|"+p+"|"+subj));
 FIXED.forEach(([cls,d,p,subj])=>{
  if(GRADE[cls[0]]===4&&d===3&&p===2&&subj==="體育")return; // 游泳規則下方專門判定，避免重複訊息
  let c=grid[cls+"|"+d+"|"+p];
  if(!c||normSubj(c.subj)!==subj)
   add(`📌 固定課程被移動：${cls} 週${D[d]}第${p}節應為「${subj}」，目前是「${c?c.subj:"空堂"}」`,cls,d,p);
 });
 placed.forEach(c=>{
  let g=GRADE[c.cls[0]];
  let isFixedCourse=normSubj(c.subj)===FEATURE||(c.subj==="科創學堂"&&g>=5)||(c.subj==="本土語"&&g>=2);
  if(isFixedCourse&&!fixedSet.has(c.cls+"|"+c.day+"|"+c.period+"|"+normSubj(c.subj))){
   let name=normSubj(c.subj)===FEATURE?"音樂特色課":c.subj==="科創學堂"?"創客（創課）":"本土語";
   let home=FIXED.find(([cls,d,p,subj])=>cls===c.cls&&subj===normSubj(c.subj));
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
  // 節數排滿（音樂特色課由生活/彈性/綜合節數抵扣）
  let exp={},got={};
  assignments.forEach(a=>{let k=a[1]+"|"+a[2];exp[k]=(exp[k]||0)+a[3]});
  placed.forEach(c=>{let subj=normSubj(c.subj)===FEATURE?(c.featureFrom||c.drumFrom||"生活"):c.subj;let k=c.cls+"|"+subj;got[k]=(got[k]||0)+1});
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
function validate(result,assignments,resourceLocks){
 return checkAll(result,assignments,resourceLocks).map(i=>i.msg);
}
function autoSchedule(assignments,tries=300,resourceLocks){
 let best=null;
 for(let i=0;i<tries;i++){let r=repair(solve(assignments,1000+i*77,resourceLocks),resourceLocks);let iss=validate(r,assignments,resourceLocks);
   let score=r.unplaced.length*100+iss.length;
   if(!best||score<best.score)best={result:r,issues:iss,score};
   if(score===0)break;}
 return best;
}
if(typeof module!=="undefined"){const d=require("./data.js");
 module.exports={solve,validate,checkAll,autoSchedule,FIXED,slotsFor,isSlot,AFTERNOON_DAYS,FEATURE,normSubj,normLocks};
 if(require.main===module){let b=autoSchedule(d.ASSIGNMENTS,500);
   let total=d.ASSIGNMENTS.reduce((s,a)=>s+a[3],0);
   console.log("總節數",total,"已排",b.result.placed.length,"未排",b.result.unplaced.length);
   console.log("問題",b.issues.length);b.issues.slice(0,30).forEach(x=>console.log(x));}}
