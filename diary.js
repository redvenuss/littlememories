import { jsPDF } from 'jspdf'
import DOMPurify from 'dompurify'

let started = false

// Diary logic and page rendering. backend = { init, db, assets, downloads, notice }
export function startDiary(backend) {
if (started) return
started = true
window.jspdf = { jsPDF }
window.DOMPurify = DOMPurify
const $=(s,r=document)=>r.querySelector(s), $$=(s,r=document)=>[...r.querySelectorAll(s)];
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clean=h=>window.DOMPurify?DOMPurify.sanitize(h||'',{ALLOWED_TAGS:['b','strong','i','em','h2','h3','blockquote','ul','ol','li','p','br','div'],ALLOWED_ATTR:[]}):esc(new DOMParser().parseFromString(h||'','text/html').body.textContent);
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);
const MOODS=['Happy','Sad','Excited','Grateful','Tired','Confused','Calm'],CATS=['Personal','Family','Work','Friendship','Travel','Random'],GCATS=['Personal Memories','With Syahrul','Travel & Adventure','Special Occasions'];
const COLLS=['journals','stories','letters','milestones','dates','places','wishes','specials','photos'];
const DEF={p1:'Resa',b1:'2000-05-17',p2:'Syahrul',b2:'1998-12-07',anniv:'2026-07-27',thought:'',coverId:'',pin:null};
const S={settings:{...DEF}};COLLS.forEach(c=>S[c]=[]);
const open=new Map(); // unlocked entries, memory only: "coll:id" -> {data,pin}
const ui={jview:'timeline',q:'',mood:'',cat:'',month:null,day:'',gcat:''};
let db=null,assets=null,downloads=null,ready=false,notice='';

/* ---------- dates (Asia/Jakarta) ---------- */
const jkt=(d=new Date())=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jakarta',year:'numeric',month:'2-digit',day:'2-digit'}).format(d);
const utc=s=>{const[y,m,d]=s.split('-').map(Number);return Date.UTC(y,m-1,d)};
const diff=(a,b)=>Math.round((utc(b)-utc(a))/864e5);
const fmt=(s,o={day:'numeric',month:'long',year:'numeric'})=>s?new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',...o}).format(utc(s)):'';
const stamp=i=>i?new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Jakarta',dateStyle:'medium',timeStyle:'short'}).format(new Date(i))+' WIB':'';
function nextYearly(date){const t=jkt();if(date>t)return date;const md=date.slice(4);let y=+t.slice(0,4);
 const at=y=>{let s=y+md;return new Date(utc(s)).toISOString().slice(0,10)}; // 29 Feb rolls to 1 Mar
 return at(y)<t?at(y+1):at(y)}
const until=d=>{const n=diff(jkt(),d);return n===0?'Today':n===1?'Tomorrow':n>0?`in ${n} days`:`${-n} days ago`};
function specials(){const s=S.settings;return[
 {title:`${s.p1}'s birthday`,date:s.b1,yearly:true},{title:`${s.p2}'s birthday`,date:s.b2,yearly:true},{title:'Our anniversary',date:s.anniv,yearly:true},
 ...S.specials].filter(x=>x.date).map(x=>({...x,next:x.yearly?nextYearly(x.date):x.date})).sort((a,b)=>a.next.localeCompare(b.next))}

/* ---------- storage ---------- */
function toast(m){const t=$('#toast');t.textContent=m;t.hidden=false;clearTimeout(toast.t);toast.t=setTimeout(()=>t.hidden=true,3500)}
const fail=e=>{console.error(e);toast(e&&e.code==='quota_exceeded'?'Storage is full. Delete some items first.':'Could not save. Please try again.');throw e};
async function put(coll,obj){const now=new Date().toISOString();const o={...obj,id:obj.id||uid(),created_at:obj.created_at||now,updated_at:now};delete o.starter;
 try{if(db)await db.doc(coll+'/'+o.id).set(o)}catch(e){fail(e)}
 const i=S[coll].findIndex(x=>x.id===o.id);i<0?S[coll].push(o):S[coll][i]=o;render();return o}
async function del(coll,id){try{if(db)await db.doc(coll+'/'+id).delete()}catch(e){fail(e)}
 S[coll]=S[coll].filter(x=>x.id!==id);open.delete(coll+':'+id);render()}
async function saveSettings(p){const o={...S.settings,...p,updated_at:new Date().toISOString()};try{if(db)await db.doc('meta/settings').set(o)}catch(e){fail(e)}S.settings=o;render()}
const find=(c,id)=>S[c].find(x=>x.id===id);

/* ---------- encryption for locked entries ---------- */
const b64=u=>{let s='';for(const b of new Uint8Array(u))s+=String.fromCharCode(b);return btoa(s)},unb=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const base=pin=>crypto.subtle.importKey('raw',new TextEncoder().encode(pin),'PBKDF2',false,['deriveKey','deriveBits']);
const kdf=salt=>({name:'PBKDF2',salt,iterations:200000,hash:'SHA-256'});
const aes=async(pin,salt)=>crypto.subtle.deriveKey(kdf(salt),await base(pin),{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
async function seal(pin,data){const s=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
 const ct=await crypto.subtle.encrypt({name:'AES-GCM',iv},await aes(pin,s),new TextEncoder().encode(JSON.stringify(data)));return{s:b64(s),iv:b64(iv),ct:b64(ct)}}
async function unseal(pin,e){return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:unb(e.iv)},await aes(pin,unb(e.s)),unb(e.ct))))}
async function pinHash(pin,s){const salt=s?unb(s):crypto.getRandomValues(new Uint8Array(16));return{s:b64(salt),h:b64(await crypto.subtle.deriveBits(kdf(salt),await base(pin),256))}}
const checkMaster=async p=>S.settings.pin&&(await pinHash(p,S.settings.pin.s)).h===S.settings.pin.h;
const SECRET=['content','coverId','endingNote','inspiredBy'];
/* Full view of an entry, or null while it is locked */
const view=(c,x)=>!x.locked?x:open.has(c+':'+x.id)?{...x,...open.get(c+':'+x.id).data}:null;

/* ---------- photos ---------- */
const src=p=>p?(assets.url(p.assetId)||p.url||''):'';
const img=(id,cls='cover')=>{const p=find('photos',id);return p?`<img class="${cls}" src="${esc(src(p))}" alt="${esc(p.caption||'Photo')}" loading="lazy">`:''};
async function shrink(file){try{const b=await createImageBitmap(file),k=Math.min(1,1600/Math.max(b.width,b.height)),c=document.createElement('canvas');c.width=b.width*k;c.height=b.height*k;
 const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.drawImage(b,0,0,c.width,c.height);return await new Promise(r=>c.toBlob(r,'image/jpeg',.85))}catch{return file}}
async function upload(file,extra){if(!assets){toast('Photo upload is unavailable in this view.');throw 0}
 let a;try{a=await assets.upload(await shrink(file))}catch(e){toast('Upload failed. Try a JPEG or PNG photo.');throw e}
 return put('photos',{assetId:a.id,url:a.url,caption:'',takenAt:jkt(),category:GCATS[0],links:[],...extra})}
const hiddenPhoto=id=>['journals','stories','letters'].some(c=>S[c].some(x=>x.locked&&!open.has(c+':'+x.id)&&((x.hidden||[]).includes(id)||(find('photos',id)?.links||[]).includes(c+':'+x.id))));

/* ---------- layers & forms ---------- */
function layer(html,label){const l=document.createElement('div');l.className='layer';l.innerHTML=`<div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(label)}"><div class="row between"><h2>${esc(label)}</h2><button type="button" class="btn small" data-x>Close</button></div>${html}</div>`;
 document.body.append(l);l.addEventListener('click',e=>{if(e.target.closest('[data-x]'))l.shut()});l.shut=()=>{l.onshut?.();l.remove()};return l}
function confirmBox(msg,yes='Delete'){return new Promise(res=>{const l=layer(`<p>${esc(msg)}</p><div class="row"><button class="btn primary" data-y>${esc(yes)}</button><button class="btn" data-x>Cancel</button></div>`,'Are you sure?');
 let ok=false;l.onshut=()=>res(ok);$('[data-y]',l).onclick=()=>{ok=true;l.shut()}})}
function unlock(c,id,then){const x=find(c,id);const l=layer(`<form class="stack">${x.lockHint?`<p class="meta">Hint: ${esc(x.lockHint)}</p>`:''}<label>${x.own?'PIN for this entry':'Master PIN'}<input type="password" name="pin" autocomplete="off" required></label><button class="btn primary">Unlock</button></form>`,'Unlock');
 $('input',l).focus();$('form',l).onsubmit=async e=>{e.preventDefault();const pin=$('input',l).value;try{open.set(c+':'+id,{data:await unseal(pin,x.enc),pin});l.shut();render();then?.()}catch{toast('That PIN does not match.');$('input',l).value=''}}}

/* field: [key,label,type,options] */
function fieldHTML([k,label,type,opt],v){const val=v[k]??'';
 if(type==='check')return`<label class="check"><input type="checkbox" name="${k}" ${val?'checked':''}>${label}</label>`;
 if(type==='select')return`<label>${label}<select name="${k}">${opt.map(o=>`<option ${o===val?'selected':''}>${esc(o)}</option>`).join('')}</select></label>`;
 if(type==='area')return`<label>${label}<textarea name="${k}">${esc(val)}</textarea></label>`;
 if(type==='journal')return`<label>${label}<select name="${k}"><option value="">None</option>${S.journals.map(j=>`<option value="${esc(j.id)}" ${j.id===val?'selected':''}>${esc(j.title)} (${fmt(j.experienceDate)})</option>`).join('')}</select></label>`;
 if(type==='photo'){return`<label>${label}<select name="${k}"><option value="">No photo</option>${S.photos.filter(p=>p.id===val||!hiddenPhoto(p.id)).map(p=>`<option value="${esc(p.id)}" ${p.id===val?'selected':''}>${esc(p.caption||'Photo')} (${fmt(p.takenAt)})</option>`).join('')}</select></label><label>Or upload a new one<input type="file" accept="image/*" data-up="${k}"></label>`}
 if(type==='multi')return`<div><span class="meta">${label}</span><div class="picks">${opt.length?opt.map(([id,t])=>`<label class="check"><input type="checkbox" data-multi="${k}" value="${esc(id)}" ${(val||[]).includes(id)?'checked':''}>${esc(t)}</label>`).join(''):'<span class="meta">Nothing to choose yet.</span>'}</div></div>`;
 if(type==='rich')return`<div><span class="meta">${label}</span><div class="row">${[['bold','','B'],['italic','','I'],['formatBlock','h2','Heading'],['formatBlock','blockquote','Quote'],['insertUnorderedList','','List'],['formatBlock','p','Plain']].map(([c,a,t])=>`<button type="button" class="btn small" data-cmd="${c}" data-arg="${a}">${t}</button>`).join('')}</div><div class="editor rich" contenteditable="true" role="textbox" aria-label="${label}" data-rich="${k}">${clean(val)}</div></div>`;
 return`<label>${label}<input type="${type}" name="${k}" value="${esc(val)}" ${k==='title'||k==='name'?'required':''} ${type==='number'?'min="0"':''}></label>`}
function readForm(l,fields){const o={};for(const[k,,t]of fields){
 if(t==='check')o[k]=$(`[name="${k}"]`,l).checked;else if(t==='multi')o[k]=$$(`[data-multi="${k}"]:checked`,l).map(i=>i.value);else if(t==='rich')o[k]=clean($(`[data-rich="${k}"]`,l).innerHTML);else o[k]=$(`[name="${k}"]`,l).value}return o}
function form(title,fields,values,save,o={}){
 const l=layer(`<form class="stack">${o.top||''}${fields.map(f=>fieldHTML(f,values)).join('')}${o.bottom||''}<button class="btn primary">Save</button></form>`,title);
 const f=$('form',l);
 $$('[data-cmd]',l).forEach(b=>{b.onmousedown=e=>e.preventDefault();b.onclick=()=>document.execCommand(b.dataset.cmd,false,b.dataset.arg||null)});
 f.onsubmit=async e=>{e.preventDefault();const b=$('button.primary',f);b.disabled=true;
  try{const d=readForm(l,fields);for(const i of $$('[data-up]',l))if(i.files[0])d[i.dataset.up]=(await upload(i.files[0],{caption:d.title||d.name||''})).id;
   if(await save(d,l)!==false){l.saved=true;l.shut();toast('Saved')}}catch(x){console.error(x)}b.disabled=false};
 return l}

/* ---------- journals, stories, letters ---------- */
const TYPES={
 journals:{one:'entry',date:'experienceDate',fields:()=>[['title','Title','text'],['experienceDate','Day it happened','date'],['mood','Mood','select',MOODS],['category','Category','select',CATS],['coverId','Cover photo','photo'],['content','Your story','area'],['includeInMyLove','Include in My Love','check'],['isPinned','Pin to Home','check']],fresh:()=>({experienceDate:ui.day||jkt(),mood:'Happy',category:'Personal'})},
 letters:{one:'letter',date:'letterDate',fields:()=>[['title','Title','text'],['letterDate','Date','date'],['collection','Collection','text'],['coverId','Cover photo','photo'],['content','Letter (a line with --- starts a new page)','area'],['isPinned','Pin to Home','check']],fresh:()=>({letterDate:jkt(),collection:'Keepsakes'})},
 stories:{one:'story',date:'storyDate',fields:()=>[['title','Title','text'],['genre','Genre','text'],['status','Status','select',['Draft','Published']],['coverId','Cover photo','photo'],['content','Story','rich'],['endingNote','Ending note','area'],['isPinned','Pin to Home','check']],fresh:()=>({status:'Draft',storyDate:jkt()})}};
function edit(c,id){const t=TYPES[c],old=id&&find(c,id);
 if(old&&!view(c,old))return unlock(c,id,()=>edit(c,id));
 const sess=old&&open.get(c+':'+id),key=`lm-draft-${c}-${id||'new'}`;
 let v=old?{...view(c,old)}:t.fresh(),restored=false;
 if(!old?.locked){try{const d=JSON.parse(localStorage.getItem(key));if(d){v={...v,...d};restored=true}}catch{}}
 const fields=t.fields();
 const inspire=c==='stories'?`<label>Read a journal entry for inspiration<select id="insp"><option value="">None</option>${S.journals.map(j=>`<option value="${esc(j.id)}" ${v.inspiredBy===j.id?'selected':''}>${esc(j.title)}</option>`).join('')}</select></label><div id="ref" class="card soft" hidden></div>`:'';
 const lock=`<div class="card"><label class="check"><input type="checkbox" id="lk" ${old?.locked?'checked':''}>Lock this ${t.one} with a PIN</label><div id="lkx" class="stack" ${old?.locked?'':'hidden'}>
  <label>Hint (visible while locked)<input id="hint" value="${esc(old?.lockHint||'')}"></label>
  <label>${old?.own?'New PIN for this entry (blank keeps the current one)':'Separate PIN for this entry (optional)'}<input type="password" id="own" autocomplete="new-password"></label>
  ${old?.own?'<label class="check"><input type="checkbox" id="usem">Use the Master PIN instead</label>':''}
  ${S.settings.pin?'<label>Master PIN (needed unless you use a separate PIN)<input type="password" id="mp" autocomplete="off"></label>':'<label>Create your Master PIN (at least 6 characters)<input type="password" id="mp" autocomplete="new-password"></label><p class="meta">A forgotten PIN cannot be recovered.</p>'}
  </div></div>`;
 const l=form(old?`Edit ${t.one}`:`New ${t.one}`,fields,v,async(d,l)=>{
  const rec={...(old||{}),...d,isPinned:d.isPinned};if(!old){rec.id=uid();rec[t.date]=d[t.date]||jkt()}
  if(c==='journals'){rec.writtenAt=old?.writtenAt||new Date().toISOString();rec.experienceDate=d.experienceDate||jkt()}
  if(c==='stories')rec.inspiredBy=$('#insp',l).value;
  const locked=$('#lk',l).checked;let pin,own=false;
  if(locked){const ownIn=$('#own',l).value,mp=$('#mp',l).value,useM=$('#usem',l)?.checked;
   if(ownIn){if(ownIn.length<4){toast('Use at least 4 characters.');return false}pin=ownIn;own=true}
   else if(old?.own&&!useM){pin=sess.pin;own=true}
   else if(!S.settings.pin){if(mp.length<6){toast('Master PIN needs at least 6 characters.');return false}await saveSettings({pin:await pinHash(mp)});pin=mp}
   else if(old?.locked&&!old.own&&!mp)pin=sess.pin;
   else{if(!await checkMaster(mp)){toast('Master PIN does not match.');return false}pin=mp}
   const secret={};SECRET.forEach(k=>{secret[k]=rec[k]??'';delete rec[k]});
   Object.assign(rec,{locked:true,own,lockHint:$('#hint',l).value,hidden:secret.coverId?[secret.coverId]:[],enc:await seal(pin,secret)});
   open.set(c+':'+rec.id,{data:secret,pin})}
  else{Object.assign(rec,{locked:false,own:false,lockHint:'',hidden:[]});delete rec.enc;open.delete(c+':'+rec.id)}
  await put(c,rec);try{localStorage.removeItem(key)}catch{}
 },{top:(restored?'<p class="card soft">Restored your unsaved draft. <button type="button" class="btn small" id="drop">Discard draft</button></p>':'')+inspire,bottom:lock});
 $('#lk',l).onchange=e=>{$('#lkx',l).hidden=!e.target.checked;if(e.target.checked)try{localStorage.removeItem(key)}catch{}};
 $('#drop',l)?.addEventListener('click',()=>{try{localStorage.removeItem(key)}catch{}l.shut();edit(c,id)});
 const auto=()=>{if($('#lk',l).checked||l.saved)return;try{localStorage.setItem(key,JSON.stringify({...readForm(l,fields),...(c==='stories'?{inspiredBy:$('#insp',l).value}:{})}))}catch{}};
 l.addEventListener('input',auto);l.addEventListener('change',auto);
 if(c==='stories'){const show=()=>{const j=find('journals',$('#insp',l).value),r=$('#ref',l);r.hidden=!j;if(j){const w=view('journals',j);r.innerHTML=`<h3>${esc(j.title)}</h3><p class="body">${w?esc(w.content):'This entry is locked. Unlock it in My Journal first.'}</p>`}};$('#insp',l).onchange=show;show()}}

async function remove(c,id){const x=find(c,id);if(x.locked&&!open.has(c+':'+id))return unlock(c,id,()=>remove(c,id));
 if(!await confirmBox(`Delete "${x.title||x.name}"? This cannot be undone.`))return;
 await del(c,id);toast('Deleted')}

function read(c,id){const x=find(c,id),v=view(c,x);if(!v)return unlock(c,id,()=>read(c,id));
 const t=TYPES[c];let body,pages,n=0;
 if(c==='letters'){pages=[];for(const part of String(v.content||'').split(/^\s*---\s*$/m)){let p='';for(const para of part.trim().split(/\n\s*\n/)){const chunks=para.match(/[\s\S]{1,650}(\s|$)|[\s\S]{1,650}/g)||[''];for(const q of chunks){if(p&&(p+q).length>700){pages.push(p);p=''}p+=(p?'\n\n':'')+q.trim()}}pages.push(p)}
  body=`<div class="page body" id="pg"></div><div class="row between"><button class="btn" id="prev">Previous</button><span class="meta" id="pn"></span><button class="btn" id="next">Next</button></div>`}
 else body=c==='stories'?`<div class="rich">${clean(v.content)}</div>${v.endingNote?`<p class="card soft body">${esc(v.endingNote)}</p>`:''}`:`<p class="body">${esc(v.content)}</p>`;
 const l=layer(`<p class="meta">${fmt(v[t.date])}${v.mood?' · '+esc(v.mood)+' · '+esc(v.category):''}${v.genre?' · '+esc(v.genre):''}${v.writtenAt?' · written '+stamp(v.writtenAt):''}</p>${img(v.coverId)}${body}<div class="row">
  <button class="btn" id="ed">Edit</button>${c!=='stories'?'<button class="btn" id="pdf">Save as PDF</button>':''}${x.locked?'<button class="btn" id="again">Lock again</button>':''}</div>`,v.title);
 $('#ed',l).onclick=()=>{l.shut();edit(c,id)};
 $('#pdf',l)?.addEventListener('click',()=>pdf(v,t.date));
 $('#again',l)?.addEventListener('click',()=>{open.delete(c+':'+id);l.shut();render()});
 if(pages){const show=()=>{$('#pg',l).textContent=pages[n]||'This page is waiting for your words.';$('#pn',l).textContent=`Page ${n+1} of ${pages.length}`;$('#prev',l).disabled=!n;$('#next',l).disabled=n>=pages.length-1};
  const go=d=>{n=Math.max(0,Math.min(pages.length-1,n+d));show()};$('#prev',l).onclick=()=>go(-1);$('#next',l).onclick=()=>go(1);
  const key=e=>{if(e.key==='ArrowLeft')go(-1);if(e.key==='ArrowRight')go(1)};document.addEventListener('keydown',key);l.onshut=()=>document.removeEventListener('keydown',key);show()}}

async function saveFile(filename,data){if(!downloads)return toast('Downloads are unavailable in this view.');
 try{await downloads.save({filename,data});toast('File ready')}catch(e){if(e.code!=='declined')toast('Could not save the file.')}}
function pdf(v,dk){if(!window.jspdf)return toast('The PDF tool did not load. Reload and try again.');
 const d=new window.jspdf.jsPDF({unit:'mm',format:'a4'});let y=25;
 const write=(s,size,style)=>{d.setFont('times',style);d.setFontSize(size);for(const line of d.splitTextToSize(String(s),170)){if(y>275){d.addPage();y=25}d.text(line,20,y);y+=size*.5}};
 write(v.title,20,'bold');write(fmt(v[dk]),11,'italic');y+=6;write(String(v.content||'').replace(/^\s*---\s*$/gm,''),12,'normal');
 saveFile((v.title.replace(/[^\p{L}\p{N} ]/gu,'').trim()||'memory')+'.pdf',d.output('blob'))}

/* ---------- simple love records ---------- */
const photoOpts=()=>S.photos.filter(p=>!hiddenPhoto(p.id)).map(p=>[p.id,`${p.caption||'Photo'} (${fmt(p.takenAt)})`]);
const SIMPLE={
 milestones:{one:'milestone',fields:()=>[['title','Title','text'],['date','Date','date'],['location','Location','text'],['description','Description','area'],['journalId','Related journal','journal'],['photoIds','Photos','multi',photoOpts()]],ref:'milestone'},
 dates:{one:'date',fields:()=>[['title','Title','text'],['date','Date','date'],['location','Location','text'],['activities','Activities','text'],['story','Story','area'],['journalId','Related journal','journal'],['photoIds','Photos','multi',photoOpts()],['isPinned','Pin to Home','check']],ref:'date'},
 places:{one:'place',fields:()=>[['name','Name','text'],['location','Location','text'],['status','Status','select',['Want to Visit','Planned','Visited']],['plannedOn','Planned day (optional)','date'],['budget','Estimated budget (Rp)','number'],['coverId','Reference photo','photo'],['notes','Notes','area']]},
 wishes:{one:'wish',fields:()=>[['title','Wish','text'],['category','Category','text'],['status','Status','select',['To Do','Planned','Completed']]]},
 specials:{one:'special date',fields:()=>[['title','Name','text'],['date','Date','date'],['yearly','Repeats every year','check']]}};
/* Photos linked to a record live only on the photo, as "type:id" */
const linked=ref=>S.photos.filter(p=>(p.links||[]).includes(ref));
function editSimple(c,id){const t=SIMPLE[c],old=id&&find(c,id);
 const v=old?{...old}:{date:jkt(),yearly:true};if(t.ref&&old)v.photoIds=linked(t.ref+':'+id).map(p=>p.id);
 form(old?`Edit ${t.one}`:`New ${t.one}`,t.fields(),v,async d=>{const picked=d.photoIds;delete d.photoIds;
  if(c==='wishes')d.completedAt=d.status==='Completed'?old?.completedAt||jkt():'';
  const rec=await put(c,{...(old||{}),...d});
  if(t.ref){const ref=t.ref+':'+rec.id;for(const p of [...S.photos]){const has=(p.links||[]).includes(ref),want=picked.includes(p.id);if(has!==want)await put('photos',{...p,links:want?[...(p.links||[]),ref]:p.links.filter(r=>r!==ref)})}}})}

/* ---------- rendering ---------- */
const btn=(a,label,attrs='',cls='small')=>`<button class="btn ${cls}" data-a="${a}" ${attrs}>${label}</button>`;
const acts=(c,x)=>`<div class="row">${TYPES[c]?btn('read','Open',`data-c="${c}" data-id="${esc(x.id)}"`):''}${btn('edit','Edit',`data-c="${c}" data-id="${esc(x.id)}"`)}${['journals','letters','stories','dates'].includes(c)?btn('pin',x.isPinned?'Unpin':'Pin',`data-c="${c}" data-id="${esc(x.id)}" aria-pressed="${!!x.isPinned}"`):''}${x.locked&&open.has(c+':'+x.id)?btn('relock','Lock again',`data-c="${c}" data-id="${esc(x.id)}"`):''}${btn('del','Delete',`data-c="${c}" data-id="${esc(x.id)}"`)}</div>`;
const empty=(t,a,l,attrs='')=>`<div class="empty"><p>${t}</p>${a?btn(a,l,attrs,'primary'):''}</div>`;
function card(c,x,actions=true){const t=TYPES[c],v=view(c,x);
 return`<article class="card">${v?img(v.coverId):''}<div class="row"><span class="tag">${c==='journals'?esc(x.mood)+' · '+esc(x.category):c==='letters'?esc(x.collection||'Letter'):esc(x.status)+(x.genre?' · '+esc(x.genre):'')}</span>${x.starter?'<span class="tag">Starter</span>':''}${x.includeInMyLove?'<span class="tag">♥ My Love</span>':''}</div>
 <h3>${esc(x.title)}</h3><p class="meta">${fmt(x[t.date])}</p>
 ${v?`<p class="body clamp">${c==='stories'?esc(new DOMParser().parseFromString(v.content||'','text/html').body.textContent):esc(v.content)}</p>`:`<div class="locked">Locked${x.lockHint?`<br><span class="meta">Hint: ${esc(x.lockHint)}</span>`:''}<br>${btn('unlock','Unlock',`data-c="${c}" data-id="${esc(x.id)}"`)}</div>`}
 ${actions?acts(c,x):btn('read','Open',`data-c="${c}" data-id="${esc(x.id)}"`)}</article>`}
const byDate=(c,dir=-1)=>[...S[c]].sort((a,b)=>dir*String(a[TYPES[c]?.date||'date']||'').localeCompare(String(b[TYPES[c]?.date||'date']||''))||String(a.created_at).localeCompare(String(b.created_at))*dir);
const head=(t,sub,a='')=>`<div class="row between"><div><h1>${t}</h1><p class="meta">${sub}</p></div>${a}</div>`;

function counter(){const s=S.settings,t=jkt(),n=diff(s.anniv,t),next=n<0?s.anniv:nextYearly(s.anniv);
 return`<div class="card soft"><p>${esc(s.p1)} &amp; ${esc(s.p2)}</p><div class="row"><span class="big">${Math.abs(n)}</span><span>${n<0?'days until':'days since'} ${fmt(s.anniv)}</span></div>
 <p class="meta">Next anniversary ${fmt(next)}, ${until(next)}<br>${[[s.p1,s.b1],[s.p2,s.b2]].map(([p,b])=>{const d=nextYearly(b);return`${esc(p)}'s birthday ${fmt(d,{day:'numeric',month:'long'})}, ${until(d)}`}).join('<br>')}</p></div>`}
const spCard=x=>`<div class="card"><h3>${esc(x.title)}</h3><p>${fmt(x.next)} · <strong>${until(x.next)}</strong></p>${x.id?acts('specials',x):''}</div>`;

function home(){const s=S.settings,t=jkt(),J=S.journals,h=+new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Jakarta',hour:'2-digit',hourCycle:'h23'}).format(new Date());
 const days=new Set(J.map(j=>jkt(new Date(j.writtenAt||j.created_at))));let k=utc(t),streak=0;const iso=u=>new Date(u).toISOString().slice(0,10);if(!days.has(iso(k)))k-=864e5;while(days.has(iso(k))){streak++;k-=864e5}
 const moods=MOODS.map(m=>[m,J.filter(j=>j.mood===m).length]).filter(x=>x[1]),max=Math.max(1,...moods.map(x=>x[1]));
 const recent=[...J.map(x=>['journals',x]),...S.stories.map(x=>['stories',x])].sort((a,b)=>String(b[1].created_at).localeCompare(a[1].created_at)).slice(0,3);
 const pins=['journals','letters','stories'].flatMap(c=>S[c].filter(x=>x.isPinned).map(x=>card(c,x,false)+'')).concat(S.dates.filter(d=>d.isPinned).map(d=>`<article class="card"><span class="tag">Our date</span><h3>${esc(d.title)}</h3><p class="meta">${fmt(d.date)}</p><p class="body clamp">${esc(d.story)}</p></article>`));
 const up=[...specials().filter(x=>x.next>=t),...S.dates.filter(d=>d.date>=t).map(d=>({title:d.title,next:d.date})),...S.places.filter(p=>p.status==='Planned').map(p=>({title:'Trip: '+p.name,next:p.plannedOn||''}))].filter(x=>!x.next||x.next>=t).sort((a,b)=>(a.next||'9').localeCompare(b.next||'9')).slice(0,5);
 return head(`Good ${h<11?'morning':h<18?'afternoon':'evening'}, ${esc(s.p1)}`,fmt(t,{weekday:'long',day:'numeric',month:'long',year:'numeric'})+' · Your little space')+
 `<div class="card"><p class="meta">A little thought</p><p style="font:italic 500 20px var(--serif)" class="body">${esc(s.thought)||'Keep one small sentence here.'}</p><div>${btn('thought','Edit')}</div></div>
 <div class="grid">${counter()}<div class="card"><h3>Your journal</h3><p>${J.length} ${J.length===1?'entry':'entries'} · ${J.filter(j=>j.experienceDate?.startsWith(t.slice(0,7))).length} this month · ${streak}-day writing streak</p>${moods.map(([m,n])=>`<div class="meta">${m} ${n}<div class="bar" style="width:${n/max*100}%"></div></div>`).join('')||'<p class="meta">Your moods will appear here.</p>'}</div></div>
 <h2>Featured memories</h2>${pins.length?`<div class="grid">${pins.join('')}</div>`:empty('Pin an entry, date, story or letter and it will stay here.')}
 <h2>Recently written</h2>${recent.length?`<div class="grid">${recent.map(([c,x])=>card(c,x,false)).join('')}</div>`:empty('Your first page is still blank.','new','Write an entry','data-c="journals"')}
 <h2>Upcoming memories</h2><div class="card">${up.map(x=>`<div class="row between"><span>${esc(x.title)}</span><span class="meta">${x.next?fmt(x.next)+' · '+until(x.next):'Planned'}</span></div>`).join('')}</div>`}

function calendar(){const m=ui.month||jkt().slice(0,7),first=utc(m+'-01'),d=new Date(first),len=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate(),pad=(d.getUTCDay()+6)%7;
 let cells=['Mo','Tu','We','Th','Fr','Sa','Su'].map(x=>`<span class="meta">${x}</span>`).join('')+'<span></span>'.repeat(pad);
 for(let i=1;i<=len;i++){const day=m+'-'+String(i).padStart(2,'0'),es=S.journals.filter(j=>j.experienceDate===day);
  cells+=`<button data-a="day" data-id="${day}" class="${day===jkt()?'today':''}" aria-pressed="${ui.day===day}" aria-label="${fmt(day)}, ${es.length} entries">${i}<small>${es.some(j=>j.includeInMyLove)?'♥':es.length?'•'.repeat(Math.min(3,es.length)):''}</small></button>`}
 const list=S.journals.filter(j=>j.experienceDate===ui.day);
 return`<div class="card"><div class="row between">${btn('month','Previous','data-id="-1"')}<h2>${fmt(m+'-01',{month:'long',year:'numeric'})}</h2>${btn('month','Next','data-id="1"')}</div><div class="row">${btn('month','Previous year','data-id="-12"')}${btn('month','Next year','data-id="12"')}</div><div class="cal">${cells}</div></div>
 ${ui.day?`<div class="row between"><h2>${fmt(ui.day)}</h2>${btn('new','Write for this day','data-c="journals"')}</div>${list.length?`<div class="grid">${list.map(x=>card('journals',x)).join('')}</div>`:empty('Nothing written for this day.')}`:''}`}
function archive(){const q=ui.q.toLowerCase();
 const L=byDate('journals').filter(j=>(!ui.mood||j.mood===ui.mood)&&(!ui.cat||j.category===ui.cat)&&(!q||(j.title+' '+(view('journals',j)?.content||'')).toLowerCase().includes(q)));
 if(!L.length)return S.journals.length?empty('No entries match these filters.'):empty('Your first page is still blank.','new','Write an entry','data-c="journals"');
 if(ui.jview==='list')return`<div class="stack">${L.map(j=>`<div class="card"><div class="row between"><strong>${j.locked?'Locked · ':''}${esc(j.title)}</strong><span class="meta">${fmt(j.experienceDate)} · ${esc(j.mood)}</span></div>${acts('journals',j)}</div>`).join('')}</div>`;
 const group=ui.jview==='monthly'?j=>fmt(j.experienceDate,{month:'long',year:'numeric'}):j=>fmt(j.experienceDate),g={};L.forEach(j=>(g[group(j)]??=[]).push(j));
 return Object.entries(g).map(([k,a])=>`<h2>${k}</h2><div class="${ui.jview==='monthly'?'grid':'stack'}">${a.map(x=>card('journals',x)).join('')}</div>`).join('')}
const sel=(id,all,opts,cur)=>`<select id="${id}" aria-label="${all}" style="width:auto"><option value="">${all}</option>${opts.map(o=>`<option ${o===cur?'selected':''}>${o}</option>`).join('')}</select>`;
function journal(){return head('My Journal','Everyday stories',btn('new','New entry','data-c="journals"','primary'))+calendar()+
 `<div class="chips">${['timeline','list','monthly'].map(v=>`<button class="btn small" data-a="jview" data-id="${v}" aria-pressed="${ui.jview===v}">${v[0].toUpperCase()+v.slice(1)}</button>`).join('')}</div>
 <input id="q" type="search" placeholder="Search by title or keyword" aria-label="Search entries" value="${esc(ui.q)}"><div class="row">${sel('fmood','All moods',MOODS,ui.mood)}${sel('fcat','All categories',CATS,ui.cat)}</div><div id="arch" class="stack">${archive()}</div>`}

const LOVE=[['story','Our Story'],['timeline','Our Timeline'],['dates','Our Dates'],['places','Places to Go'],['wishlist','Our Wishlist'],['special','Special Dates'],['letters','Letters & Keepsakes']];
const photosRow=ref=>{const p=linked(ref).filter(p=>!hiddenPhoto(p.id));return p.length?`<div class="gal">${p.map(x=>img(x.id)).join('')}</div>`:''};
const jref=id=>{const j=id&&find('journals',id);return j?btn('read','Journal: '+esc(j.title),`data-c="journals" data-id="${esc(j.id)}"`):''};
const add=(c,l)=>btn('new',l,`data-c="${c}"`,'primary');
function love(sub){sub=LOVE.some(x=>x[0]===sub)?sub:'story';let body='';
 if(sub==='story'){const inc=byDate('journals').filter(j=>j.includeInMyLove);
  body=`<div class="card">${img(S.settings.coverId)}<h2>${esc(S.settings.p1)} &amp; ${esc(S.settings.p2)}</h2><div>${btn('cover','Change cover photo')}</div></div>${counter()}<h2>From the journal</h2>${inc.length?`<div class="grid">${inc.map(x=>card('journals',x)).join('')}</div>`:empty('Entries marked “Include in My Love” appear here.')}`}
 if(sub==='timeline')body=add('milestones','Add milestone')+(S.milestones.length?byDate('milestones',1).map(m=>`<article class="card"><p class="meta">${fmt(m.date)}${m.location?' · '+esc(m.location):''}</p><h3>${esc(m.title)}</h3><p class="body">${esc(m.description)}</p>${photosRow('milestone:'+m.id)}<div>${jref(m.journalId)}</div>${acts('milestones',m)}</article>`).join(''):empty('Add the first moment of your story.'));
 if(sub==='dates')body=add('dates','Log a date')+`<p>${S.dates.length} ${S.dates.length===1?'date':'dates'} logged</p>`+(S.dates.length?byDate('dates').map(d=>`<article class="card"><p class="meta">${fmt(d.date)}${d.location?' · '+esc(d.location):''}</p><h3>${esc(d.title)}</h3><p class="meta">${esc(d.activities)}</p><p class="body">${esc(d.story)}</p>${photosRow('date:'+d.id)}<div>${jref(d.journalId)}</div>${acts('dates',d)}</article>`).join(''):empty('No dates logged yet.'));
 if(sub==='places')body=add('places','Add a place')+(S.places.length?`<div class="grid">${S.places.map(p=>`<article class="card">${img(p.coverId)}<span class="tag">${esc(p.status)}</span><h3>${esc(p.name)}</h3><p class="meta">${esc(p.location)}${p.plannedOn?' · '+fmt(p.plannedOn):''}${p.budget?' · Rp '+Number(p.budget).toLocaleString('id-ID'):''}</p><p class="body">${esc(p.notes)}</p>${acts('places',p)}</article>`).join('')}</div>`:empty('Where would you like to go together?'));
 if(sub==='wishlist'){const row=w=>`<div class="card"><label class="check"><input type="checkbox" data-wish="${esc(w.id)}" ${w.status==='Completed'?'checked':''}>${esc(w.title)}</label><p class="meta">${esc(w.status)}${w.category?' · '+esc(w.category):''}${w.completedAt?' · '+fmt(w.completedAt):''}</p>${acts('wishes',w)}</div>`,a=S.wishes.filter(w=>w.status!=='Completed'),b=S.wishes.filter(w=>w.status==='Completed');
  body=add('wishes','Add a wish')+(a.length?a.map(row).join(''):empty('Nothing waiting on the list.'))+`<h2>Completed memories</h2>`+(b.length?b.map(row).join(''):empty('Finished wishes rest here.'))}
 if(sub==='special')body=add('specials','Add a date')+`<div class="grid">${specials().map(spCard).join('')}</div>`;
 if(sub==='letters')body=add('letters','Write a letter')+(S.letters.length?`<div class="grid">${byDate('letters').map(x=>card('letters',x)).join('')}</div>`:empty('No letters yet.'));
 return head('My Love','Our little universe')+`<div class="chips">${LOVE.map(([k,l])=>`<a class="btn small chip" href="#love-${k}" aria-pressed="${k===sub}">${l}</a>`).join('')}</div>`+body}

function stories(){return head('My Stories','Once upon a day',add('stories','New story'))+(S.stories.length?`<div class="grid">${byDate('stories').map(x=>card('stories',x)).join('')}</div>`:empty('A story is waiting to be told.'))}
function gallery(){const L=[...S.photos].filter(p=>!ui.gcat||p.category===ui.gcat).sort((a,b)=>String(b.takenAt).localeCompare(a.takenAt));
 return head('Memory Gallery','Moments kept',btn('upload','Add photo','','primary'))+`<div class="chips">${['',...GCATS].map(c=>`<button class="btn small" data-a="gcat" data-id="${esc(c)}" aria-pressed="${ui.gcat===c}">${c||'All'}</button>`).join('')}</div>`+
 (L.length?`<div class="gal">${L.map(p=>hiddenPhoto(p.id)?'<div class="locked">Locked photo</div>':`<button data-a="photo" data-id="${esc(p.id)}">${img(p.id)}<span class="meta">${esc(p.caption)}</span></button>`).join('')}</div>`:empty('Your photos will gather here.'))}

const targets=()=>[...['journals','stories','letters'].flatMap(c=>S[c].map(x=>[(c==='journals'?'journal':c==='letters'?'letter':'story')+':'+x.id,`${TYPES[c].one}: ${x.title}`])),...S.dates.map(x=>['date:'+x.id,'date: '+x.title]),...S.milestones.map(x=>['milestone:'+x.id,'milestone: '+x.title])];
/* journals/stories/letters photo links use collection names so locking can find them */
const refs=()=>targets().map(([r,t])=>[r.replace(/^journal:/,'journals:').replace(/^letter:/,'letters:').replace(/^story:/,'stories:'),t]);
const PF=()=>[['caption','Caption','text'],['takenAt','Date','date'],['category','Category','select',GCATS],['links','Linked to','multi',refs()]];
function addPhoto(){const l=form('Add photo',PF(),{takenAt:jkt(),category:ui.gcat||GCATS[0]},async(d,l)=>{const f=$('#file',l).files[0];if(!f){toast('Choose a photo first.');return false}await upload(f,d)},{top:'<label>Photo<input type="file" id="file" accept="image/*"></label><img id="prevw" class="cover" alt="Preview" hidden>'});
 $('#file',l).onchange=e=>{const f=e.target.files[0],i=$('#prevw',l);if(f){i.src=URL.createObjectURL(f);i.hidden=false}}}
function lightbox(id){const p=find('photos',id),names=Object.fromEntries(refs());
 const l=layer(`<img src="${esc(src(p))}" alt="${esc(p.caption||'Photo')}"><p>${esc(p.caption)}</p><p class="meta">${fmt(p.takenAt)} · ${esc(p.category)}</p>${(p.links||[]).filter(r=>names[r]).map(r=>`<p class="meta">Linked ${esc(names[r])}</p>`).join('')}<div class="row">${btn('pe','Edit')}${btn('pd','Delete')}</div>`,'Photo');
 $('[data-a=pe]',l).onclick=()=>{l.shut();form('Edit photo',PF(),p,d=>put('photos',{...p,...d}))};
 $('[data-a=pd]',l).onclick=async()=>{if(!await confirmBox('Delete this photo? It will disappear from every entry that uses it.'))return;l.shut();await del('photos',id);try{await assets?.delete(p.assetId)}catch(e){console.error(e)}toast('Deleted')}}

/* ---------- search, settings, backup ---------- */
function search(){const l=layer('<input type="search" aria-label="Search everything" placeholder="Title, date, place or tag"><div id="res" class="stack"></div>','Search');const i=$('input',l);i.focus();
 i.oninput=()=>{const q=i.value.trim().toLowerCase();const out=[];if(q)for(const c of COLLS.filter(c=>c!=='photos'))for(const x of S[c]){const d=x.experienceDate||x.letterDate||x.storyDate||x.date||x.plannedOn||'';
  if([x.title,x.name,x.location,x.mood,x.category,x.genre,x.collection,x.status,d,fmt(d)].join(' ').toLowerCase().includes(q))out.push(`<button class="btn" style="text-align:left;border-radius:14px" data-c="${c}" data-id="${esc(x.id)}">${esc(x.title||x.name)}<br><span class="meta">${TYPES[c]?.one||SIMPLE[c].one}${d?' · '+fmt(d):''}</span></button>`)}
  $('#res',l).innerHTML=out.slice(0,40).join('')||(q?'<p class="meta">Nothing found.</p>':'')};
 $('#res',l).onclick=e=>{const b=e.target.closest('[data-c]');if(!b)return;l.shut();const{c,id}=b.dataset;TYPES[c]?read(c,id):editSimple(c,id)}}
function settings(){const F=[['p1','Partner 1','text'],['b1','Birthdate 1','date'],['p2','Partner 2','text'],['b2','Birthdate 2','date'],['anniv','Anniversary','date']];
 const l=form('Settings',F,S.settings,d=>saveSettings(Object.fromEntries(Object.entries(d).filter(x=>x[1]))),{bottom:`<div class="card"><h3>Master PIN</h3>${S.settings.pin?'<label>Current PIN<input type="password" id="old" autocomplete="off"></label>':''}<label>New PIN (at least 6 characters)<input type="password" id="new" autocomplete="new-password"></label><div>${btn('chg',S.settings.pin?'Change PIN':'Set PIN','type="button"')}</div><p class="meta">A forgotten PIN cannot be recovered.</p></div>
 <div class="card"><h3>Backup</h3><p class="meta">The backup holds text and settings. Photo files stay in this app and are not inside it. Locked entries stay encrypted.</p><div>${btn('exp','Export backup','type="button"')}</div><label>Restore from a backup file<input type="file" id="imp" accept=".json,application/json"></label></div>`});
 $('[data-a=chg]',l).onclick=async e=>{const n=$('#new',l).value,o=$('#old',l)?.value;if(n.length<6)return toast('Use at least 6 characters.');if(S.settings.pin&&!await checkMaster(o))return toast('Current PIN does not match.');e.target.disabled=true;
  try{const jobs=[];for(const c of ['journals','stories','letters'])for(const x of S[c])if(x.locked&&!x.own){const data=await unseal(o,x.enc);jobs.push([c,{...x,enc:await seal(n,data)},data])}
   for(const[c,x,data]of jobs){await put(c,x);if(open.has(c+':'+x.id))open.set(c+':'+x.id,{data,pin:n})}
   await saveSettings({pin:await pinHash(n)});l.shut();toast('Master PIN saved')}catch(x){console.error(x);toast('Could not change the PIN. An entry may use an older PIN.');e.target.disabled=false}};
 $('[data-a=exp]',l).onclick=()=>saveFile(`little-memories-${jkt()}.json`,JSON.stringify({app:'little-memories',version:1,settings:S.settings,data:Object.fromEntries(COLLS.map(c=>[c,S[c]]))},null,1));
 $('#imp',l).onchange=async e=>{let b;try{b=JSON.parse(await e.target.files[0].text());const ok=b.app==='little-memories'&&b.version===1&&b.settings&&COLLS.every(c=>Array.isArray(b.data?.[c])&&b.data[c].every(x=>x&&typeof x.id==='string'&&/^[\w-]+$/.test(x.id)));if(!ok)throw 0}catch{return toast('That file is not a Little Memories backup.')}
  const n=COLLS.reduce((a,c)=>a+b.data[c].length,0);if(!await confirmBox(`Restore ${n} items and settings? Items with the same id are replaced. Others are kept.`,'Restore'))return;
  try{for(const c of COLLS)for(const x of b.data[c])await put(c,x);await saveSettings(b.settings);l.shut();toast('Restored')}catch{toast('Restore stopped partway. Run it again.')}}}

/* ---------- router & events ---------- */
const TABS=[['home','Home'],['journal','My Journal','Journal'],['love','My Love'],['stories','My Stories','Stories'],['gallery','Memory Gallery','Gallery']];
function render(){const[tab,sub]=(location.hash.slice(1)||'home').split('-');const t=TABS.some(x=>x[0]===tab)?tab:'home',small=matchMedia('(max-width:760px)').matches;
 $('nav.main').innerHTML=TABS.map(([k,l,s])=>`<a href="#${k}" ${k===t?'aria-current="page"':''}>${small&&s?s:l}</a>`).join('');
 if(!ready)return;$('main').innerHTML=`<div class="stack">${notice?`<p class="card soft">${notice}</p>`:''}${({home,journal,love:()=>love(sub),stories,gallery})[t]()}</div>`}
document.addEventListener('click',async e=>{const b=e.target.closest('[data-a]');if(!b||!ready)return;const{a,id,c}=b.dataset;
 if(a==='new')TYPES[c]?edit(c):editSimple(c);
 else if(a==='edit')TYPES[c]?edit(c,id):editSimple(c,id);
 else if(a==='read')read(c,id);else if(a==='unlock')unlock(c,id);
 else if(a==='relock'){open.delete(c+':'+id);render()}
 else if(a==='del')remove(c,id);
 else if(a==='pin'){const x=find(c,id);put(c,{...x,isPinned:!x.isPinned})}
 else if(a==='jview'){ui.jview=id;render()}
 else if(a==='day'){ui.day=ui.day===id?'':id;render()}
 else if(a==='month'){const[y,m]=(ui.month||jkt().slice(0,7)).split('-').map(Number);ui.month=new Date(Date.UTC(y,m-1+ +id,1)).toISOString().slice(0,7);ui.day='';render()}
 else if(a==='gcat'){ui.gcat=id;render()}
 else if(a==='photo')lightbox(id);else if(a==='upload')addPhoto();
 else if(a==='thought')form('A little thought',[['thought','Your note','area']],S.settings,d=>saveSettings(d));
 else if(a==='cover')form('Cover photo',[['coverId','Photo','photo']],S.settings,d=>saveSettings(d));
 else if(a==='search')search();else if(a==='settings')settings()});
document.addEventListener('input',e=>{if(e.target.id==='q'){ui.q=e.target.value;$('#arch').innerHTML=archive()}});
document.addEventListener('change',e=>{const t=e.target;if(t.id==='fmood'){ui.mood=t.value;$('#arch').innerHTML=archive()}if(t.id==='fcat'){ui.cat=t.value;$('#arch').innerHTML=archive()}
 if(t.dataset.wish){const w=find('wishes',t.dataset.wish);put('wishes',{...w,status:t.checked?'Completed':'To Do',completedAt:t.checked?jkt():''})}});
document.addEventListener('keydown',e=>{if(e.key==='Escape')$$('.layer').pop()?.shut()});
addEventListener('hashchange',()=>{render();scrollTo(0,0)});
render();

/* ---------- boot ---------- */
(async()=>{
 try{await backend.init()}catch(e){console.error(e);$('main').innerHTML='<div class="empty">Your diary could not be loaded. Check the Supabase settings and reload.</div>';return}
 ({db,assets,downloads}=backend);
 const waiting=new Set(['meta',...COLLS]);
 const got=k=>{waiting.delete(k);if(!waiting.size){ready=true;clearTimeout(slow);notice=backend.notice||'';render()}};
 const slow=setTimeout(()=>{if(!ready)$('main').innerHTML='<div class="empty">Your diary cannot be reached yet. Check your connection; it will appear when it connects.</div>'},10000);
 const bad=()=>{clearTimeout(slow);$('main').innerHTML='<div class="empty">Your diary could not be loaded. Reload the page to try again.</div>'};
 db.doc('meta/settings').onSnapshot(s=>{if(s.exists)S.settings={...DEF,...s.data()};got('meta')},bad);
 COLLS.forEach(c=>db.collection(c).onSnapshot(q=>{S[c]=q.docs.map(d=>({...d.data(),id:d.id}));got(c)},bad));
})();
}
