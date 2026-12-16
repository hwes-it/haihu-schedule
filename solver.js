// 海湖排課求解器
if(typeof module!=="undefined"){const _d=require("./data.js");global.CLASSES=_d.CLASSES;global.GRADE=_d.GRADE;global.HOMEROOM=_d.HOMEROOM;}
// 一天7節：上午第1-4節、下午第5-7節。下午上課日依114學年度課表：低年級僅週二、中年級週一二四、高年級週一二四五（週三全校下午無課）
const AFTERNOON_DAYS={1:[1],2:[1],3:[0,1,3],4:[0,1,3],5:[0,1,3,4],6:[0,1,3,4]};
function isSlot(cls,d,p){if(p<1||p>7||d<0||d>4)return false;if(p<=4)return true;return AFTERNOON_DAYS[GRADE[cls[0]]].includes(d)}
const CLASS_SLOTS={};
function slotsFor(cls){if(!CLASS_SLOTS[cls]){const s=[];for(let d=0;d<5;d++)for(let p=1;p<=7;p++)if(isSlot(cls,d,p))s.push([d,p]);CLASS_SLOTS[cls]=s;}return CLASS_SLOTS[cls]}
const FEATURE="音樂特色課";
// 綁定課程設定（創客、音樂特色課、本土語先綁定再排；資源班抽離鎖定另以 resourceLocks 輸入）：
// 預設值＝目前學校規則，系統「綁定課程」頁籤可編輯（班級順序、星期、起始節次、合班組合），存 localStorage。
const DEFAULT_BINDINGS={
 // 創客（創課/科創學堂）：星期四第2節始，依班級順序每班一節
 maker:{day:3,start:2,classes:["五甲","五乙","六甲","六乙","六丙"]},
 // 音樂特色課：每組依序佔一節，組內為合班
 feature:{sequences:[
  {day:0,start:2,groups:[["三甲","三乙"],["四甲","四乙"],["四丙"]]},
  {day:1,start:2,groups:[["一甲"],["一乙","一丙"],["二甲","二乙"]]}]},
 // 本土語（各語）：星期二依年段固定節次（0＝該年段不綁定）
 native:{day:1,gradePeriod:{2:1,3:2,4:3,5:4,6:6}},
};
function cloneBindings(b){return JSON.parse(JSON.stringify(b))}
function normBindings(b){
 let out=cloneBindings(DEFAULT_BINDINGS);
 if(!b||typeof b!=="object")return out;
 const okDay=d=>Number.isInteger(+d)&&+d>=0&&+d<=4, okPer=p=>Number.isInteger(+p)&&+p>=1&&+p<=7;
 if(b.maker&&okDay(b.maker.day)&&okPer(b.maker.start)&&Array.isArray(b.maker.classes)){
  let cls=b.maker.classes.filter(c=>CLASSES.includes(c));
  if(cls.length)out.maker={day:+b.maker.day,start:+b.maker.start,classes:[...new Set(cls)]};}
 if(b.feature&&Array.isArray(b.feature.sequences)){
  let seqs=b.feature.sequences.filter(q=>q&&okDay(q.day)&&okPer(q.start)&&Array.isArray(q.groups))
   .map(q=>({day:+q.day,start:+q.start,
     groups:q.groups.map(g=>(Array.isArray(g)?g:[]).filter(c=>CLASSES.includes(c))).filter(g=>g.length)}))
   .filter(q=>q.groups.length);
  if(seqs.length)out.feature={sequences:seqs};}
 if(b.native&&okDay(b.native.day)&&b.native.gradePeriod&&typeof b.native.gradePeriod==="object"){
  let gp={};[2,3,4,5,6].forEach(g=>{let v=+b.native.gradePeriod[g];
   gp[g]=(Number.isInteger(v)&&v>=0&&v<=7)?v:DEFAULT_BINDINGS.native.gradePeriod[g];});
  out.native={day:+b.native.day,gradePeriod:gp};}
 return out;
}
function buildFixed(bindings){
 let b=normBindings(bindings);
 return [ // [班級,星期0-4,節,科目,老師或null]
  // 週二第5節全校固定
  ...CLASSES.map(c=>[c,1,5,GRADE[c[0]]<=2?"樂活愛玩客":"綜合",null]),
  // 本土語綁定：依年段固定節次
  ...CLASSES.filter(c=>b.native.gradePeriod[GRADE[c[0]]]>0)
    .map(c=>[c,b.native.day,b.native.gradePeriod[GRADE[c[0]]],"本土語",null]),
  // 音樂特色課綁定：各序列依合班組合順序佔節
  ...b.feature.sequences.flatMap(q=>q.groups.flatMap((g,i)=>g.map(cls=>[cls,q.day,q.start+i,FEATURE,null]))),
  // 創客（科創學堂）綁定：依班級順序佔節
  ...b.maker.classes.map((cls,i)=>[cls,b.maker.day,b.maker.start+i,"科創學堂",null]),
  // 四年級週四游泳課：第2節必須體育（第3、4節導師課在 solve 預排、checkAll 核對）
  ...CLASSES.filter(c=>GRADE[c[0]]===4).map(c=>[c,3,2,"體育",null]),
 ];
}
let BINDINGS=cloneBindings(DEFAULT_BINDINGS);
let FIXED=buildFixed(BINDINGS);
let FIXED_SET=new Set(),FEATURE_GROUPS={};
function setBindings(b){
 BINDINGS=normBindings(b);FIXED=buildFixed(BINDINGS);
 FIXED_SET=new Set(FIXED.map(([cls,d,p,subj])=>cls+"|"+d+"|"+p+"|"+subj));
 FEATURE_GROUPS={};
 FIXED.filter(([cls,d,p,subj])=>subj===FEATURE).forEach(([cls,d,p])=>{let k=d+"|"+p;(FEATURE_GROUPS[k]=FEATURE_GROUPS[k]||[]).push(cls)});
 return BINDINGS;
}
function currentBindings(){return cloneBindings(BINDINGS)}
setBindings(BINDINGS);
// 連續三節規則（使用者澄清：主要是導師不要連續三節）：
// - 中高年級導師連續三節＝硬性衝突（核對列問題、格子標紅）；低年級導師除外不判定。
// - 科任／行政兼課老師連續三節＝軟性提醒（核對列「提醒」不算衝突、不標紅，自動排課輕罰盡量避開）。
// - 四年級週四游泳固定安排（第2節體育＋第3、4節導師課）若體育由導師上必然連續三節，屬學校固定安排，列提醒不算違規；
//   若再連到第1節（連續四節）仍算硬性衝突。
// 午休（第4→5節，約70分鐘）算中斷，整潔活動（第6→7節，僅20分鐘）不算休息，連續區間為上午第1-4節、下午第5-7節。
const CONSEC_BLOCKS=[[1,2,3,4],[5,6,7]];
// 導師身分依任教資料動態判斷（每學年由學校 key，規則不寫死老師名字）：
// 以該班國語課老師為導師（無國語資料時取該班節數最多的老師），無資料時退回建入範例 HOMEROOM。
function deriveHomeroom(assignments){
 let hr={...HOMEROOM};
 if(assignments&&assignments.length){
  CLASSES.forEach(cls=>{
   let rows=assignments.filter(a=>a[1]===cls);
   if(!rows.length)return;
   let guo=rows.filter(a=>a[2]==="國語").sort((a,b)=>b[3]-a[3])[0];
   if(guo){hr[cls]=guo[0];return;}
   let tot={};rows.forEach(a=>tot[a[0]]=(tot[a[0]]||0)+a[3]);
   hr[cls]=Object.entries(tot).sort((a,b)=>b[1]-a[1])[0][0];
  });
 }
 return hr;
}
let HR={...HOMEROOM};
function setHomeroom(assignments){HR=deriveHomeroom(assignments);return HR}
function currentHomeroom(){return HR}
function lowHomerooms(){return new Set(CLASSES.filter(c=>GRADE[c[0]]<=2).map(c=>HR[c]))}
function midHighHomerooms(){return new Set(CLASSES.filter(c=>GRADE[c[0]]>=3).map(c=>HR[c]))}
function isSwimRun(run){
 return run.day===3&&run.periods.join(",")==="2,3,4"
  &&run.cells.every(c=>c.cls===run.cells[0].cls&&GRADE[c.cls[0]]===4&&HR[c.cls]===run.teacher)
  &&run.cells[0].subj==="體育";
}
function consecutiveRuns(placed,assignments){
 if(assignments)setHomeroom(assignments);
 const LOW_HOMEROOMS=lowHomerooms(),MID_HIGH_HOMEROOMS=midHighHomerooms();
 let byTeacherDay={};
 placed.forEach(c=>{
  if(!c.teacher||c.teacher==="（固定活動）"||LOW_HOMEROOMS.has(c.teacher))return;
  let k=c.teacher+"|"+c.day;(byTeacherDay[k]=byTeacherDay[k]||{})[c.period]=c;});
 let runs=[];
 Object.entries(byTeacherDay).forEach(([k,per])=>{
  let[teacher,day]=k.split("|");day=+day;
  CONSEC_BLOCKS.forEach(block=>{
   let run=[];
   block.forEach(p=>{if(per[p])run.push(per[p]);
    else{if(run.length>=3)runs.push({teacher,day,periods:run.map(c=>c.period),cells:run.slice()});run=[];}});
   if(run.length>=3)runs.push({teacher,day,periods:run.map(c=>c.period),cells:run.slice()});
  });});
 runs.forEach(r=>{r.swim=isSwimRun(r);
  r.level=(MID_HIGH_HOMEROOMS.has(r.teacher)&&!r.swim)?"hard":"soft";});
 return runs;
}
// 候選時段放入後，該老師當天最長連續節數（求解器避開連續三節用）
function maxRunWith(busySet,periods){
 let set=new Set(busySet);periods.forEach(p=>set.add(p));let best=0;
 CONSEC_BLOCKS.forEach(block=>{let run=0;
  block.forEach(p=>{run=set.has(p)?run+1:0;if(run>best)best=run;});});
 return best;
}
function normSubj(subj){return subj==="打鼓"?FEATURE:subj}
function normLocks(locks){let seen=new Set(),out=[];
 (locks||[]).forEach(l=>{if(!l||!CLASSES.includes(l.cls))return;let d=+l.day,pp=+l.period;
  if(!(d>=0&&d<=4&&pp>=1&&pp<=7))return;let k=l.cls+"|"+d+"|"+pp;
  if(seen.has(k))return;seen.add(k);out.push({cls:l.cls,day:d,period:pp,note:l.note||""});});
 return out;}
function solve(assignments,seed,resourceLocks,bindings){
 setHomeroom(assignments);if(bindings)setBindings(bindings);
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
 FIXED.forEach(([cls,d,p,subj,teacher0])=>{
   let teacher=teacher0||(d===1&&p===5?HR[cls]:null);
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
     for(let s of pref){i=tasks.findIndex(t=>t.cls===cls&&t.teacher===HR[cls]&&t.subj===s&&t.len===1&&!t.opt.foreign);if(i>=0)break;}
     if(i<0)i=tasks.findIndex(t=>t.cls===cls&&t.teacher===HR[cls]&&t.len===1&&!t.opt.foreign);
     if(i>=0)place(tasks.splice(i,1)[0],3,p,true);
   });
 });
 // 資源班先排（先綁定）：抽離鎖定格不排科任課，保留該班導師課（優先國語/數學），學生抽離時班上為導師課；全校仍排滿420節
 resourceLocks.forEach(l=>{
   let existing=grid[key(l.cls,l.day,l.period)];
   if(existing){if(existing.teacher===HR[l.cls])existing.resourceLock=true;return;}
   let pref=["國語","數學","生活","社會","綜合","神機妙算","飛閱時空","Yu眾不同"];
   let i=-1;
   for(let s of pref){i=tasks.findIndex(t=>t.cls===l.cls&&t.teacher===HR[l.cls]&&t.subj===s&&t.len===1&&!t.opt.foreign);if(i>=0)break;}
   if(i<0)i=tasks.findIndex(t=>t.cls===l.cls&&t.teacher===HR[l.cls]&&t.len===1&&!t.opt.foreign);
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
     if(t.subj==="本土語"&&GRADE[t.cls[0]]===1&&d===BINDINGS.native.day)return false;
     // 音樂課固定星期三、四、五上午（第1-4節）
     if(t.subj==="音樂"&&(![2,3,4].includes(d)||pp>4))return false;
     // 資源班抽離鎖定格：只允許導師課，科任課避開
     if(lockSet.has(t.cls+"|"+d+"|"+pp)&&t.teacher!==HR[t.cls])return false;
     // 四年級週四游泳：第3、4節只排導師課
     if(GRADE[t.cls[0]]===4&&d===3&&(pp===3||pp===4)&&t.teacher!==HR[t.cls])return false;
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
   const score=t=>(GRADE[t.cls[0]]<=2&&t.teacher!==HR[t.cls]?-10:0)+(t.subj==="音樂"?-8:0)+(t.len===2?0:2)+(t.teacher!==HR[t.cls]?0:4)+(t.opt.foreign?-1:0)+(t.opt.room?-1:0);
   return score(a)-score(b)||rnd()-.5;
 });
 // 每日節數計數（均衡）
 let dayCount={},classDaySubj={},classDaySpec={};
 placed.forEach(c=>{dayCount[c.teacher+"|"+c.day]=(dayCount[c.teacher+"|"+c.day]||0)+1;
   classDaySubj[c.cls+"|"+c.day+"|"+c.subj]=1;
   if(c.teacher!==HR[c.cls])classDaySpec[c.cls+"|"+c.day]=1;});
 tasks.forEach(t=>{
   let cands=[];
   for(let d=0;d<5;d++){
     let busy=lowHomerooms().has(t.teacher)?null:[1,2,3,4,5,6,7].filter(pp=>teacherBusy[t.teacher+"|"+d+"|"+pp]);
     let hardTeacher=midHighHomerooms().has(t.teacher);
     for(let p=1;p<=7;p++)if(can(t,d,p)){
     let s=rnd()*2+(dayCount[t.teacher+"|"+d]||0)*3;
     // 連續三節：中高年級導師重罰（硬性）、科任老師輕罰（軟性盡量避開）、低年級導師不罰
     // （罰分而非硬擋，避免貪婪排課卡死未排入；排滿後再由 improveConsecutive 交換修復）
     if(busy){
       let run=maxRunWith(busy,t.len===2?[p,p+1]:[p]);
       if(hardTeacher){if(run>=3)s+=200*(run-2);else if(run===2)s+=6;}
       else{if(run>=3)s+=90*(run-2);else if(run===2)s+=2;}
     }
     // 同科目同日避免重複（連堂除外）
     if(classDaySubj[t.cls+"|"+d+"|"+t.subj])s+=4;
     // 中高年級導師不連續三節（硬性）：導師課最後補滿空堂，連續與否由科任課留下的空堂形狀決定。
     // 上午第1-4節必須有科任/固定課落在第2或第3節打斷（只落第1或第4節仍會剩三節連續空堂給導師），
     // 下午第5-7節必須至少一節科任/固定課打斷。科任排課時重獎「打斷」位置，導師課本身罰分無法改變空堂形狀。
     if(GRADE[t.cls[0]]>=3&&t.teacher!==HR[t.cls]){
       const nonHR=pp=>{let c=grid[key(t.cls,d,pp)];return c&&c.teacher!==HR[t.cls];};
       if(p<=4){
         if((p===2||p===3||(t.len===2&&p+1===3))&&!nonHR(2)&&!nonHR(3))s-=80;
         else if(p===1||p===4)s+=15;
       }else if(!nonHR(5)&&!nonHR(6)&&!nonHR(7))s-=80;
     }
     // 低年級導師每天至少一堂科任：科任課優先補沒有科任的日子
     if(GRADE[t.cls[0]]<=2&&t.teacher!==HR[t.cls]){
       s+=classDaySpec[t.cls+"|"+d]?40:-20;
     }
     cands.push([s,d,p]);
   }}
   if(!cands.length){unplaced.push(t);return}
   cands.sort((a,b)=>a[0]-b[0]);
   let[,d,p]=cands[0];place(t,d,p,false);
   dayCount[t.teacher+"|"+d]=(dayCount[t.teacher+"|"+d]||0)+t.len;
   classDaySubj[t.cls+"|"+d+"|"+t.subj]=1;
   if(t.teacher!==HR[t.cls])classDaySpec[t.cls+"|"+d]=1;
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
    if(dayCells.some(c=>c.teacher!==HR[cls]))continue;
    // 找其他天可移入的科任課（該天至少2節科任或固定音樂特色課那天）
    outer:
    for(let c of placed.filter(x=>x.cls===cls&&x.teacher!==HR[cls]&&!x.fixed)){
      let srcDay=placed.filter(x=>x.cls===cls&&x.day===c.day&&x.teacher!==HR[cls]);
      if(srcDay.length<2)continue;
      for(let h of dayCells.filter(x=>x.teacher===HR[cls]&&!x.fixed)){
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
function checkAll(result,assignments,resourceLocks,bindings){
 if(assignments)setHomeroom(assignments);if(bindings)setBindings(bindings);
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
  if(!c)add(`🔒 資源班鎖定衝突：${l.cls} 週${D[l.day]}第${l.period}節是資源班抽離鎖定格，目前是空堂，應保留導師（${HR[l.cls]}）的課`,l.cls,l.day,l.period);
  else if(c.teacher!==HR[l.cls])
   add(`🔒 資源班鎖定衝突：${l.cls} 週${D[l.day]}第${l.period}節是資源班抽離鎖定格，目前排「${c.subj}（${c.teacher}）」，應保留導師（${HR[l.cls]}）的課、科任課避開`,l.cls,l.day,l.period);});
 // 音樂特色課多班同節：只有綁定的合班組合可以同節，其餘同節＝老師/場地衝堂
 let drum={};
 placed.filter(c=>normSubj(c.subj)===FEATURE).forEach(c=>{let k=c.day+"|"+c.period;(drum[k]=drum[k]||[]).push(c)});
 Object.entries(drum).forEach(([k,list])=>{
  let allowed=(FEATURE_GROUPS[k]||[]).slice().sort().join(",");
  let actual=list.map(c=>c.cls).sort().join(",");
  if(list.length>1&&actual!==allowed)
   add(`🎵 音樂特色課衝堂：週${D[list[0].day]}第${list[0].period}節 ${list.map(c=>c.cls).join("、")} 同時上音樂特色課（只有綁定合班可以同節）`,list[list.length-1].cls,list[0].day,list[0].period);});
 // 固定課程時段（先綁定）：音樂特色課、創客/創課（五六年級科創學堂）、本土語（二年級以上）、週二第5節；資源班鎖定另查
 FIXED.forEach(([cls,d,p,subj])=>{
  if(GRADE[cls[0]]===4&&d===3&&p===2&&subj==="體育")return; // 游泳規則下方專門判定，避免重複訊息
  let c=grid[cls+"|"+d+"|"+p];
  if(!c||normSubj(c.subj)!==subj)
   add(`📌 固定課程被移動：${cls} 週${D[d]}第${p}節應為「${subj}」，目前是「${c?c.subj:"空堂"}」`,cls,d,p);
 });
 placed.forEach(c=>{
  let g=GRADE[c.cls[0]];
  let isFixedCourse=normSubj(c.subj)===FEATURE||(c.subj==="科創學堂"&&BINDINGS.maker.classes.includes(c.cls))||(c.subj==="本土語"&&BINDINGS.native.gradePeriod[g]>0);
  if(isFixedCourse&&!FIXED_SET.has(c.cls+"|"+c.day+"|"+c.period+"|"+normSubj(c.subj))){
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
   if(!c||c.teacher!==HR[cls])
    add(`🏊 游泳課規則：${cls} 週四第${p}節必須是導師（${HR[cls]}）的課，目前是「${c?c.subj+"（"+c.teacher+"）":"空堂"}」`,cls,3,p);
  });
 });
 if(assignments){
  // 自然/美勞連堂被拆
  let cellMap={};placed.forEach(c=>{let k=c.cls+"|"+c.subj+"|"+c.teacher;(cellMap[k]=cellMap[k]||[]).push(c)});
  assignments.forEach(a=>{let[teacher,cls,subj,n,opt={}]=a;
   if(!opt.double)return;
   let cells=cellMap[cls+"|"+subj+"|"+teacher]||[];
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
   let has=placed.some(c=>c.cls===cls&&c.day===d&&c.teacher!==HR[cls]);
   if(!has)add(`🧑‍🏫 ${cls} 週${D[d]}導師整天無科任課（低年級導師每天至少一堂）`,cls,d,1);}});
 // 導師連續三節（硬性）：中高年級導師不要連續三節，低年級導師除外；科任連續三節見 checkWarnings 軟提醒
 consecutiveRuns(placed,assignments).filter(r=>r.level==="hard").forEach(r=>{
   let desc=r.cells.map(c=>`第${c.period}節${c.cls}${normSubj(c.subj)}`).join("、");
   add(`⏰ 導師連續${r.periods.length}節課：${r.teacher} 週${D[r.day]}${desc}（中高年級導師不要連續三節，低年級導師除外）`,
     r.cells[0].cls,r.day,r.periods[0]);});
 return issues;
}
// 軟性提醒（不算衝突）：科任／行政兼課老師連續三節、四年級週四游泳固定安排的導師連續三節
function checkWarnings(result,assignments){
 const D="一二三四五";
 return consecutiveRuns(result.placed,assignments).filter(r=>r.level==="soft").map(r=>{
  let desc=r.cells.map(c=>`第${c.period}節${c.cls}${normSubj(c.subj)}`).join("、");
  let msg=r.swim
   ?`💡 提醒（不算衝突）：${r.teacher} 週四${desc}，是四年級游泳固定安排（第2節體育＋第3、4節導師課）`
   :`💡 提醒（不算衝突）：科任老師 ${r.teacher} 週${D[r.day]}連續${r.periods.length}節課（${desc}）`;
  return{msg,cls:r.cells[0].cls,day:r.day,period:r.periods[0]};
 });
}
function validate(result,assignments,resourceLocks,bindings){
 return checkAll(result,assignments,resourceLocks,bindings).map(i=>i.msg);
}
function validateWarnings(result,assignments){
 return checkWarnings(result,assignments).map(i=>i.msg);
}
// 連續三節修復：同班內交換兩格時段（不動固定課/資源班鎖定/游泳時段），只接受能減少總問題數的交換
function improveConsecutive(result,assignments,resourceLocks,bindings){if(bindings)setBindings(bindings);
 const lockSet=new Set(normLocks(resourceLocks).map(l=>l.cls+"|"+l.day+"|"+l.period));
 const movable=c=>!c.fixed&&!c.resourceLock&&!lockSet.has(c.cls+"|"+c.day+"|"+c.period)
   &&!(GRADE[c.cls[0]]===4&&c.day===3&&c.period>=2&&c.period<=4);
 // 權重：其他衝突 ＞ 導師連續三節（硬）＞ 科任連續三節（軟提醒），避免用衝堂換取消連續
 const objective=r=>{let iss=checkAll(r,assignments,resourceLocks,bindings);
   let consec=iss.filter(i=>i.msg.startsWith("⏰")).length;
   let runs=consecutiveRuns(r.placed);
   return (iss.length-consec)*100
     +runs.filter(x=>x.level==="hard").reduce((s,run)=>s+(run.periods.length-2)*10,0)
     +runs.filter(x=>x.level==="soft").reduce((s,run)=>s+(run.periods.length-2),0);};
 const rebuild=()=>{result.grid={};result.placed.forEach(c=>result.grid[c.cls+"|"+c.day+"|"+c.period]=c);};
 let cur=objective(result),evals=0;
 for(let iter=0;iter<80&&cur>0&&evals<4000;iter++){
  let allRuns=consecutiveRuns(result.placed,assignments);
  let focusRuns=allRuns.some(r=>r.level==="hard")?allRuns.filter(r=>r.level==="hard"):allRuns;
  let runCells=[...new Set(focusRuns.flatMap(r=>r.cells))].filter(movable);
  if(!runCells.length)break;
  let improved=false;
  outer:
  for(let a of runCells){
   // 交換對象：同班、不同老師的其他格（交換後各班科目節數不變）；優先不同天、導師/科任互換
   let partners=result.placed.filter(c=>c!==a&&movable(c)&&c.cls===a.cls&&c.teacher!==a.teacher)
     .sort((x,y)=>((x.day===a.day)-(y.day===a.day))
       ||(((x.teacher===HR[a.cls])===(a.teacher===HR[a.cls]))
          -((y.teacher===HR[a.cls])===(a.teacher===HR[a.cls]))));
   for(let b of partners){
    if(++evals>4000)break outer;
    let ad=a.day,ap=a.period;a.day=b.day;a.period=b.period;b.day=ad;b.period=ap;rebuild();
    let obj=objective(result);
    if(obj<cur){cur=obj;improved=true;break outer;}
    let bd=a.day,bp=a.period;a.day=b.day;a.period=b.period;b.day=bd;b.period=bp;rebuild();
   }
  }
  if(!improved)break;
 }
 // 貪婪交換卡在局部最佳且仍有導師連續三節（硬性）時：退火式隨機同班交換跳出，
 // 允許暫時變差（但不接受新增其他衝堂，objective 每100分＝一個其他衝突），保留全程最佳解還原。
 if(consecutiveRuns(result.placed,assignments).some(r=>r.level==="hard")){
  const snapshot=()=>result.placed.map(c=>[c.day,c.period]);
  const restore=snap=>{result.placed.forEach((c,i)=>{c.day=snap[i][0];c.period=snap[i][1];});rebuild();};
  let bestSnap=snapshot(),bestObj=cur;
  let rnd=mulberry(20261216);
  const movableCells=()=>result.placed.filter(movable);
  for(let step=0;step<3000;step++){
   let hardRuns=consecutiveRuns(result.placed,assignments).filter(r=>r.level==="hard");
   if(!hardRuns.length&&cur<100)break;
   let pool=movableCells();
   // 多半從連續三節的班級挑格交換，偶爾全域隨機
   let focusCls=hardRuns.length?hardRuns[Math.floor(rnd()*hardRuns.length)].cells[0].cls:null;
   let inCls=focusCls?pool.filter(c=>c.cls===focusCls):pool;
   if(inCls.length<2)break;
   let a=inCls[Math.floor(rnd()*inCls.length)];
   let partners=inCls.filter(c=>c!==a&&c.teacher!==a.teacher);
   if(!partners.length)continue;
   let b=partners[Math.floor(rnd()*partners.length)];
   let ad=a.day,ap=a.period;a.day=b.day;a.period=b.period;b.day=ad;b.period=ap;rebuild();
   let obj=objective(result);
   let temp=12*(1-step/3000)+0.5; // 退火溫度（objective單位：硬連續一處=10）
   if(obj<cur||(obj-cur<100&&rnd()<Math.exp(-(obj-cur)/temp))){
     cur=obj;
     if(obj<bestObj){bestObj=obj;bestSnap=snapshot();}
   }else{
     let bd=a.day,bp=a.period;a.day=b.day;a.period=b.period;b.day=bd;b.period=bp;rebuild();
   }
  }
  restore(bestSnap);cur=bestObj;
 }
 return result;
}
function autoSchedule(assignments,tries=300,resourceLocks,bindings){if(bindings)setBindings(bindings);
 let best=null;
 for(let i=0;i<tries;i++){let r=repair(solve(assignments,1000+i*77,resourceLocks,bindings),resourceLocks);
   let iss=validate(r,assignments,resourceLocks,bindings);
   let warns=validateWarnings(r,assignments);
   // 硬性問題優先，軟提醒只作同分時的次要比較（不算衝突）
   let score=r.unplaced.length*10000+iss.length*100+warns.length;
   if(!best||score<best.score)best={result:r,issues:iss,warnings:warns,score};
   if(r.unplaced.length===0&&iss.length===0&&warns.length===0)break;}
 if(best&&(best.result.unplaced.length>0||best.issues.length>0)){
   improveConsecutive(best.result,assignments,resourceLocks,bindings);
   best.issues=validate(best.result,assignments,resourceLocks,bindings);
   best.warnings=validateWarnings(best.result,assignments);
   best.score=best.result.unplaced.length*10000+best.issues.length*100+best.warnings.length;
 }
 // 修復後仍有硬性問題（含導師連續三節）：換種子再排並修復，直到硬性歸零或達上限，避免單一局部最佳卡死
 for(let round=0;best&&best.issues.length>0&&round<8;round++){
   let r=repair(solve(assignments,900001+round*104729,resourceLocks,bindings),resourceLocks);
   improveConsecutive(r,assignments,resourceLocks,bindings);
   let iss=validate(r,assignments,resourceLocks,bindings),warns=validateWarnings(r,assignments);
   let score=r.unplaced.length*10000+iss.length*100+warns.length;
   if(score<best.score)best={result:r,issues:iss,warnings:warns,score};
 }
 return best;
}
if(typeof module!=="undefined"){const d=require("./data.js");
 module.exports={solve,validate,validateWarnings,checkAll,checkWarnings,autoSchedule,get FIXED(){return FIXED},DEFAULT_BINDINGS,normBindings,setBindings,currentBindings,buildFixed,slotsFor,isSlot,AFTERNOON_DAYS,FEATURE,normSubj,normLocks,consecutiveRuns,CONSEC_BLOCKS,deriveHomeroom,setHomeroom,currentHomeroom:()=>HR};
 if(require.main===module){let b=autoSchedule(d.ASSIGNMENTS,60);
   let total=d.ASSIGNMENTS.reduce((s,a)=>s+a[3],0);
   console.log("總節數",total,"已排",b.result.placed.length,"未排",b.result.unplaced.length);
   console.log("硬性問題",b.issues.length);b.issues.slice(0,30).forEach(x=>console.log(x));
   console.log("軟提醒（不算衝突）",b.warnings.length);b.warnings.forEach(x=>console.log(x));}}
