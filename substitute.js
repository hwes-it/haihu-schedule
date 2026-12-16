// 海湖排課系統「調代課」功能
// 流程概念參考：begin0808/Course_Scheduling_System（台灣中小學排課與調代課系統，AGPL-3.0）
// https://github.com/begin0808/Course_Scheduling_System
// 僅學習其工作流程概念（請假展開受影響節次、代課推薦、調課對調、通知確認、
// 今日看板、代課鐘點月結），本檔案為海湖自行實作，未使用該專案程式碼。
'use strict';
/* ---------- 純邏輯（可於 Node 測試） ---------- */
const SubCore=(()=>{
 const pad=n=>String(n).padStart(2,'0');
 function fmtDate(d){return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())}
 function parseDate(s){const[a,b,c]=s.split('-').map(Number);return new Date(a,b-1,c)}
 function addDays(s,n){const d=parseDate(s);d.setDate(d.getDate()+n);return fmtDate(d)}
 function weekdayOf(s){const w=parseDate(s).getDay();return w===0?6:w-1} // 週一=0 … 週日=6
 function defaultBilling(type){return (type==='事假'||type==='家庭照顧假')?'自費代課':'公費代課'}
 function leaveCoversPeriod(leave,date,period){
  if(!leave||date<leave.date||date>(leave.endDate||leave.date))return false;
  return leave.scope==='all'||(leave.periods||[]).includes(period);
 }
 function expandLessons(placed,teacher,date,endDate,scope,periods){
  const out=[];
  for(let d=date;d<=(endDate||date);d=addDays(d,1)){
   const wd=weekdayOf(d);if(wd>4)continue;
   placed.filter(c=>c.teacher===teacher&&c.day===wd&&(scope==='all'||periods.includes(c.period)))
    .sort((a,b)=>a.period-b.period)
    .forEach(c=>out.push({date:d,cls:c.cls,subj:c.subj,period:c.period,origTeacher:teacher}));
  }
  return out;
 }
 function busyAt(placed,teacher,wd,period){return placed.some(c=>c.teacher===teacher&&c.day===wd&&c.period===period)}
 function assignedAt(handlings,teacher,date,period,exceptId){
  return handlings.some(h=>h.id!==exceptId&&h.date===date&&h.period===period&&
   ((h.mode==='sub'&&h.subTeacher===teacher)||(h.mode==='merge'&&h.subTeacher===teacher)))||
   handlings.some(h=>h.id!==exceptId&&h.mode==='swap'&&h.swap&&h.swap.date===date&&h.swap.period===period&&h.origTeacher===teacher)||
   handlings.some(h=>h.id!==exceptId&&h.mode==='swap'&&h.date===date&&h.period===period&&h.swap&&h.swap.teacher===teacher);
 }
 function onLeave(leaves,teacher,date,period){return leaves.some(l=>l.teacher===teacher&&leaveCoversPeriod(l,date,period))}
 function createsConsecutive3(placed,handlings,teacher,date,period){
  const wd=weekdayOf(date);const ps=new Set(placed.filter(c=>c.teacher===teacher&&c.day===wd).map(c=>c.period));
  handlings.filter(h=>h.date===date&&((h.mode==='sub'&&h.subTeacher===teacher))).forEach(h=>ps.add(h.period));
  ps.add(period);
  return [[1,2,3,4],[5,6,7]].some(block=>{
   let run=0;for(const p of block){run=ps.has(p)?run+1:0;if(run>=3)return true}return false});
 }
 // 代課推薦：同節空堂為前提，同科目/也教這班/當天已在校加分，
 // 本月已代節數多、每週節數多、會連續三節扣分（節數均衡）；不能代者列原因。
 function recommendSubs(o){
  const {placed,assignments,leaves,handlings,date,period,cls,subj,origTeacher,exceptId}=o;
  const wd=weekdayOf(date),month=date.slice(0,7);
  const teachers=[...new Set(assignments.map(a=>a[0]))].filter(t=>t!==origTeacher&&t!=='（固定活動）');
  const weekly={},subjects={},classesOf={};
  assignments.forEach(a=>{weekly[a[0]]=(weekly[a[0]]||0)+a[3];
   (subjects[a[0]]=subjects[a[0]]||new Set()).add(a[2]);
   (classesOf[a[0]]=classesOf[a[0]]||new Set()).add(a[1]);});
  const monthSubs={};
  handlings.filter(h=>h.mode==='sub'&&h.date.startsWith(month)).forEach(h=>monthSubs[h.subTeacher]=(monthSubs[h.subTeacher]||0)+1);
  return teachers.map(t=>{
   let whyNot='';
   if(busyAt(placed,t,wd,period))whyNot='該時段有自己的課';
   else if(onLeave(leaves,t,date,period))whyNot='當天也請假';
   else if(assignedAt(handlings,t,date,period,exceptId))whyNot='已被安排代課/調課';
   if(whyNot)return{teacher:t,can:false,whyNot,score:-999,reasons:[]};
   let score=0;const reasons=['當節空堂'];
   if(subjects[t]&&subjects[t].has(subj)){score+=40;reasons.push('同科目教師')}
   if(classesOf[t]&&classesOf[t].has(cls)){score+=25;reasons.push('也教這班')}
   if(placed.some(c=>c.teacher===t&&c.day===wd)){score+=15;reasons.push('當天已在校')}
   const ms=monthSubs[t]||0;score-=ms*5;reasons.push('本月已代 '+ms+' 節');
   score-=Math.round((weekly[t]||0)/2);reasons.push('每週 '+(weekly[t]||0)+' 節');
   if(createsConsecutive3(placed,handlings,t,date,period)){score-=20;reasons.push('⚠ 代了會連續三節')}
   return{teacher:t,can:true,score,reasons};
  }).sort((a,b)=>b.score-a.score);
 }
 // 調課對調候選：對方在請假節有空、請假老師在對方節有空、兩邊該日未請假、未被安排；
 // 同班優先（學生只是兩科前後對換），日期越近越前。範圍預設請假日前7天至後14天。
 function swapCandidates(o){
  const {placed,leaves,handlings,lesson,exceptId,excludeSubjects}=o;
  const orig=lesson.origTeacher,out=[];
  const handledKey=new Set(handlings.filter(h=>h.id!==exceptId&&h.mode!=='pending')
   .map(h=>h.date+'|'+h.cls+'|'+h.period));
  for(let off=-7;off<=14;off++){
   const date=addDays(lesson.date,off),wd=weekdayOf(date);if(wd>4)continue;
   if(onLeave(leaves,orig,date,lesson.period)&&date!==lesson.date)continue;
   placed.filter(c=>c.day===wd&&c.teacher!==orig&&c.teacher!=='（固定活動）'&&!c.foreign
     &&!(excludeSubjects||[]).includes(c.subj)).forEach(c=>{
    if(date===lesson.date&&c.period===lesson.period)return;
    const other=c.teacher;
    if(busyAt(placed,other,weekdayOf(lesson.date),lesson.period))return; // 對方請假節要有空
    if(busyAt(placed,orig,wd,c.period))return; // 請假老師補課節要有空
    if(onLeave(leaves,other,lesson.date,lesson.period))return;
    if(onLeave(leaves,other,date,c.period))return;
    if(onLeave(leaves,orig,date,c.period))return;
    if(assignedAt(handlings,other,lesson.date,lesson.period,exceptId))return;
    if(assignedAt(handlings,orig,date,c.period,exceptId))return;
    if(handledKey.has(date+'|'+c.cls+'|'+c.period))return;
    out.push({date,cls:c.cls,subj:c.subj,period:c.period,teacher:other,
     sameClass:c.cls===lesson.cls,off});
   });
  }
  return out.sort((a,b)=>(b.sameClass-a.sameClass)||Math.abs(a.off)-Math.abs(b.off)||a.period-b.period).slice(0,40);
 }
 // 鐘點統計：代課節數/計費節數（公費+自費）/日薪天數（同人同日算1天）/代導天數
 function stats(handlings,covers,start,end){
  const by={};
  const row=t=>by[t]=by[t]||{teacher:t,subCount:0,billable:0,dailyDates:new Set(),dailyCount:0,coverDays:0};
  handlings.filter(h=>h.mode==='sub'&&h.date>=start&&h.date<=end).forEach(h=>{
   const r=row(h.subTeacher);r.subCount++;
   if(h.billing==='日薪代課'){r.dailyDates.add(h.date);r.dailyCount++}
   else if(h.billing!=='不支鐘點')r.billable++;
  });
  (covers||[]).filter(c=>c.coverTeacher&&!c.none&&c.date>=start&&c.date<=end)
   .forEach(c=>row(c.coverTeacher).coverDays++);
  return Object.values(by).map(r=>({...r,dailyDays:r.dailyDates.size,dailyDates:undefined}))
   .sort((a,b)=>b.subCount-a.subCount||a.teacher.localeCompare(b.teacher,'zh-Hant'));
 }
 return{fmtDate,parseDate,addDays,weekdayOf,defaultBilling,leaveCoversPeriod,expandLessons,
  recommendSubs,swapCandidates,stats,busyAt,onLeave,assignedAt};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=SubCore;

/* ---------- 海湖版畫面與操作（資料存 localStorage，匯出備份一併包含） ---------- */
let subState={leaves:[],handlings:[],covers:[]};
try{const s=JSON.parse(localStorage.getItem('haihu-schedule-substitute')||'null');
if(s&&Array.isArray(s.leaves))subState={leaves:s.leaves,handlings:s.handlings||[],covers:s.covers||[]};}catch(e){}
function subSave(){localStorage.setItem('haihu-schedule-substitute',JSON.stringify(subState))}
function subId(){return Date.now().toString(36)+Math.random().toString(36).slice(2,7)}
function esc(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')}
let subPanel=null; // {hid, mode:'sub'|'swap'|'merge'}
let subBoardDate=SubCore.fmtDate(new Date());
let subFilterTeacher='';
const LEAVE_TYPES=['公假','事假','病假','研習/進修','家庭照顧假','身心調適假','生理假','休假','補休','產前假','陪產檢及陪產假','公傷假','其他'];
const BILLINGS=['公費代課','自費代課','日薪代課','不支鐘點'];
const WD='一二三四五六日';
function subPlaced(){return result?result.placed:[]}
function subDateLabel(d){return d+'（星期'+WD[SubCore.weekdayOf(d)]+'）'}
function subModeLabel(h){
if(h.mode==='sub')return '代課 → '+h.subTeacher+'（'+h.billing+'）';
if(h.mode==='swap'&&h.swap)return '調課 → '+h.swap.teacher+' 來上；'+h.origTeacher+' 於 '+h.swap.date+' 第'+h.swap.period+'節補 '+h.swap.cls+h.swap.subj;
if(h.mode==='merge')return '併班 → 併入 '+h.subTeacher+' 的班';
if(h.mode==='self')return '自習';
if(h.mode==='none')return '不處理（停課/彈性運用）';
return '⏳ 待處理';
}
function subNoticeText(h){
const leave=subState.leaves.find(l=>l.id===h.leaveId);
const type=leave?leave.type:'';
if(h.mode==='sub')return '老師好，'+subDateLabel(h.date)+'第'+h.period+'節 '+h.cls+h.subj+'，原'+h.origTeacher+'老師請'+type+'，麻煩您代課（'+h.billing+'），謝謝老師。';
if(h.mode==='swap'&&h.swap)return '老師好，調課通知：'+subDateLabel(h.date)+'第'+h.period+'節 '+h.cls+h.subj+' 由'+h.swap.teacher+'老師來上；'+h.origTeacher+'老師請於 '+subDateLabel(h.swap.date)+'第'+h.swap.period+'節補上 '+h.swap.cls+h.swap.subj+'，謝謝兩位老師。';
if(h.mode==='merge')return '老師好，'+subDateLabel(h.date)+'第'+h.period+'節 '+h.cls+h.subj+'，原'+h.origTeacher+'老師請'+type+'，該班併入您的班級一起上課，謝謝老師。';
return subDateLabel(h.date)+'第'+h.period+'節 '+h.cls+h.subj+'：'+subModeLabel(h);
}
function subCopy(text){
const done=()=>{$('status').textContent='✅ 通知文字已複製，可貼到 LINE'};
if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(text).then(done).catch(()=>subCopyFallback(text,done));
else subCopyFallback(text,done);
}
function subCopyFallback(text,done){const ta=document.createElement('textarea');ta.value=text;document.body.appendChild(ta);
ta.select();try{document.execCommand('copy');done()}catch(e){prompt('請複製通知文字：',text)}ta.remove()}

function renderSub(){
const today=SubCore.fmtDate(new Date());
const teacherOpts=teachers().map(t=>`<option>${esc(t)}</option>`).join('');
const typeOpts=LEAVE_TYPES.map(t=>`<option>${t}</option>`).join('');
let h='<h2>🔁 調代課</h2><p>流程：<b>請假登記 → 系統展開受影響節次 → 逐節選代課／調課／併班／自習 → 複製通知（LINE）並勾確認收到 → 今日看板列印公告 → 鐘點統計匯出 Excel</b>。指派即生效，撤回可退回待處理。資料存這台瀏覽器，匯出備份會一併包含。</p>';
if(!result)h+='<p style="color:#b91c1c"><b>尚未排課：請先按「自動排課」，調代課才有課表可展開。</b></p>';
// 請假登記
h+='<div class="card" style="background:#f0f9ff"><h3>① 請假登記</h3>'
+`老師 <select id="subTeacher">${teacherOpts}</select> 假別 <select id="subType">${typeOpts}</select> `
+`起 <input type="date" id="subDate" value="${today}"> 訖 <input type="date" id="subEndDate" value="${today}"> `
+'<label><input type="radio" name="subScope" value="all" checked onchange="document.getElementById(\'subPeriods\').style.display=\'none\'"> 整天</label> '
+'<label><input type="radio" name="subScope" value="periods" onchange="document.getElementById(\'subPeriods\').style.display=\'\'"> 指定節次</label> '
+'<span id="subPeriods" style="display:none">'+[1,2,3,4,5,6,7].map(p=>`<label><input type="checkbox" class="subPeriod" value="${p}">第${p}節</label>`).join(' ')+'</span> '
+'事由 <input id="subReason" placeholder="可不填（假別選其他必填）"> '
+'<button onclick="subAddLeave()">登記請假並展開節次</button></div>';
// 今日看板
h+='<div class="card" style="background:#fefce8"><h3>② 調代課看板（公告／通知）</h3>'
+`日期 <input type="date" id="subBoard" value="${subBoardDate}" onchange="subBoardDate=this.value;render()"> `
+'<button onclick="subBoardDate=\''+today+'\';render()">今天</button> '
+'<button class="alt" onclick="subPrintBoard()">🖨 列印 A4 公告單</button> '
+'<button class="alt" onclick="subCopyBoard()">📋 複製 LINE 公告</button>'
+subBoardHtml(subBoardDate)+'</div>';
// 假單與處理
h+='<h3>③ 假單與處理</h3>'
+`篩選老師 <select onchange="subFilterTeacher=this.value;render()"><option value="">全部</option>`
+teachers().map(t=>`<option ${t===subFilterTeacher?'selected':''}>${esc(t)}</option>`).join('')+'</select>';
const leaves=subState.leaves.slice().sort((a,b)=>b.date.localeCompare(a.date))
.filter(l=>!subFilterTeacher||l.teacher===subFilterTeacher);
if(!leaves.length)h+='<p>目前沒有假單。老師請假時在上方登記，系統會列出受影響的每一節。</p>';
leaves.forEach(l=>{h+=subLeaveHtml(l)});
// 鐘點統計
const mStart=today.slice(0,8)+'01';
h+='<div class="card" style="background:#f0fdf4"><h3>④ 代課鐘點統計（月結）</h3>'
+`區間 <input type="date" id="subStatStart" value="${mStart}"> ～ <input type="date" id="subStatEnd" value="${today}"> `
+'<button onclick="render()">重新統計</button> '
+'<button class="alt" onclick="subExportStats()">📥 產出鐘點統計 Excel</button>'
+'<div id="subStats">'+subStatsHtml(mStart,today)+'</div></div>';
h+='<p><small>流程概念參考 <a href="https://github.com/begin0808/Course_Scheduling_System" target="_blank" rel="noopener">begin0808/Course_Scheduling_System</a>（台灣中小學排課與調代課系統，AGPL-3.0，國立南大附中李佳恩老師）；海湖版為自行實作，未使用其程式碼。通知以複製 LINE 文字＋確認勾選代替站內/Email 通知。</small></p>';
$('view').innerHTML=h;
const st=$('subStatStart'),en=$('subStatEnd');
if(st&&en){const upd=()=>{$('subStats').innerHTML=subStatsHtml(st.value,en.value)};
st.onchange=upd;en.onchange=upd;}
}
function subBoardRows(date){
const rows=[];
subState.handlings.filter(x=>x.date===date).forEach(x=>rows.push({period:x.period,
text:x.cls+' '+x.subj+'（原 '+x.origTeacher+'）→ '+subModeLabel(x)+(x.confirmed?' ✓已確認':'')}));
subState.handlings.filter(x=>x.mode==='swap'&&x.swap&&x.swap.date===date).forEach(x=>rows.push({period:x.swap.period,
text:x.swap.cls+' '+x.swap.subj+'（原 '+x.swap.teacher+'）→ 調課補課 '+x.origTeacher+' 來上（與 '+x.date+' 第'+x.period+'節對調）'}));
subState.covers.filter(c=>c.date===date&&c.coverTeacher&&!c.none).forEach(c=>rows.push({period:0,
text:c.cls+' 代導 → '+c.coverTeacher+'（原導師 '+c.origTeacher+'）'+(c.confirmed?' ✓已確認':'')}));
return rows.sort((a,b)=>a.period-b.period);
}
function subBoardHtml(date){
const rows=subBoardRows(date);
if(!rows.length)return '<p>'+subDateLabel(date)+' 沒有調代課異動。</p>';
return '<table style="margin-top:8px"><tr><th>節次</th><th>異動</th></tr>'
+rows.map(r=>`<tr><td>${r.period?'第'+r.period+'節':'代導'}</td><td style="text-align:left">${esc(r.text)}</td></tr>`).join('')+'</table>';
}
function subCopyBoard(){
const rows=subBoardRows(subBoardDate);
subCopy(''+subDateLabel(subBoardDate)+'\n'
+(rows.length?rows.map(r=>(r.period?'第'+r.period+'節 ':'')+r.text).join('\n'):'今日無調代課異動。'));
}
function subPrintBoard(){
const rows=subBoardRows(subBoardDate);
const w=window.open('','_blank');
if(!w){alert('瀏覽器擋了列印視窗，請允許彈出視窗');return}
w.document.write('<html><head><meta charset="utf-8"><title>調代課公告單</title>'
+'<style>body{font-family:"Microsoft JhengHei",sans-serif}table{border-collapse:collapse;width:100%}th,td{border:1px solid #333;padding:10px;font-size:18px}h1{text-align:center}</style></head><body>'
+'<h1>海湖國小調代課公告單</h1><p style="font-size:18px">'+subDateLabel(subBoardDate)+'</p>'
+'<table><tr><th>節次</th><th>異動</th><th>簽名</th></tr>'
+(rows.length?rows.map(r=>'<tr><td>'+(r.period?'第'+r.period+'節':'代導')+'</td><td>'+esc(r.text)+'</td><td></td></tr>').join('')
:'<tr><td colspan="3">今日無調代課異動</td></tr>')
+'</table></body></html>');
w.document.close();w.focus();w.print();
}
function subLeaveHtml(l){
const hs=subState.handlings.filter(x=>x.leaveId===l.id)
.sort((a,b)=>a.date.localeCompare(b.date)||a.period-b.period);
const pending=hs.filter(x=>x.mode==='pending').length;
let h='<div class="card"><b>'+esc(l.teacher)+'老師</b> '+esc(l.type)+' '
+subDateLabel(l.date)+(l.endDate&&l.endDate!==l.date?' ～ '+subDateLabel(l.endDate):'')
+(l.scope==='periods'?'（第'+(l.periods||[]).join('、')+'節）':'（整天）')
+(l.reason?' 事由：'+esc(l.reason):'')
+' <span style="color:'+(pending?'#b91c1c':'#166534')+'">'+(pending?'待處理 '+pending+' 節':'✅ 全部處理完')+'</span> '
+`<button class="warn" onclick="subCancelLeave('${l.id}')">銷假</button>`;
if(pending)h+=' <span>整批指派代課 <select id="batch-'+l.id+'">'
+teachers().filter(t=>t!==l.teacher).map(t=>`<option>${esc(t)}</option>`).join('')
+`</select> <button onclick="subBatchAssign('${l.id}')">一次派完（有課的節次跳過）</button></span>`;
if(!hs.length)h+='<p>這段期間沒有受影響的課程。</p>';
else{
h+='<table style="margin-top:8px"><tr><th>日期</th><th>節次</th><th>班級科目</th><th>處置</th><th>操作</th></tr>';
hs.forEach(x=>{h+=subHandlingRow(x,l)});
h+='</table>';
}
// 代導
const covers=subState.covers.filter(c=>c.leaveId===l.id);
covers.forEach(c=>{
h+='<p>🧑‍🏫 代導 '+subDateLabel(c.date)+' '+c.cls+'：'
+(c.none?'不需代導':c.coverTeacher?esc(c.coverTeacher)+(c.confirmed?' ✓已確認':''):'⏳ 待安排')
+' <select id="cover-'+c.id+'">'+subCoverOptions(c)+'</select>'
+` <button onclick="subAssignCover('${c.id}')">安排代導</button>`
+` <button onclick="subCoverNone('${c.id}')">不需代導</button>`
+(c.coverTeacher?` <label><input type="checkbox" ${c.confirmed?'checked':''} onchange="subToggleConfirm('cover','${c.id}',this.checked)">確認收到</label>`:'')
+'</p>';
});
return h+'</div>';
}
function subCoverOptions(c){
const hr=currentHomeroom();
const grade=c.cls[0];
const rank=t=>{
if(CLASSES.some(x=>x[0]===grade&&hr[x]===t))return 0;
if(assignments.some(a=>a[0]===t&&a[1]===c.cls))return 1;
return 2;};
return teachers().filter(t=>t!==c.origTeacher)
.sort((a,b)=>rank(a)-rank(b))
.map(t=>{const tag=rank(t)===0?'（同年級導師）':rank(t)===1?'（該班任課）':'';
return `<option value="${esc(t)}" ${t===c.coverTeacher?'selected':''}>${esc(t)}${tag}</option>`}).join('');
}
function subHandlingRow(x,l){
let h='<tr><td>'+x.date+'</td><td>第'+x.period+'節</td><td>'+x.cls+' '+esc(x.subj)+'</td>'
+'<td style="text-align:left">'+esc(subModeLabel(x))+'</td><td style="text-align:left">';
if(x.mode==='pending'){
h+=`<button onclick="subOpenPanel('${x.id}','sub')">代課</button>`
+`<button onclick="subOpenPanel('${x.id}','swap')">調課</button>`
+`<button onclick="subOpenPanel('${x.id}','merge')">併班</button>`
+`<button onclick="subSetMode('${x.id}','self')">自習</button>`
+`<button onclick="subSetMode('${x.id}','none')">不處理</button>`;
}else{
h+=`<button onclick="subWithdraw('${x.id}')">撤回</button>`
+`<button onclick="subCopy(subNoticeText(subState.handlings.find(y=>y.id==='${x.id}')))">📋 複製通知</button>`
+`<label><input type="checkbox" ${x.confirmed?'checked':''} onchange="subToggleConfirm('handling','${x.id}',this.checked)">確認收到</label>`;
}
h+='</td></tr>';
if(subPanel&&subPanel.hid===x.id&&x.mode==='pending')
h+='<tr><td colspan="5" style="text-align:left;background:#f8fafc">'+subPanelHtml(x,l)+'</td></tr>';
return h;
}
function subPanelHtml(x,l){
if(subPanel.mode==='sub'){
const recs=SubCore.recommendSubs({placed:subPlaced(),assignments,leaves:subState.leaves,
handlings:subState.handlings,date:x.date,period:x.period,cls:x.cls,subj:x.subj,
origTeacher:x.origTeacher,exceptId:x.id});
const can=recs.filter(r=>r.can),cannot=recs.filter(r=>!r.can);
let h='<b>代課推薦</b>（同節空堂優先，同科目／也教這班／當天已在校排前面，本月已代多者排後面） 計費方式 '
+'<select id="billing-'+x.id+'">'+BILLINGS.map(b=>`<option ${b===SubCore.defaultBilling(l.type)?'selected':''}>${b}</option>`).join('')+'</select><br>';
h+=can.length?can.slice(0,12).map(r=>`<button onclick="subAssignSub('${x.id}','${esc(r.teacher)}')">${esc(r.teacher)}</button> <small>${esc(r.reasons.join(' · '))}</small><br>`).join('')
:'這一節沒有空堂老師可代，請改用調課或併班。<br>';
if(cannot.length)h+='<small style="color:#94a3b8">不能代：'
+cannot.map(r=>esc(r.teacher)+'（'+esc(r.whyNot)+'）').join('、')+'</small>';
return h;
}
if(subPanel.mode==='swap'){
const cands=SubCore.swapCandidates({placed:subPlaced(),leaves:subState.leaves,
handlings:subState.handlings,lesson:x,exceptId:x.id,
excludeSubjects:[FEATURE,'科創學堂','本土語','音樂']});
let h='<b>調課對調</b>（雙方都有空才列出，同班優先；不計代課鐘點）<br>';
h+=cands.length?cands.slice(0,20).map((c,i)=>`<button onclick="subAssignSwap('${x.id}',${i})">${c.date} 第${c.period}節 ${c.cls}${esc(c.subj)}（${esc(c.teacher)}）${c.sameClass?' ★同班':''}</button><br>`).join('')
:'前後兩週找不到雙方都有空的對調節次，請改用代課。';
subPanel.cands=cands;
return h;
}
// merge 併班：列這一節正在上課的老師
const wd=SubCore.weekdayOf(x.date);
const teaching=subPlaced().filter(c=>c.day===wd&&c.period===x.period&&c.teacher!==x.origTeacher&&c.teacher!=='（固定活動）');
let h='<b>併班</b>（併到這一節正在上課的老師班上，同年級排前面；預設不計鐘點）<br>';
h+=teaching.length?teaching.sort((a,b)=>(b.cls[0]===x.cls[0])-(a.cls[0]===x.cls[0]))
.map(c=>`<button onclick="subAssignMerge('${x.id}','${esc(c.teacher)}')">${esc(c.teacher)}（${c.cls}${esc(c.subj)}）</button>`).join(' ')
:'這一節沒有其他老師在上課，無法併班。';
return h;
}
function subStatsHtml(start,end){
const rows=SubCore.stats(subState.handlings,subState.covers,start,end);
if(!rows.length)return '<p>此區間沒有代課紀錄。</p>';
return '<table style="margin-top:8px"><tr><th>老師</th><th>代課節數</th><th>計費節數</th><th>日薪天數</th><th>代導天數</th></tr>'
+rows.map(r=>`<tr><td>${esc(r.teacher)}</td><td>${r.subCount}</td><td>${r.billable}</td><td>${r.dailyDays}${r.dailyCount?'（共'+r.dailyCount+'節）':''}</td><td>${r.coverDays}</td></tr>`).join('')
+'</table><small>計費節數＝公費＋自費代課；日薪同人同日算 1 天；併班／自習／調課不計鐘點。金額依學校規定自行換算。</small>';
}
function subExportStats(){
const start=$('subStatStart').value,end=$('subStatEnd').value;
const wb=XLSX.utils.book_new();
const rows=[['老師','代課節數','計費節數','日薪天數','日薪節數','代導天數']];
SubCore.stats(subState.handlings,subState.covers,start,end)
.forEach(r=>rows.push([r.teacher,r.subCount,r.billable,r.dailyDays,r.dailyCount,r.coverDays]));
XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(rows),'鐘點彙總');
const detail=[['日期','星期','節次','班級','科目','請假老師','假別','處置','代課/調課老師','計費方式','確認收到']];
subState.handlings.filter(x=>x.date>=start&&x.date<=end&&x.mode!=='pending')
.sort((a,b)=>a.date.localeCompare(b.date)||a.period-b.period).forEach(x=>{
const l=subState.leaves.find(y=>y.id===x.leaveId);
detail.push([x.date,'星期'+WD[SubCore.weekdayOf(x.date)],x.period,x.cls,x.subj,x.origTeacher,
l?l.type:'',subModeLabel(x),x.mode==='swap'&&x.swap?x.swap.teacher:(x.subTeacher||''),
x.billing||'',x.confirmed?'✓':'']);});
XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(detail),'調代課明細');
const cov=[['日期','班級','原導師','代導老師','確認收到']];
subState.covers.filter(c=>c.date>=start&&c.date<=end&&c.coverTeacher&&!c.none)
.forEach(c=>cov.push([c.date,c.cls,c.origTeacher,c.coverTeacher,c.confirmed?'✓':'']));
XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(cov),'代導明細');
XLSX.writeFile(wb,'海湖代課鐘點統計-'+start+'_'+end+'.xlsx');
}
/* ---------- 操作 ---------- */
function subAddLeave(){
if(!result){alert('請先自動排課');return}
const teacher=$('subTeacher').value,type=$('subType').value;
const date=$('subDate').value,endDate=$('subEndDate').value||date;
const scope=document.querySelector('input[name=subScope]:checked').value;
const periods=[...document.querySelectorAll('.subPeriod:checked')].map(x=>+x.value);
const reason=$('subReason').value.trim();
if(!date||endDate<date){alert('請假日期不正確');return}
if(scope==='periods'&&!periods.length){alert('請勾選請假節次');return}
if(type==='其他'&&!reason){alert('假別選「其他」時事由必填');return}
const lessons=SubCore.expandLessons(subPlaced(),teacher,date,endDate,scope,periods);
const dup=new Set(subState.handlings.map(x=>x.date+'|'+x.cls+'|'+x.period+'|'+x.origTeacher));
const fresh=lessons.filter(x=>!dup.has(x.date+'|'+x.cls+'|'+x.period+'|'+x.origTeacher));
const leave={id:subId(),teacher,type,date,endDate,scope,periods,reason};
subState.leaves.push(leave);
fresh.forEach(x=>subState.handlings.push({id:subId(),leaveId:leave.id,...x,mode:'pending',confirmed:false}));
// 導師請假：每個上課日產生待代導
const hr=currentHomeroom();
const cls=CLASSES.find(c=>hr[c]===teacher);
if(cls)for(let d=date;d<=endDate;d=SubCore.addDays(d,1)){
if(SubCore.weekdayOf(d)>4)continue;
subState.covers.push({id:subId(),leaveId:leave.id,date:d,cls,origTeacher:teacher,coverTeacher:'',none:false,confirmed:false});
}
subSave();render();
$('status').textContent='✅ 已登記 '+teacher+' '+type+'，受影響 '+fresh.length+' 節'
+(lessons.length>fresh.length?'（'+(lessons.length-fresh.length)+' 節已在其他假單處理，不重複列入）':'')
+(cls?'，並產生待代導（'+cls+'）':'');
}
function subCancelLeave(id){
if(!confirm('確定銷假？已安排的代課/調課/代導一併取消。'))return;
subState.leaves=subState.leaves.filter(l=>l.id!==id);
subState.handlings=subState.handlings.filter(x=>x.leaveId!==id);
subState.covers=subState.covers.filter(c=>c.leaveId!==id);
subPanel=null;subSave();render();
}
function subOpenPanel(hid,mode){
subPanel=(subPanel&&subPanel.hid===hid&&subPanel.mode===mode)?null:{hid,mode};
render();
}
function subFind(hid){return subState.handlings.find(x=>x.id===hid)}
function subAssignSub(hid,teacher){
const x=subFind(hid);if(!x)return;
x.mode='sub';x.subTeacher=teacher;
x.billing=($('billing-'+hid)||{}).value||'公費代課';x.confirmed=false;
subPanel=null;subSave();render();
subCopy(subNoticeText(x));
}
function subAssignMerge(hid,teacher){
const x=subFind(hid);if(!x)return;
x.mode='merge';x.subTeacher=teacher;x.billing='不支鐘點';x.confirmed=false;
subPanel=null;subSave();render();subCopy(subNoticeText(x));
}
function subAssignSwap(hid,i){
const x=subFind(hid);const c=subPanel&&subPanel.cands&&subPanel.cands[i];
if(!x||!c)return;
x.mode='swap';x.swap={date:c.date,cls:c.cls,subj:c.subj,period:c.period,teacher:c.teacher};
x.billing='不支鐘點';x.confirmed=false;
subPanel=null;subSave();render();subCopy(subNoticeText(x));
}
function subSetMode(hid,mode){const x=subFind(hid);if(!x)return;
x.mode=mode;x.billing='不支鐘點';x.confirmed=false;subPanel=null;subSave();render();}
function subWithdraw(hid){const x=subFind(hid);if(!x)return;
x.mode='pending';delete x.subTeacher;delete x.swap;x.confirmed=false;subSave();render();}
function subBatchAssign(leaveId){
const teacher=($('batch-'+leaveId)||{}).value;if(!teacher)return;
const leave=subState.leaves.find(l=>l.id===leaveId);
let done=0,skipped=[];
subState.handlings.filter(x=>x.leaveId===leaveId&&x.mode==='pending').forEach(x=>{
const rec=SubCore.recommendSubs({placed:subPlaced(),assignments,leaves:subState.leaves,
handlings:subState.handlings,date:x.date,period:x.period,cls:x.cls,subj:x.subj,
origTeacher:x.origTeacher,exceptId:x.id}).find(r=>r.teacher===teacher);
if(rec&&rec.can){x.mode='sub';x.subTeacher=teacher;
x.billing=SubCore.defaultBilling(leave.type);x.confirmed=false;done++;}
else skipped.push(x.date+'第'+x.period+'節'+x.cls+x.subj+'（'+(rec?rec.whyNot:'無法代課')+'）');
});
subSave();render();
$('status').textContent='整批指派 '+teacher+'：完成 '+done+' 節'
+(skipped.length?'；跳過 '+skipped.length+' 節：'+skipped.join('、'):'');
}
function subAssignCover(id){
const c=subState.covers.find(x=>x.id===id);if(!c)return;
c.coverTeacher=($('cover-'+id)||{}).value||'';c.none=false;c.confirmed=false;
subSave();render();
subCopy('老師好，'+subDateLabel(c.date)+' '+c.cls+' 原導師'+c.origTeacher+'請假，麻煩您代導一天，謝謝老師。');
}
function subCoverNone(id){const c=subState.covers.find(x=>x.id===id);if(!c)return;
c.none=true;c.coverTeacher='';subSave();render();}
function subToggleConfirm(kind,id,val){
const arr=kind==='cover'?subState.covers:subState.handlings;
const x=arr.find(y=>y.id===id);if(x){x.confirmed=val;subSave()}
}
