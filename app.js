/* Flota – interfata */
(function(){
'use strict';
const F=window.F, S=F.state, DB=F.DB, esc=F.esc;
const $=(s,r)=>(r||document).querySelector(s), $$=(s,r)=>Array.from((r||document).querySelectorAll(s));
const app=$('#app'), modalEl=$('#modal');
const ui={ view:'flota', proj:'', q:'', loginUser:null, users:[], setup:true, kmVehicle:'', hidden:{}, dirty:false, drawn:'' };
const ROLE={admin:'Administrator', operator:'Operator', viewer:'Vizualizare'};
const COLORS=['#0b6bcb','#d1432b','#12804a','#8e44ad','#c77700','#00838f','#c2185b','#5d4037','#3949ab','#558b2f','#ad1457','#00695c'];
const TILE='https://tile.openstreetmap.org/{z}/{x}/{y}.png', ATTR='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
const sk=s=>s.name+'|'+(s.county||'');
const byName=(a,b)=>a.name.localeCompare(b.name,'ro');
const locOf=l=>(l&&l.lat!=null)?{name:l.name, county:l.county||'', lat:l.lat, lng:l.lng}:null;
const empById=id=>id?S.emps.find(e=>e.id===id):null;
const locTxt=l=>l?l.name+(l.county?' ('+l.county+')':''):'';
// ruta nu mai corespunde cu localitatile din lista de angajati (sofer = punct de plecare, pasageri = opriri)
function routeStale(v){ const st=(v.stops||[]).find(s=>s.start), dl=locOf((empById(v.driverEmpId)||{}).loc);
  if(dl && (!st || sk(st)!==sk(dl))) return true;
  return (v.passengers||[]).some(p=>{ const l=locOf((empById(p.empId)||{}).loc); return l && p.stop!==sk(l); }); }
let ed=null, fleetMap=null, setMap=null, toastT=null;
const kill=m=>{ try{ m.stop(); m.off(); m.remove(); }catch(e){} };
const NA={animate:false};

function toast(msg,bad){ let t=$('.toast'); if(!t){ t=document.createElement('div'); document.body.appendChild(t); }
  t.className='toast'+(bad?' bad':''); t.textContent=msg; clearTimeout(toastT); toastT=setTimeout(()=>t.remove(), bad?6000:Math.max(2600, Math.min(10000, String(msg).length*60))); }
const fail=e=>{ console.error(e); toast((e&&e.code==='permission-denied')?'Nu ai drept pentru această operațiune.':('Eroare: '+((e&&e.message)||e)), true); };
F.onError=e=>toast((e&&e.code==='permission-denied')?'Acces refuzat la date (verifică regulile Firestore și drepturile utilizatorului).':('Eroare la citirea datelor: '+((e&&e.message)||e)), true);

/* ================= pornire si autentificare ================= */
async function boot(){
  try{ await DB.start(); }
  catch(e){ app.innerHTML='<div class="login"><h2>Aplicația nu poate porni</h2><p>Conexiunea la Firebase a eșuat. Verifică <code>config.js</code>, că autentificarea <b>Anonymous</b> este activată și că domeniul este autorizat.</p><p class="err">'+esc((e&&e.message)||e)+'</p></div>'; return; }
  let u=null; try{ u=await DB.resume(); }catch(e){}
  if(u) enter(u); else showLogin();
}
async function showLogin(){
  try{ ui.setup=await DB.isSetUp(); ui.users=ui.setup ? (await DB.listUsers()).filter(u=>u.active).sort(byName) : []; }
  catch(e){ ui.users=[]; fail(e); }
  ui.loginUser=null; renderLogin();
}
function renderLogin(msg){
  const demo=F.mode==='demo';
  if(!ui.setup){
    app.innerHTML=`<div class="login"><div class="brand dark" role="img" aria-label="DSV Fleet"><span class="lg"></span><span class="fl">Fleet</span></div><h2>Prima pornire</h2><p class="small">Creează contul de administrator. El va adăuga apoi ceilalți utilizatori.</p>
      <div class="fld"><label>Nume</label><input type="text" id="bName" autocomplete="off"></div>
      <div class="fld"><label>PIN (4–6 cifre)</label><input type="password" id="bPin" class="pin" inputmode="numeric" maxlength="6" autocomplete="off"></div>
      <div class="fld"><label>Repetă PIN</label><input type="password" id="bPin2" class="pin" inputmode="numeric" maxlength="6" autocomplete="off"></div>
      <button class="btn pri" data-act="bootstrap" style="width:100%">Creează administratorul</button><div class="err">${esc(msg||'')}</div></div>`;
    return;
  }
  app.innerHTML=`<div class="login"><div class="brand dark" role="img" aria-label="DSV Fleet"><span class="lg"></span><span class="fl">Fleet</span></div><p class="small">Alege-ți numele și introdu PIN-ul.</p>
    ${demo?'<div class="hint"><b>Mod demo</b> – date de probă, păstrate doar în acest browser. PIN-uri: Administrator 1234 · Operator LCW 1111 · Vizualizare 2222.</div>':''}
    <div class="ulist">${ui.users.map(u=>`<button data-act="pickUser" data-id="${esc(u.id)}" class="${ui.loginUser===u.id?'on':''}"><span>${esc(u.name)}</span><span class="small">${ROLE[u.role]||''}</span></button>`).join('')||'<div class="small">Nu există utilizatori activi.</div>'}</div>
    ${ui.loginUser?`<div class="fld"><label>PIN</label><input type="password" id="pin" class="pin" inputmode="numeric" maxlength="6" autocomplete="off"></div>
    <button class="btn pri" data-act="login" style="width:100%">Intră</button>`:''}<div class="err">${esc(msg||'')}</div></div>`;
  const p=$('#pin'); if(p){ p.focus(); p.addEventListener('keydown',e=>{ if(e.key==='Enter') act.login(); }); }
}
function enter(u){ S.user=u; S.settings=null; ui.view='flota'; ui.proj=''; ui.dirty=false; app.innerHTML='<div class="empty">Se încarcă datele…</div>'; DB.watch(); }
async function logout(){ closeModal(); try{ await DB.logout(); }catch(e){} S.user=null; S.vehicles=[]; S.logs=[]; showLogin(); }
F.onKick=()=>{ toast('Contul a fost dezactivat.',true); logout(); };
/* mai multe schimbari sosite una dupa alta (la pornire vine cate una pentru fiecare proiect) se deseneaza o singura data */
let onDataT=0;
F.onData=()=>{ if(!S.user || !S.settings || onDataT) return; onDataT=setTimeout(()=>{ onDataT=0; if(!S.user || !S.settings) return; migratePeople(); conflictCheck(); if(ui.dirty && ui.drawn===ui.view) return; keepView(render); },0); };
/* cand vin date noi (salveaza altcineva sau tu), pagina se redeseneaza fara sa piarda locul: derularea, caseta in care scriai, pozitia hartii */
function keepView(draw){
  const v=$('#view'), view=ui.view; if(!v){ draw(); return; }
  const sc=v.scrollTop, sl=v.scrollLeft, as=app.scrollTop, pans=$$('.scroll',v).map(p=>[p.id||'', p.scrollTop, p.scrollLeft]), a=document.activeElement, fid=(a && a.id && v.contains(a))?a.id:'', typed=(fid && a.tagName==='INPUT' && /^(text|search|number)$/.test(a.type))?a.value:null;
  let sel=null; if(fid){ try{ sel=[a.selectionStart, a.selectionEnd]; }catch(e){} }
  ui.mapKeep=(fleetMap && view==='harta')?{c:fleetMap.getCenter(), z:fleetMap.getZoom()}:null;
  try{ draw(); } finally { ui.mapKeep=null; }
  const w=$('#view'); if(!w || ui.view!==view) return;
  w.scrollTop=sc; w.scrollLeft=sl; app.scrollTop=as; const np=$$('.scroll',w); pans.forEach((p,i)=>{ const el=(p[0] && document.getElementById(p[0])) || np[i]; if(el){ el.scrollTop=p[1]; el.scrollLeft=p[2]; } });
  if(fid){ const el=document.getElementById(fid); if(el && el!==document.activeElement && !modalEl.firstChild){ if(typed!=null && el.value!==typed){ el.value=typed; el.dispatchEvent(new Event('input',{bubbles:true})); } el.focus({preventScroll:true}); if(sel && sel[0]!=null){ try{ el.setSelectionRange(sel[0], sel[1]); }catch(e){} } } }
}
/* ---------- avertisment: fereastra deschisa a fost modificata intre timp de altcineva ---------- */
/* amprenta unui document: aceeasi pentru acelasi continut, oricare ar fi ordinea campurilor; fara campurile de serviciu */
const sig=o=>o==null?'':JSON.stringify(o,(k,v)=>(v && typeof v==='object' && !Array.isArray(v))?Object.keys(v).sort().reduce((a,x)=>{ if(x!=='updatedAt' && x!=='updatedBy' && v[x]!==undefined && v[x]!==null && v[x]!=='') a[x]=v[x]; return a; },{}):v);
const CARF=['plate','project','model','seats','itp','note','cons','driver','driverEmpId','rent','rentFrom','rentTo','rentFirm','replaces','out','outNote'];
const carSig=id=>{ const c=S.cars.find(x=>x.id===id); if(!c) return ''; const o={}; CARF.forEach(f=>{ o[f]=c[f]; }); if(F.isAdmin()) o.k=F.costOf(id)||null; return sig(o); };
const whoTxt=x=>{ const d=x&&x.updatedAt?new Date(x.updatedAt):null, hm=d?String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0'):''; return (x&&x.updatedBy?x.updatedBy:'Altcineva')+(d?' (la '+(F.iso(d)===F.today()?'':F.fmtDate(F.iso(d))+', ')+hm+')':''); };
/* ce fereastra de modificare este deschisa si daca documentul ei s-a schimbat de cand a fost deschisa */
function conflictState(){
  if(ed && !ed.isNew && !ed.ro){ const cur=S.vehicles.find(o=>o.id===ed.v.id); return {box:'#edWarn', kind:'ruta', gone:!cur, changed:!!cur && sig(cur)!==ed.base, cur, busy:ed.saving, re:'edReload'}; }
  const cm=$('#cWarn',modalEl); if(cm && ui.carBase){ const id=ui.carBase.id, cur=S.cars.find(c=>c.id===id); return {box:'#cWarn', kind:'mașina', gone:!cur, changed:!!cur && carSig(id)!==ui.carBase.sig, cur, busy:ui.carBase.saving, re:'carReload'}; }
  const em=$('#eWarn',modalEl); if(em && ui.empBase){ const cur=empById(ui.empBase.id); return {box:'#eWarn', kind:'angajatul', gone:!cur, changed:!!cur && sig(cur)!==ui.empBase.sig, cur, busy:ui.empBase.saving, re:'empReload'}; }
  return null; }
function conflictCheck(){ const st=conflictState(); if(!st || st.busy) return; const el=$(st.box, modalEl); if(!el) return;
  el.innerHTML=st.gone?`<div class="note warn"><b>${st.kind==='ruta'?'Ruta a fost ștearsă':st.kind==='mașina'?'Mașina a fost ștearsă':'Angajatul a fost șters'} între timp de altcineva.</b> Dacă salvezi, ${st.kind==='angajatul'?'îl':'o'} adaugi din nou.</div>`
    :(st.changed?`<div class="note warn"><b>${esc(whoTxt(st.cur))} a modificat ${st.kind} cât aveai fereastra deschisă.</b> Dacă salvezi acum, modificările sale se pierd. <button class="btn sm" data-act="${st.re}">Reîncarcă datele noi</button></div>`:''); }
/* la salvare: intreaba daca documentul s-a schimbat intre timp; false = nu salva */
function conflictOk(){ const st=conflictState(); if(!st || (!st.changed && !st.gone)) return true;
  return confirm(st.gone?(st.kind==='ruta'?'Ruta a fost ștearsă':st.kind==='mașina'?'Mașina a fost ștearsă':'Angajatul a fost șters')+' între timp de altcineva. Salvez oricum (se adaugă din nou)?'
    :whoTxt(st.cur)+' a modificat '+st.kind+' cât aveai fereastra deschisă.\n\nOK = salvez ce am eu pe ecran; modificările sale se pierd.\nRenunță = nu salvez; pot apăsa „Reîncarcă datele noi” în fereastră.'); }
/* ---------- tabele late: antetul rămâne sus la derulare, iar bara de derulare laterală rămâne la vedere în josul ecranului ---------- */
let hb=null, hbFor=null, hbLock=false, ftQ=false;
function fitTables(){
  const view=$('#view'); if(!hb){ hb=document.createElement('div'); hb.className='hbar'; hb.innerHTML='<div></div>'; document.body.appendChild(hb); hb.addEventListener('scroll',()=>{ if(!hbLock && hbFor) hbFor.scrollLeft=hb.scrollLeft; }); }
  if(!view || modalEl.firstChild){ hb.style.display='none'; hbFor=null; return; }
  const vr=view.getBoundingClientRect(), ar=app.getBoundingClientRect(), top=Math.max(vr.top, ar.top, 0), bottom=Math.min(vr.bottom, ar.bottom, window.innerHeight); let cand=null;
  $$('.panel.scroll', view).forEach(p=>{ const t=p.querySelector('table'), th=t&&t.tHead; if(!th) return; const r=p.getBoundingClientRect(), hh=th.offsetHeight, off=Math.round(top-r.top), y=(off>0 && off<r.height-hh-30)?off:0;
    if((th._y||0)!==y){ th._y=y; th.style.transform=y?'translateY('+y+'px)':''; th.classList.toggle('stuck',!!y); }
    if(!cand && p.scrollWidth>p.clientWidth+1 && r.top<bottom-70 && r.bottom>bottom+2) cand=p; });
  if(cand){ const r=cand.getBoundingClientRect(); hb.style.display='block'; hb.style.left=r.left+'px'; hb.style.width=r.width+'px'; hb.style.top=(bottom-17)+'px'; hb.firstChild.style.width=cand.scrollWidth+'px'; hbFor=cand; hbLock=true; hb.scrollLeft=cand.scrollLeft; hbLock=false; }
  else { hb.style.display='none'; hbFor=null; }
}
const fitSoon=()=>{ if(ftQ) return; ftQ=true; requestAnimationFrame(()=>{ ftQ=false; fitTables(); }); };
new MutationObserver(fitSoon).observe(app,{childList:true,subtree:true}); new MutationObserver(fitSoon).observe(modalEl,{childList:true}); app.addEventListener('scroll',fitSoon,true); window.addEventListener('resize',fitSoon);

/* ================= cadru ================= */
function render(){
  const tabs=[['flota','Flotă'],['harta','Hartă rute'],['km','Km și alimentări'],['masini','Mașini'],['angajati','Angajați']];
  if(F.isAdmin()) tabs.push(['costuri','Costuri'],['jurnal','Jurnal'],['users','Utilizatori'],['setari','Setări']);
  if(!tabs.some(t=>t[0]===ui.view)) ui.view='flota';
  const vis=F.visibleProjects(), u=S.user, lim=u.role!=='admin' && u.projects && u.projects.length;
  document.title=S.settings.title||'DSV Fleet';
  if(fleetMap){ kill(fleetMap); fleetMap=null; } if(setMap){ kill(setMap); setMap=null; }
  app.innerHTML=`<div class="frame"><div class="top"><h1>${esc((tabs.find(t=>t[0]===ui.view)||[])[1]||'')}</h1>
    <div class="brand" role="img" aria-label="DSV Fleet"><span class="lg"></span><span class="fl">Fleet</span></div></div>
    ${F.mode==='demo'?'<div class="demo"><b>Mod demo</b> – datele se păstrează doar în acest browser. Aplicația devine comună și online după completarea <code>config.js</code> (vezi SETUP.md).</div>':''}
    <div class="shell"><nav class="menu">
      <div class="tabs">${tabs.map(t=>`<button data-act="tab" data-v="${t[0]}" class="${ui.view===t[0]?'on':''}">${t[1]}</button>`).join('')}</div>
      <div class="who"><span><b>${esc(u.name)}</b><br>${ROLE[u.role]}${lim?' · '+esc(vis.join(', ')):''}</span><button class="btn" data-act="logout">Ieșire</button>${window.APP_VERSION?`<span class="small">Versiunea ${esc(window.APP_VERSION)}</span>`:''}</div>
    </nav><main id="view"></main></div></div>`;
  ({flota:viewFlota, harta:viewHarta, km:viewKm, masini:viewMasini, angajati:viewAngajati, costuri:viewCosturi, jurnal:viewJurnal, users:viewUsers, setari:viewSetari})[ui.view]();
  ui.drawn=ui.view;
}
/* filtrul de proiect: butoane cat incap pe un rand; peste PROJ_CHIPS proiecte, o lista derulanta */
const PROJ_CHIPS=8;
const projChips=()=>{ const vis=F.visibleProjects(); if(vis.length<2) return '';
  if(vis.length>PROJ_CHIPS) return `<select id="projSel" class="projsel${ui.proj?' on':''}" title="Arată doar un proiect"><option value="">Toate proiectele (${vis.length})</option>${vis.slice().sort((a,b)=>a.localeCompare(b,'ro',{sensitivity:'base'})).map(p=>`<option value="${esc(p)}" ${ui.proj===p?'selected':''}>${esc(p)}</option>`).join('')}</select>`;
  return '<div class="chips">'+[['','Toate']].concat(vis.map(p=>[p,p])).map(p=>`<button class="chip ${ui.proj===p[0]?'on':''}" data-act="proj" data-p="${esc(p[0])}">${esc(p[1])}</button>`).join('')+'</div>'; };
const shown=()=>S.vehicles.filter(v=>!ui.proj || v.project===ui.proj).sort((a,b)=>a.project.localeCompare(b.project)||String(a.plate).localeCompare(String(b.plate)));

/* ================= Flota ================= */
/* optiunile de program pentru filtre: turele, programele fixe si orice alt program intalnit in lista data */
function progBase(day){ const sc=ui.proj?[ui.proj]:F.shiftScopes().filter(p=>!p || F.visibleProjects().includes(p)), rot=[], fix={}; let any=false;
  sc.forEach(p=>{ const c=F.shiftCfg(p); if(c.rot.length) any=true; c.rot.forEach((x,t)=>{ const h=F.progInfo('Tura '+F.teamLetter(t),day,p).hours; (rot[t]=rot[t]||[]).indexOf(h)<0 && rot[t].push(h); }); c.fix.forEach(x=>{ const k=F.fixKey(x.name), h=F.hrs(x.hours); fix[k]=fix[k]||{name:x.name, hs:[]}; if(fix[k].hs.indexOf(h)<0) fix[k].hs.push(h); }); });
  /* orele apar langa nume doar cand sunt aceleasi in toate programele afisate */
  return rot.map((hs,t)=>[F.teamLetter(t), 'Tura '+F.teamLetter(t)+(hs.length===1?' · '+hs[0]:'')]).concat(any?[['T?', 'Ture – fără tura aleasă']]:[], Object.keys(fix).map(k=>[k, fix[k].name+(fix[k].hs.length===1?' · '+fix[k].hs[0]:'')])); }
function progOpts(day, infos){ const out=progBase(day);
  const other={}; infos.forEach(i=>{ if(i.name && !i.kind) other[i.key]=i.name; }); Object.keys(other).sort().forEach(k=>out.push([k, other[k]])); return out; }
function progSelect(id, cur, opts, tip){ const o=(v,t)=>`<option value="${esc(v)}" ${v===cur?'selected':''}>${esc(t)}</option>`;
  return `<select id="${id}" style="width:auto" title="${esc(tip)}">${o('','Toate programele')}${opts.map(p=>o(p[0],p[1])).join('')}${o('-','Fără program')}</select>`; }
/* ---------- „De facut”: tot ce cere atentie, adunat intr-un loc; fiecare rand duce la pagina si filtrul potrivit ---------- */
const BK_DAYS=30;
function todoItems(){ const out=[], add=(k,n,cls,t,sub)=>{ if(n>0) out.push({k,n,cls,t,s:sub}); }, vs=S.vehicles, cars=S.cars.filter(F.carActive), adm=F.isAdmin();
  const itp=cars.filter(c=>!F.isRent(c)).map(c=>F.itpBadge(c.itp)).filter(b=>b.cls!=='b-ok'); add('itp', itp.length, itp.some(b=>b.cls==='b-bad')?'bad':'warn', 'ITP de urmărit', 'lipsă, expirat sau sub 30 de zile');
  const ci=vs.filter(v=>carIssue(v)); add('car', ci.length, 'bad', ci.length===1?'Rută cu mașina de schimbat':'Rute cu mașina de schimbat', 'mașină scoasă din flotă, predată sau lipsă din registru');
  const ov=vs.filter(v=>F.seatsOf(v)>0 && F.freeSeats(v)<0); add('over', ov.length, 'bad', ov.length===1?'Mașină cu prea mulți oameni':'Mașini cu prea mulți oameni', 'mai mulți decât locurile mașinii');
  const rs=cars.filter(c=>F.rentState(c)==='activ' && F.daysTo(c.rentTo)<=F.RENT_WARN); add('rent', rs.length, 'warn', rs.length===1?'Închiriere care se termină':'Închirieri care se termină', 'în cel mult '+F.RENT_WARN+' zile');
  if(adm){ const ct=cars.filter(c=>!F.isRent(c)).map(c=>F.daysTo((F.costOf(c.id)||{}).to)).filter(d=>d!=null && d<=30); add('ctr', ct.length, ct.some(d=>d<0)?'bad':'warn', ct.length===1?'Contract care expiră':'Contracte care expiră', 'în cel mult 30 de zile sau deja expirate; după expirare rata nu mai intră în Costuri'); }
  const dst=vs.filter(v=>F.canEdit(v.project) && F.destStale(v)); add('dest', dst.length, 'warn', dst.length===1?'Rută cu destinația schimbată':'Rute cu destinația schimbată', 'destinația lor s-a schimbat în Setări; click ca să fie recalculate');
  const chk=vs.filter(v=>v.check); add('chk', chk.length, 'warn', chk.length===1?'Rută de verificat':'Rute de verificat', 'create sau schimbate de import');
  const stl=vs.filter(routeStale); add('stale', stl.length, 'warn', stl.length===1?'Rută de actualizat':'Rute de actualizat', 'localitatea unui angajat s-a schimbat');
  const km=vs.map(F.kmCheck).filter(c=>c && c.flag); add('km', km.length, 'warn', 'Km de bord diferiți de rută', 'peste '+F.num(F.kmTol())+'% sau citiri greșite');
  const ta=S.emps.filter(e=>F.progInfo(e.program,undefined,e.project).any); add('tur', ta.length, '', ta.length===1?'Angajat în ture, fără tura aleasă':'Angajați în ture, fără tura aleasă', 'aplicația nu știe în ce schimb sunt săptămâna aceasta');
  const fe=S.emps.filter(e=>!F.empCar(e.id)); add('emp', fe.length, '', fe.length===1?'Angajat fără mașină':'Angajați fără mașină', 'nu sunt pe nicio rută');
  if(adm && S.cars.length){ const pm=F.prevMonth(F.today().slice(0,7)); if(S.fuelLoaded && !F.closedOf(pm)) out.push({k:'close', n:'!', cls:'', t:'Luna '+ymTxt(pm)+' nu este închisă', s:'estimarea ei se mai schimbă când modifici rutele sau prețul'});
    const bk=S.settings.bk, age=(bk && bk.at)?Math.floor((Date.now()-bk.at)/86400000):null; if(age==null || age>BK_DAYS) out.push({k:'bk', n:'!', cls:age==null?'warn':'', t:'Copie de siguranță', s:age==null?'nu s-a descărcat încă niciuna':'ultima a fost acum '+age+' de zile'}); }
  return out; }
function todoHtml(){ const it=todoItems(); if(!it.length) return `<div class="todo ok" id="todo"><h3>De făcut <span class="small">– nimic acum: ITP-urile, rutele și angajații sunt la zi</span></h3></div>`;
  return `<div class="todo" id="todo"><h3 title="Click pe un rând ca să ajungi direct la el">De făcut</h3><div class="tl">${it.map(x=>`<button class="ti ${x.cls}" data-act="todo" data-k="${x.k}" title="Click: mergi direct la ${esc(x.t.charAt(0).toLowerCase()+x.t.slice(1))}"><b>${x.n}</b><span>${esc(x.t)}<small>${esc(x.s)}</small></span></button>`).join('')}</div></div>`; }
function viewFlota(){
  const list=shown(), po=progOpts(wkDay(), list.map(v=>F.vehProg(v,wkDay()))); if(ui.fprog && ui.fprog!=='-' && !po.some(p=>p[0]===ui.fprog)) ui.fprog='';
  const pas=list.reduce((s,v)=>s+(v.passengers||[]).length,0), free=list.reduce((s,v)=>s+Math.max(0,F.freeSeats(v)),0);
  const itp=list.filter(v=>F.itpStatus(v).cls!=='b-ok').length, km=list.reduce((s,v)=>s+F.kmYear(v),0), kc=list.map(F.kmCheck).filter(Boolean), nKm=kc.filter(c=>c.flag).length, nChk=shown().filter(v=>v.check).length;
  const nSt=list.filter(routeStale).length, nCar=list.filter(v=>carIssue(v)).length, nOv=list.filter(v=>F.seatsOf(v)>0 && F.freeSeats(v)<0).length, fchip=(on,act,n,t,tip)=>(n||on)?`<button class="chip ${on?'on':''}" data-act="${act}" title="${esc(tip)}">${t} (${n})</button>`:'';
  $('#view').innerHTML=`
    ${todoHtml()}
    <div class="cards">
      <div class="card"><div class="k">Mașini</div><div class="v">${list.length}</div></div>
      <div class="card"><div class="k">Pasageri transportați</div><div class="v">${pas}</div></div>
      <div class="card"><div class="k">Locuri libere</div><div class="v">${free}</div></div>
      <div class="card"><div class="k">ITP de urmărit</div><div class="v" style="color:${itp?'var(--bad)':'inherit'}">${itp}</div><div class="s">lipsă, expirat sau sub 30 de zile</div></div>
      <div class="card"><div class="k">Km estimați pe lună</div><div class="v">${F.num(km/12)}</div><div class="s">${F.num(km)} km/an</div></div>
      ${kc.length?`<div class="card"><div class="k">Km de bord diferiți de rută</div><div class="v" style="color:${nKm?'var(--bad)':'var(--ok)'}">${nKm}</div><div class="s">din ${kc.length} ${kc.length===1?'rută cu':'rute cu'} km de bord, prag ${F.num(F.kmTol())}%</div></div>`:''}
    </div>
    ${weekBar()}${respLine()}
    <div class="bar">${projChips()}${progSelect('fProg', ui.fprog||'', po, 'Arată doar mașinile cu programul ales (orele sunt cele din săptămâna afișată)')}${(nChk||ui.chkOnly)?`<button class="chip ${ui.chkOnly?'on':''}" data-act="chkOnly" title="Rute create sau schimbate de importul de angajați, care așteaptă să le deschizi și să le salvezi">De verificat (${nChk})</button>`:''}${(nKm||ui.kmOnly)?`<button class="chip ${ui.kmOnly?'on':''}" data-act="kmOnly" title="Arată doar rutele la care km de bord diferă de rută cu peste ${F.num(F.kmTol())}%">Km diferiți de rută (${nKm})</button>`:''}${fchip(ui.staleOnly,'staleOnly',nSt,'De actualizat','Rute la care localitatea unui angajat s-a schimbat în lista de angajați')}${fchip(ui.carOnly,'carOnly',nCar,'Mașină de schimbat','Rute cu o mașină scoasă din flotă, predată sau lipsă din registru')}${fchip(ui.overOnly,'overOnly',nOv,'Locuri depășite','Mașini cu mai mulți oameni decât locuri')}<input type="search" id="q" class="grow" placeholder="Caută după număr, șofer, pasager, localitate sau program…" value="${esc(ui.q)}">
      <button class="btn" data-act="csvFlota">Export Excel (CSV)</button>
      ${F.canEditAny()?'<button class="btn pri" data-act="newVehicle">+ Mașină pe rută</button>':''}</div>
    <div class="panel scroll" id="ftable"></div>`;
  $('#q').addEventListener('input',e=>{ ui.q=e.target.value; fleetTable(); });
  $('#fProg').addEventListener('change',e=>{ ui.fprog=e.target.value; fleetTable(); });
  fleetTable();
}
const wkDay=()=>F.addDays(F.today(), 7*(ui.wk||0));
function weekBar(){ const d=wkDay(), m=F.monday(d), wp=ui.proj||'', c=F.shiftCfg(wp), o=ui.wk||0, dm=x=>x.slice(8,10)+'.'+x.slice(5,7), own=F.shiftScopes().filter(p=>p && F.visibleProjects().includes(p));
  return `<div class="wkbar"><button class="btn sm" data-act="wk" data-d="-1" title="Săptămâna dinainte">‹</button><span class="wkt"><b>Săptămâna ${F.weekNo(d)}</b> · ${dm(m)} – ${dm(F.addDays(m,6))} ${o===0?'<span class="badge b-ok">aceasta</span>':(o===1?'<span class="badge b-warn">viitoare</span>':(o===-1?'<span class="badge b-pr">trecută</span>':''))}</span><button class="btn sm" data-act="wk" data-d="1" title="Săptămâna următoare">›</button>${o?'<button class="btn sm" data-act="wk" data-d="0">Înapoi la săptămâna aceasta</button>':''}
    <span class="grow"></span>${(wp && c.own)?`<span class="small">programul proiectului ${esc(wp)}:</span>`:((!wp && own.length)?`<span class="small" title="Au program propriu: ${esc(own.join(', '))}. Alege proiectul ca să-i vezi turele.">program implicit (${own.length} ${own.length===1?'proiect are':'proiecte au'} altul):</span>`:'')}${c.rot.map((x,t)=>{ const i=F.shiftPos(t,d,wp); return `<span>Tura ${F.teamLetter(t)} <span class="badge b-s${i%4+1}" title="${esc(c.rot[i].name)}">${esc(F.hrs(c.rot[i].hours))}</span></span>`; }).join('')}${c.fix.map(x=>`<span>${esc(x.name)} <span class="badge b-pr">${esc(F.hrs(x.hours))}</span></span>`).join('')}</div>`; }
function progHtml(i){ if(!i||!i.name) return '<span class="small">—</span>';
  if(i.any) return `<b>${esc(i.name)}</b> <span class="badge b-warn" title="Lucrează în ture, dar nu este aleasă tura (A, B…): aplicația nu știe în ce schimb este săptămâna aceasta">${String(i.hours).split(' / ').map(esc).join('<br>')}</span>`;
  if(i.kind) return `<b>${esc(i.name)}</b> <span class="badge ${i.kind==='F'?'b-pr':'b-s'+((i.shift-1)%4+1)}" title="${esc(i.shiftName||'')}">${esc(i.hours)}</span>`;
  return esc(i.name)+(i.fixed?' <span class="badge b-warn" title="Ore de tură scrise fix: nu se schimbă de la o săptămână la alta. Alege o tură (Tura A, Tura B…) ca programul să se rotească singur. Dacă lucrează mereu la aceste ore, scrie „fix” după ele (06:30-15:00 fix).">nu se rotește</span>':''); }
const diffBadge=i=>i.diff&&i.diff.length?` <span class="badge b-bad" title="${esc('Alt program decât restul mașinii: '+i.diff.join('; '))}">${i.diff.length===1?'1 cu alt program':i.diff.length+' cu alt program'}</span>`:'';
function respLine(){ const ps=(ui.proj?[ui.proj]:F.visibleProjects()).filter(p=>F.projResp(p).name); if(!ps.length) return '';
  const g=[]; ps.forEach(p=>{ const r=F.projResp(p), k=F.norm(r.name)+'|'+String(r.phone||'').replace(/\s+/g,''); let x=g.find(y=>y.k===k); if(!x) g.push(x={k, r, ps:[]}); x.ps.push(p); });   /* acelasi responsabil la mai multe proiecte apare o singura data */
  /* multi responsabili: un singur rand, cu lista la cerere; cu un proiect ales in filtru apare doar responsabilul lui */
  const many=g.length>3, open=!many || ui.respOpen, np=ps.length;
  return `<div class="resp" id="respBox">${many?`<span class="respsum"><b>${g.length} responsabili</b> pe ${np} proiecte <button class="btn sm" data-act="respToggle">${open?'Ascunde':'Arată'}</button><span class="small">${open?'':'alege un proiect din listă ca să vezi responsabilul lui'}</span></span>`:''}${open?g.map(x=>`<span>${x.ps.map(p=>`<span class="badge b-pr">${esc(p)}</span>`).join(' ')} responsabil <b>${esc(x.r.name)}</b>${x.r.phone?' · '+esc(x.r.phone):''}</span>`).join(''):''}</div>`; }
const carName=v=>(F.carrier(v.carrierId)||{}).name||'';
function fleetRows(){
  const q=F.norm(ui.q); let list=shown();
  if(q) list=list.filter(v=>F.norm([v.plate,v.driver,v.ext?'extern '+carName(v)+' '+(v.driverPhone||''):'',v.pers?'personala masina personala':'',v.check?'de verificat':'',F.projResp(v.project).name||'',v.program,(i=>i.name+' '+(i.hours||''))(F.vehProg(v,wkDay())),(v.passengers||[]).map(p=>p.name).join(' '),(v.stops||[]).map(s=>s.name).join(' ')].join(' ')).indexOf(q)>=0);
  if(ui.fprog) list=list.filter(v=>(F.vehProg(v,wkDay()).key||'-')===ui.fprog);
  if(ui.kmOnly) list=list.filter(v=>{ const c=F.kmCheck(v); return c && c.flag; });
  if(ui.chkOnly) list=list.filter(v=>v.check);
  if(ui.staleOnly) list=list.filter(routeStale); if(ui.carOnly) list=list.filter(v=>carIssue(v)); if(ui.overOnly) list=list.filter(v=>F.seatsOf(v)>0 && F.freeSeats(v)<0);
  return list;
}
const kmBadge=c=>(c && c.sus)?`<span class="badge b-warn" title="${esc('Kilometrii de bord din '+ymTxt(c.ym)+' sunt scriși greșit și nu pot fi folosiți; până sunt corectați, în Costuri se ia estimarea din rută. Un administrator îi poate corecta în Costuri, din fereastra mașinii, sau se poate adăuga o citire sigură din Mașini („+ km”).')}">km de bord de verificat</span>`:(c && c.flag)?`<span class="badge ${c.over?(c.pct>2*c.tol?'b-bad':'b-warn'):'b-pr'}" title="${esc('Din kilometrajul de bord, '+ymTxt(c.ym)+': '+F.num(c.k.kmMonth)+' km pe lună față de '+F.num(c.kmE)+' km din rută. '+(c.over?'Ruta din aplicație pare incompletă sau mașina face și alte drumuri.':'Mașina merge mai puțin decât ruta din aplicație.'))}">bord ${c.pct>0?'+':''}${F.num(c.pct)}%</span>`:'';
/* masina rutei nu mai poate merge: lipseste din registru, a iesit din flota sau inchirierea s-a incheiat */
const carIssue=v=>{ if(F.noReg(v) || !v.plate || !S.carsLoaded) return ''; const c=F.carOf(v);   /* pana se incarca registrul nu se semnaleaza nimic */ return !c?'lipsă':(F.isOut(c)?'scoasă':(F.rentState(c)==='predat'?'predată':'')); };
function fleetTable(){
  const list=fleetRows();
  if(!list.length){ $('#ftable').innerHTML='<div class="empty">'+(S.vehicles.length?'Nicio mașină nu corespunde filtrului.':'Nu există încă mașini pe rute. '+(F.canEditAny()?'Apasă „+ Mașină pe rută”.':''))+'</div>'; return; }
  $('#ftable').innerHTML=`<table><thead><tr><th>Nr auto</th><th>Proiect</th><th>Șofer</th><th>Pasageri</th><th class="n" title="Locuri ocupate din locurile mașinii și câte au rămas libere">Locuri</th><th>Rută</th><th>Program</th><th>ITP</th><th class="n" title="Km tur-retur pe zi de cursă și km estimați pe an">Km</th></tr></thead><tbody>
  ${list.map(v=>{ const fr=F.freeSeats(v), it=F.itpStatus(v), ps=v.passengers||[], vp=F.vehProg(v,wkDay()), kb=kmBadge(F.kmCheck(v)), ci=carIssue(v);
    return `<tr class="click" data-act="openVehicle" data-id="${esc(v.id)}">
      <td class="nw"><b>${esc(v.plate||(F.noReg(v)?'—':''))}</b>${(rb=>rb?'<br>'+rb:'')(rentBadges(F.carOf(v)))}${ci==='lipsă'?'<br><span class="badge b-bad" title="Numărul acesta nu este în registrul Mașini. Deschide ruta și alege o mașină din registru sau adaugă mașina în Mașini.">lipsă din registru</span>':''}${ci==='scoasă'?'<br><span class="badge b-bad" title="Mașina a fost scoasă din flotă. Deschide ruta și alege altă mașină.">scoasă din flotă</span>':''}${v.ext?'<br><span class="badge b-ext">extern</span>':''}${v.pers?'<br><span class="badge b-pers">personală</span>':''}${v.check?'<br><span class="badge b-warn" title="Rută creată sau schimbată de importul de angajați. Deschide-o, verifică ordinea opririlor și salvează.">de verificat</span>':''}</td>
      <td><span class="badge b-pr" title="${esc(F.projResp(v.project).name?'Responsabil: '+F.projResp(v.project).name+(F.projResp(v.project).phone?' · '+F.projResp(v.project).phone:''):'')}">${esc(v.project)}</span></td><td class="drv">${esc(v.driver)}${v.ext?`${v.driver?'<br>':''}<span class="small">${esc(carName(v)||'firmă externă')}${v.driverPhone?' · '+esc(v.driverPhone):''}</span>`:''}</td>
      <td>${ps.length?'<ol class="plist">'+ps.map((p,i)=>`<li>${i+1}. ${esc(p.name||'—')}</li>`).join('')+'</ol>':'<span class="small">—</span>'}</td>
      <td class="n nw">${F.occupied(v)} / ${F.seatsOf(v)||'?'}<br>${F.seatsOf(v)>0?`<span class="badge ${fr>=1?'b-ok':'b-bad'}" title="Locuri libere">${fr===1?'1 liber':fr+' libere'}</span>`:`<span class="badge b-warn" title="Numărul de locuri al mașinii nu este completat${F.noReg(v)?' (în fișa rutei)':' (în registrul „Mașini”)'}">lipsă</span>`}</td>
      <td>${esc((v.stops||[]).map(s=>s.name).join(' – '))||'<span class="small">fără rută</span>'}${routeStale(v)?' <span class="badge b-warn" title="Localitățile din lista de angajați s-au schimbat. Deschide mașina și salvează ca să aduci ruta la zi.">de actualizat</span>':''}${v.routeMin?`<br><span class="small nw" title="${v.routeSrc==='linie'?'Estimare aproximativă: ruta e calculată în linie dreaptă.':'Timp de condus de la punctul de plecare până la depozit, fără opririle pentru îmbarcare și fără trafic.'}">${v.routeSrc==='linie'?'≈ ':''}${F.fmtMin(v.routeMin)} pe sens</span>`:''}</td><td><span class="nw">${progHtml(vp)}</span>${vp.diff.length?'<br>'+diffBadge(vp):''}</td>
      <td>${it.ext?'<span class="small" title="Mașina nu este în registrul Mașini (firmă externă sau mașină personală).">—</span>':`<span class="badge ${it.cls}" title="${it.days!=null?(it.days<0?'expirat de '+(-it.days)+' zile':'mai sunt '+it.days+' zile'):''}">${esc(it.txt)}</span>`}</td>
      <td class="n nw">${v.routeKm?F.num(v.routeKm*2,1)+' <span class="small">tur-retur</span>':'—'}${v.routeKm?'<br><span class="small">'+F.num(F.kmYear(v))+' pe an</span>':''}${kb?'<br>'+kb:''}</td></tr>`; }).join('')}
  </tbody></table>`;
}
function download(name, rows){
  const csv='﻿'+rows.map(r=>r.map(c=>'"'+String(c==null?'':c).replace(/"/g,'""')+'"').join(';')).join('\r\n');
  const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'})); a.download=name; document.body.appendChild(a); a.click(); a.remove();
}
const dec=(n,d)=> (n==null||n===''||isNaN(n)) ? '' : Number(n).toFixed(d==null?0:d).replace('.',',');

/* ================= editor masina ================= */
function openVehicle(id){
  const src=id ? S.vehicles.find(v=>v.id===id) : null, vis=F.visibleProjects(), editable=vis.filter(F.canEdit);
  const v=src ? JSON.parse(JSON.stringify(src)) : { id:F.uid(), project:(ui.proj&&F.canEdit(ui.proj))?ui.proj:editable[0], plate:'', driver:'', driverEmpId:'', program:'', roundTrips:1, passengers:[], stops:[], routeKm:0, routeMin:0, routeGeom:'', routeSrc:'', note:'' };
  v.passengers=v.passengers||[]; v.stops=v.stops||[]; if(v.roundTrips==null) v.roundTrips=1;
  { const k=v.stops.findIndex(s=>s.start); if(k>0) v.stops.unshift(v.stops.splice(k,1)[0]); }
  ed={ v, base:sig(src), isNew:!src, oldProject:src?src.project:null, ro:!F.canEdit(v.project), seq:0, pending:null, timer:null, pickFor:null, addByClick:false, dirtyRoute:false, depotMoved:false, locFor:null, empLoc:{}, synced:false };
  if(!ed.ro && edDestSync()) ed.depotMoved=true;
  modalEl.innerHTML=`<div class="ov"><div class="modal wide">
    <div class="mh"><h2>${ed.isNew?'Mașină pe rută':esc(F.vName(v))+' · '+esc(v.project)}${ed.ro?' <span class="small">(doar vizualizare)</span>':''}</h2><button class="x" data-act="closeModal" title="Închide">✕</button></div>
    <div class="ed"><div class="left" id="edLeft"></div><div class="right"><div id="edMap"></div></div></div>
    <div class="mf">${!ed.isNew&&F.isAdmin()?'<button class="btn danger" data-act="delVehicle">Șterge ruta</button>':''}<span style="flex:1"></span>
      <button class="btn" data-act="closeModal">Închide</button>${ed.ro?'':'<button class="btn pri" data-act="saveVehicle">Salvează</button>'}</div></div></div>`;
    ed.tariff=F.isAdmin()?Object.assign({}, F.extCost(v)||{}):null; ed.card=F.isAdmin()?Object.assign({card:false, cardSum:null}, F.persCost(v)||{}):null;
  $('#edLeft').innerHTML=`<div id="edWarn"></div><div id="edHead"></div><div id="edPass"></div><div id="edRoute"></div><div class="sum" id="edSum"></div>`;
  edHead();
  const left=$('#edLeft');
  left.addEventListener('input',e=>{ const t=e.target;
    if(t.dataset.f==='carrierId'){ if(t.value==='__new') act.newCarrier(t); else { ed.v.carrierId=t.value; edExtInfo(); } }
    else if(t.id==='pcOn' || t.id==='pcSum'){ ed.card={card:$('#pcOn').checked, cardSum:$('#pcSum').value===''?null:Number($('#pcSum').value)}; ed.cardDirty=true; }
    else if(t.id==='xtVal' || t.id==='xtType'){ ed.tariff={tType:$('#xtType').value, tVal:$('#xtVal').value===''?null:Number($('#xtVal').value)}; ed.tariffDirty=true; }
    else if(t.dataset.f==='plate' && !F.noReg(ed.v)){ if(t.value==='__new'){ ed.newPlate=true; edPlate(); const n=$('#newPlate'); if(n) n.focus(); } else { ed.v.plate=t.value; edPlate(); carDriver(); edSummary(); } }
    else if(t.dataset.f){ ed.v[t.dataset.f]=t.type==='number'?(t.value===''?'':Number(t.value)):t.value; if(t.dataset.f==='roundTrips' || t.dataset.f==='seats') edSummary(); if(t.dataset.f==='program') edProg();
      if(t.dataset.f==='project' || t.dataset.f==='destId'){ if(t.dataset.f==='project' && F.dests().length>1) edHead(); if(edDestSync()) stopsChanged(true); else edRoute(); }   /* alt proiect sau alta destinatie: ultima oprire se muta si ruta se recalculeaza */
      if(t.dataset.f==='driver'){ ed.autoDriver=false; ed.v.driverEmpId=''; if(!ed.v.ext) drvSuggest(); } }
    else if(t.id==='paddq') passSuggest();
    else if(t.id==='locq') acSearch(t.value);
  });
  left.addEventListener('focusin',e=>{ const t=e.target; if(ed.ro) return; if(t.id==='paddq') passSuggest(); else if(t.dataset && t.dataset.f==='driver' && !ed.v.ext) drvSuggest(); });
  left.addEventListener('click',e=>{ if(!e.target.closest('#edPass .ac')) $$('#edPass .acl').forEach(x=>x.classList.add('hidden')); if(!e.target.closest('.ac')||e.target.closest('#edPass')) { const b=$('#dacl'); if(b) b.classList.add('hidden'); } });
  left.addEventListener('keydown',e=>{ if(e.target.id==='newPlate' && e.key==='Enter'){ act.addCarInline(); e.preventDefault(); return; }
    if(e.target.id==='paddq' && e.key==='Enter'){ const f=$('#pacl div'); if(f) f.click(); e.preventDefault(); return; }
    if(e.target.id==='locq' && e.key==='Enter'){ const f=$('#acl div'); if(f) f.click(); e.preventDefault(); } });
  edPass(); edRoute(); edSummary();
  ed.map=L.map('edMap'); L.tileLayer(TILE,{maxZoom:19,attribution:ATTR}).addTo(ed.map); ed.layer=L.layerGroup().addTo(ed.map);
  ed.map.on('click',e=>{ if(!ed.addByClick) return; ed.addByClick=false; $('#edMap').style.cursor='';
    const name=prompt('Numele punctului (ex. stație, intersecție, sat):',''); if(name && name.trim()) addStop({name:name.trim(), county:'', lat:+e.latlng.lat.toFixed(5), lng:+e.latlng.lng.toFixed(5)}); else edRoute(); });
  edDraw(true); const me=ed; setTimeout(()=>{ if(ed===me){ ed.map.invalidateSize(NA); edDraw(true); } },60);
  if(!ed.ro){ if(syncFromEmps()) ed.synced=true; const inp=$('#edLeft [data-f=driver]'); if(inp) inp.value=ed.v.driver; edPass(); }
  if(ed.depotMoved || ed.synced) stopsChanged(false);
}
/* ultima oprire a rutei (destinatia) se tine dupa destinatia rutei: a proiectului sau cea aleasa in fisa; intoarce true daca s-a schimbat ceva */
function edDestSync(){ const v=ed.v, d=F.destOf(v); let ch=false; if(d.lat!=null) (v.stops||[]).forEach(s=>{ if(s.depot && (Math.abs(s.lat-d.lat)>1e-5 || Math.abs(s.lng-d.lng)>1e-5 || s.name!==d.name)){ s.lat=d.lat; s.lng=d.lng; s.name=d.name; ch=true; } }); return ch; }
const destOpts=v=>{ const ds=F.dests().filter(d=>d.lat!=null); return ds.length>1?`<div><label>Destinație</label><select data-f="destId" ${ed.ro?'disabled':''} title="Unde ajunge ruta. De obicei destinația proiectului; alege alta doar dacă mașina aceasta merge în alt loc."><option value="">a proiectului – ${esc(F.projDest(v.project).name)}</option>${ds.map(d=>`<option value="${esc(d.id)}" ${v.destId===d.id?'selected':''}>${esc(d.name)}</option>`).join('')}</select></div>`:''; };
function edHead(){
  const v=ed.v, dis=ed.ro?'disabled':'', projs=ed.ro?[v.project]:F.visibleProjects().filter(F.canEdit), x=!!v.ext, pz=!!v.pers, k=ed.tariff, pc=ed.card;
  const cs=(S.settings.carriers||[]).slice().sort((p,q)=>p.name.localeCompare(q.name,'ro'));
  $('#edHead').innerHTML=`${(v.check && !ed.ro)?'<div class="note warn"><b>Rută de verificat.</b> A fost creată sau completată de importul de angajați. Uită-te la ordinea opririlor și la punctul de plecare, apoi apasă „Salvează”; eticheta dispare.</div>':''}
    <div class="bar" style="margin:0 0 10px"><button class="chip ${(x||pz)?'':'on'}" data-act="edType" data-x="0" ${dis}>Mașină a firmei</button><button class="chip ${pz?'on':''}" data-act="edType" data-x="2" ${dis}>Mașină personală a unui angajat</button><button class="chip ${x?'on':''}" data-act="edType" data-x="1" ${dis}>Firmă de transport externă</button></div>
    <div class="g2">
      <div><label>Proiect</label><select data-f="project" ${dis}>${projs.map(p=>`<option ${p===v.project?'selected':''}>${esc(p)}</option>`).join('')}</select></div>${destOpts(v)}
      ${x?`<div><label>Firmă de transport</label><select data-f="carrierId" ${dis}><option value="">— alege firma —</option>${cs.map(c=>`<option value="${esc(c.id)}" ${c.id===v.carrierId?'selected':''}>${esc(c.name)}</option>`).join('')}${(!ed.ro&&F.isAdmin())?'<option value="__new">＋ Firmă nouă…</option>':''}</select></div>
      <div><label>Număr auto (opțional)</label><input type="text" data-f="plate" value="${esc(v.plate)}" ${dis} placeholder="B 000 XXX"></div>
      <div><label>Locuri pentru pasageri</label><input type="number" data-f="seats" min="1" max="80" step="1" value="${esc(v.seats==null?'':v.seats)}" ${dis}></div>
      <div><label>Șofer (al firmei – nu intră la Angajați)</label><input type="text" data-f="driver" value="${esc(v.driver)}" autocomplete="off" ${dis}></div>
      <div><label>Telefon șofer</label><input type="text" data-f="driverPhone" value="${esc(v.driverPhone||'')}" ${dis}></div>`
      :`${pz?`<div><label>Număr auto (opțional)</label><input type="text" data-f="plate" value="${esc(v.plate)}" ${dis} placeholder="B 000 XXX"></div>
      <div><label>Locuri pentru colegi (fără șofer)</label><input type="number" data-f="seats" min="1" max="8" step="1" value="${esc(v.seats==null?'':v.seats)}" ${dis}></div>`:'<div id="edPlate"></div>'}
      <div class="ac"><label>${pz?'Șofer – angajatul cu mașina (din lista de angajați)':'Șofer (din lista de angajați)'}</label><input type="text" data-f="driver" value="${esc(v.driver)}" autocomplete="off" ${dis}><div class="acl hidden" id="dacl"></div></div>`}
      <div><label>Program (gol = după angajații din mașină)</label><input type="text" data-f="program" list="vProgList" value="${esc(v.program)}" ${dis} placeholder="automat"><datalist id="vProgList">${F.progNames(v.project).map(n=>`<option value="${esc(n)}">`).join('')}</datalist><div class="small" id="edProg" style="margin-top:3px"></div></div>
      <div><label>Curse tur-retur pe zi</label><input type="number" data-f="roundTrips" min="0" max="10" step="1" value="${esc(v.roundTrips)}" ${dis}></div>
      <div><label>Observații</label><input type="text" data-f="note" value="${esc(v.note)}" ${dis}></div>
      ${(pz&&pc)?`<div><label>Card de carburant – vizibil doar administratorilor</label><div style="display:flex;gap:10px;align-items:center"><label class="check" style="margin:0;white-space:nowrap"><input type="checkbox" id="pcOn" ${pc.card?'checked':''}> are card</label><input type="number" id="pcSum" min="0" step="1" value="${esc(pc.cardSum==null?'':pc.cardSum)}" placeholder="suma pe lună (lei)"></div></div>`:''}
      ${(x&&k)?`<div><label>Tarif firmă – vizibil doar administratorilor</label><div style="display:flex;gap:6px"><input type="number" id="xtVal" min="0" step="0.01" value="${esc(k.tVal==null?'':k.tVal)}" placeholder="0,00"><select id="xtType" style="width:auto">${Object.keys(F.TARIFF).map(t=>`<option value="${t}" ${t===(k.tType||'km')?'selected':''}>${F.TARIFF[t]}</option>`).join('')}</select></div></div>`:''}
    </div>
    <div class="small" id="edCarInfo" style="margin-top:8px"></div>`;
  if(x) edExtInfo(); else if(pz){ const el=$('#edCarInfo'); if(el) el.innerHTML='Mașina personală a unui angajat care ia și colegi: nu intră în registrul „Mașini”, nu are ITP și nici km urmăriți. Șoferul și colegii se aleg din lista de angajați.'; } else edPlate();
  edProg();
}
function edExtInfo(){ const el=$('#edCarInfo'), c=F.carrier(ed.v.carrierId); if(!el) return;
  el.innerHTML=c?`Transport asigurat de <b>${esc(c.name)}</b>${c.contact?' · contact '+esc(c.contact):''}${c.phone?' · '+esc(c.phone):''}. Mașina și șoferul nu intră în registrul „Mașini” și nici în lista de angajați.`
    :((S.settings.carriers||[]).length?'Alege firma care asigură transportul.':'Nu există încă firme de transport. '+(F.isAdmin()?'Alege „＋ Firmă nouă…” sau adaugă-le în Setări.':'Un administrator le adaugă în Setări.')); }
function edProg(){ const el=$('#edProg'); if(!el) return; const i=F.vehProg(ed.v);
  el.innerHTML=i.name?('Săptămâna aceasta: '+progHtml(i)+(i.auto?' <span class="small">(după angajați)</span>':'')+diffBadge(i)):'Niciun program: nici pe rută, nici la angajații din mașină.'; }
function edPass(){
  const v=ed.v, vp=F.vehProg(v);
  $('#edPass').innerHTML=`<div class="sec"><h3>Pasageri (${v.passengers.length})</h3></div>
    ${v.passengers.map((p,i)=>{ const e=empById(p.empId), s=v.stops.find(x=>sk(x)===p.stop), pend=ed.locFor&&ed.locFor===p.empId;
      return `<div class="prow2" style="${pend?'border-color:var(--accent)':''}"><div><b>${esc(p.name)}</b>${p.empId?(e&&e.program?(vp.name&&F.progInfo(e.program,undefined,e.project).key!==vp.key?` <span class="badge b-bad" title="Alt program decât restul mașinii">${esc(F.progTxt(e.program,undefined,e.project))}</span>`:` <span class="small">${esc(F.progTxt(e.program,undefined,e.project))}</span>`):''):' <span class="badge b-warn">nu e în lista de angajați</span>'}</div>
      <div>${pend?'<span class="small">alege noua localitate…</span>':(s?esc(s.name)+(s.county?` <span class="small">(${esc(s.county)})</span>`:''):'<span class="badge b-warn">fără localitate</span>')}</div>
      ${(ed.ro||!p.empId)?'<span></span>':`<button class="x" data-act="passLoc" data-i="${i}" title="Schimbă localitatea (se schimbă și în lista de angajați)">✎</button>`}
      ${ed.ro?'<span></span>':`<button class="x" data-act="delPass" data-i="${i}" title="Scoate pasagerul">✕</button>`}</div>`; }).join('')||'<div class="small">Niciun pasager.</div>'}
    ${ed.ro?'':`<div class="ac" style="margin-top:6px"><input type="search" id="paddq" placeholder="Adaugă pasager din lista de angajați…" autocomplete="off"><div class="acl hidden" id="pacl"></div></div>
    <div class="small" style="margin-top:4px">Pasagerii se aleg din pagina „Angajați”, cu tot cu localitate. Dacă lipsește cineva, adaugă-l întâi acolo.</div>`}`;
  edProg();
}
function empProgOpts(prog, proj){ const known=!!F.progKind(prog,proj), sel=known?F.progCanon(prog,proj):(prog?'__x':''), c=F.shiftCfg(proj), o=(v,t)=>`<option value="${esc(v)}" ${v===sel?'selected':''}>${esc(t)}</option>`;
  return o('','— nesetat —')+c.rot.map((x,t)=>{ const n='Tura '+F.teamLetter(t); return o(n, n+' – săptămâna aceasta '+F.progInfo(n,undefined,proj).hours); }).join('')+(c.rot.length?o(F.ANY,'Ture – nu știu încă în care'):'')+c.fix.map(x=>o(x.name, x.name+' – '+F.hrs(x.hours))).join('')+o('__x','Alt program…'); }
function empLine(e, cur){ const oc=F.empCar(e.id), ov=oc&&oc.v!==cur?oc:null; return `<b>${esc(e.name)}</b> <span class="small">${e.loc?esc(locTxt(e.loc)):'fără localitate'} · ${esc(e.project)}${e.program?' · '+esc(F.progTxt(e.program,undefined,e.project)):''}${ov?' · acum '+ov.role+' pe '+esc(ov.plate):''}</span>`; }
function passSuggest(){
  const box=$('#pacl'), inp=$('#paddq'); if(!box||!inp) return;
  const v=ed.v, q=F.norm(inp.value), inCar={}; v.passengers.forEach(p=>{ if(p.empId) inCar[p.empId]=1; }); if(v.driverEmpId) inCar[v.driverEmpId]=1;
  let list=S.emps.filter(e=>!inCar[e.id] && (q ? F.norm(e.name).indexOf(q)>=0 : (e.project===v.project && !F.empCar(e.id))));
  list.sort((x,y)=>((x.project===v.project?0:1)-(y.project===v.project?0:1)) || x.name.localeCompare(y.name,'ro')); list=list.slice(0,8); ed.emps=list;
  box.classList.toggle('hidden',!list.length && !q);
  box.innerHTML=list.map((e,k)=>`<div data-act="empPick" data-k="${k}">${empLine(e,v)}</div>`).join('')||'<div class="small" style="cursor:default">Niciun angajat cu acest nume. Adaugă-l întâi în pagina „Angajați”.</div>';
}
function drvSuggest(){
  const box=$('#dacl'); if(!box) return; const v=ed.v, q=F.norm(v.driver), inCar={}; v.passengers.forEach(p=>{ if(p.empId) inCar[p.empId]=1; });
  let list=S.emps.filter(e=>!inCar[e.id] && (!q || F.norm(e.name).indexOf(q)>=0)); list.sort((x,y)=>((x.project===v.project?0:1)-(y.project===v.project?0:1)) || x.name.localeCompare(y.name,'ro')); list=list.slice(0,8); ed.drvs=list;
  box.classList.toggle('hidden',!list.length && !q);
  box.innerHTML=list.map((e,k)=>`<div data-act="drvPick" data-k="${k}">${empLine(e,v)}</div>`).join('')||'<div class="small" style="cursor:default">Nu este în lista de angajați: la salvare va fi adăugat, cu localitatea punctului de plecare.</div>';
}
function insertStop(l){ const st=ed.v.stops; if(st.length && st[st.length-1].depot) st.splice(st.length-1,0,l); else st.push(l); }
function dropOrphan(key){ const v=ed.v, s=v.stops.find(x=>sk(x)===key); if(s && !s.depot && !s.start && !v.passengers.some(p=>p.stop===key)) v.stops=v.stops.filter(x=>x!==s); }
function setStart(l){ const v=ed.v, old=v.stops.find(s=>s.start), ok=old?sk(old):null; v.stops.forEach(x=>{ delete x.start; });
  let ex=v.stops.find(x=>sk(x)===sk(l)); if(ex) v.stops.splice(v.stops.indexOf(ex),1); else ex=l; ex.start=true; v.stops.unshift(ex); if(ok && ok!==sk(l)) dropOrphan(ok); }
// la deschidere: numele si localitatile vin din lista de angajati
function syncFromEmps(){
  const v=ed.v; let ch=false;
  v.passengers.forEach(p=>{ const e=empById(p.empId); if(!e) return; p.name=e.name; const l=locOf(e.loc); if(!l || p.stop===sk(l)) return;
    const old=p.stop; p.stop=sk(l); if(!v.stops.some(x=>sk(x)===sk(l))) insertStop(l); if(old) dropOrphan(old); ch=true; });
  const d=empById(v.driverEmpId); if(d){ v.driver=d.name; const dl=locOf(d.loc), st=v.stops.find(s=>s.start); if(dl && (!st || sk(st)!==sk(dl))){ setStart(dl); ch=true; } }
  return ch;
}
function edPlate(){
  const v=ed.v, cur=F.plateId(v.plate), used={}; S.vehicles.forEach(x=>{ if(x.id!==v.id && !F.noReg(x)) used[F.plateId(x.plate)]=x; });
  const cars=S.cars.filter(c=>F.carActive(c) || c.id===cur).sort((a,b)=>a.plate.localeCompare(b.plate)), known=cars.some(c=>c.id===cur);
  if(ed.newPlate){ $('#edPlate').innerHTML=`<label>Număr auto nou (se adaugă și în Mașini)</label><div style="display:flex;gap:6px"><input type="text" id="newPlate" placeholder="B 000 XXX"><button class="btn sm" data-act="addCarInline">Adaugă</button><button class="btn sm" data-act="cancelCarInline">Renunță</button></div>`; }
  else $('#edPlate').innerHTML=`<label>Nr auto</label><select data-f="plate" ${ed.ro?'disabled':''}><option value="">— alege mașina —</option>
    ${(!known&&v.plate)?`<option value="${esc(v.plate)}" selected>${esc(v.plate)} (nu e în Mașini)</option>`:''}
    ${cars.map(c=>`<option value="${esc(c.plate)}" ${c.id===cur?'selected':''}>${esc(c.plate)}${c.rent?' (închiriată până la '+F.fmtDate(c.rentTo)+')':''}${F.isOut(c)?' (scoasă din flotă la '+F.fmtDate(c.out)+')':''}${used[c.id]?' – deja pe rută ('+esc(used[c.id].project)+')':''}</option>`).join('')}
    ${(!ed.ro&&F.canEditCars())?'<option value="__new">＋ Mașină nouă…</option>':''}</select>`;
  const c=F.carOf(v), it=c?F.itpBadge(c.itp):null;
  $('#edCarInfo').innerHTML=c?`Din registrul de mașini: ${esc(c.model||'')}${c.model?' · ':''}<b>${Number(c.seats)||0}</b> locuri · ${c.rent?rentBadges(c)+' până la '+F.fmtDate(c.rentTo):'ITP <span class="badge '+it.cls+'">'+esc(it.txt)+'</span>'}${c.driver?' · șofer implicit <b>'+esc(c.driver)+'</b>':''}${F.replacedNow(c)?'<br>'+rentBadges(c)+' până la '+F.fmtDate(F.replacedNow(c).rentTo)+' · <b>'+(Number(F.replacedNow(c).seats)||0)+'</b> locuri':''}`:(v.plate?'Mașina nu este în registrul „Mașini”; locurile și ITP-ul se completează acolo.':'Locurile și ITP-ul vin din registrul „Mașini”.');
}
// la alegerea masinii: soferul implicit din registru devine soferul rutei, iar localitatea lui punctul de plecare
function carDriver(){
  const v=ed.v, c=F.carOf(v); if(!c || !c.driver || (v.driver && !ed.autoDriver && v.driver!==c.driver)) return;
  v.driver=c.driver; v.driverEmpId=c.driverEmpId||''; ed.autoDriver=true; const inp=$('#edLeft [data-f=driver]'); if(inp) inp.value=c.driver;
  const l=F.driverLoc(c); if(l && !v.stops.some(s=>s.start)){ ed.pickStart=true; ed.pickFor=null; addStop({name:l.name, county:l.county||'', lat:l.lat, lng:l.lng}); }
}
function edRoute(){
  const v=ed.v, cnt=s=>v.passengers.filter(p=>p.stop===sk(s)).length, d=F.destOf(v), hasStart=v.stops.some(s=>s.start);
  $('#edRoute').innerHTML=`<div class="sec"><h3>Rută (${v.stops.length} opriri)</h3></div>
    <ol class="stops">${v.stops.map((s,i)=>{ const c=cnt(s), pas=c?c+(c===1?' pasager':' pasageri'):'';
      const info=s.depot?'destinație':(s.start?(v.ext?'plecare':'plecare (șofer)')+(pas?' · '+pas:''):(pas||'fără pasageri'));
      return `<li><span class="no" style="${s.depot?'background:#b3261e;border-radius:5px':(s.start?'background:#12804a':'')}">${i+1}</span>
      <span class="nm">${esc(s.name)} <span class="small">${s.county?'('+esc(s.county)+') · ':'· '}${info}</span></span>
      ${ed.ro?'':`${(s.start||s.depot)?'':`<button class="x" data-act="setStart" data-i="${i}" title="Setează ca punct de plecare al șoferului">⚑</button>`}${s.start?'':`<button class="x" data-act="stopUp" data-i="${i}" title="Mai sus">▲</button><button class="x" data-act="stopDown" data-i="${i}" title="Mai jos">▼</button>`}<button class="x" data-act="delStop" data-i="${i}" title="Scoate oprirea">✕</button>`}</li>`; }).join('')}</ol>
    ${ed.ro?'':`<div class="ac"><input type="search" id="locq" placeholder="${ed.locFor?'Caută noua localitate a angajatului…':(ed.pickStart?'Caută localitatea din care pleacă șoferul…':'Adaugă o localitate în rută…')}" autocomplete="off"><div class="acl hidden" id="acl"></div></div>
    <div class="bar" style="margin:8px 0 0">${hasStart?'':`<button class="btn sm ${ed.pickStart?'pri':''}" data-act="pickStart">+ Punct de plecare (șofer)</button>`}<button class="btn sm" data-act="addDepot">+ ${esc(d.name||'Depozit')} (destinație)</button><button class="btn sm" data-act="addClick">+ Punct de pe hartă</button><button class="btn sm" data-act="optimize" ${v.stops.length<3?'disabled':''}>Ordine optimă</button><button class="btn sm" data-act="recalc" ${v.stops.length<2?'disabled':''}>Recalculează</button></div>
    ${ed.pickStart?'<div class="hint">Alege localitatea șoferului din căutare sau cu „+ Punct de pe hartă”. Dacă este deja în listă, apasă ⚑ în dreptul ei.</div>':''}
    ${ed.locFor?'<div class="hint">Alege noua localitate din căutarea de mai sus sau cu „+ Punct de pe hartă”. Se salvează și în lista de angajați.</div>':''}
    ${ed.addByClick?'<div class="hint">Dă click pe hartă în locul unde vrei punctul.</div>':''}
    ${ed.synced?'<div class="hint">Ruta a fost adusă la zi cu localitățile din lista de angajați. Verifică ordinea opririlor și salvează.</div>':''}
    ${(!hasStart&&!ed.pickStart&&v.stops.length)?'<div class="small" style="margin-top:6px">Punctul de plecare al șoferului nu este ales; ruta începe din prima oprire.</div>':''}`}`;
}
function edSummary(){
  const v=ed.v, km=Number(v.routeKm)||0, ky=F.kmYear(v), occ=F.occupied(v), fr=F.freeSeats(v);
  const src={ors:'Calculat pe drumuri (openrouteservice).', osrm:(S.settings.orsKey ? 'Cheia openrouteservice nu a funcționat'+(F.routeError?' ('+esc(F.routeError)+')':'')+'; ruta a fost calculată cu serviciul public de rezervă. Verifică cheia în Setări.' : 'Calculat pe drumuri cu serviciul public de probă. Pentru folosire zilnică pune o cheie openrouteservice în Setări.'), linie:'Estimare în linie dreaptă × 1,3 – serviciul de rute nu a răspuns. Apasă „Recalculează” mai târziu.', demo:'Estimare de probă în linie dreaptă. Apasă „Recalculează” pentru traseul pe drumuri.'}[v.routeSrc]||'';
  $('#edSum').innerHTML=`<div>Locuri: <b>${occ}</b> ocupate din ${F.seatsOf(v)||'?'}${F.seatsOf(v)>0?` · libere <span class="badge ${fr>=1?'b-ok':'b-bad'}">${fr}</span>`:' · <span class="badge b-warn">numărul de locuri nu este completat</span>'}</div>
    <div style="margin-top:6px">${ed.dirtyRoute?'Se calculează ruta…':(km?`<b>${F.num(km,1)} km</b> pe sens · aprox. <b>${F.fmtMin(v.routeMin)}</b> pe sens · <b>${F.num(km*2,1)} km</b> tur-retur<br>× ${esc(F.trips(v))} ${F.trips(v)===1?'cursă':'curse'} tur-retur/zi × ${esc(S.settings.workDays)} zile lucrătoare = <b>${F.num(ky)} km/an</b> (${F.num(ky/12)} km/lună)`:'Adaugă cel puțin două opriri pentru calculul kilometrilor.')}</div>
    ${(!ed.dirtyRoute&&km&&src)?`<div class="small" style="margin-top:4px">${src}</div>`:''}`;
  edProg();
}
function edDraw(fit){
  if(!ed||!ed.map) return; ed.layer.clearLayers(); const st=ed.v.stops;
  const pts=(ed.v.routeGeom&&!ed.dirtyRoute)?F.decodePoly(ed.v.routeGeom):st.map(s=>[s.lat,s.lng]);
  if(pts.length>1) L.polyline(pts,{color:'#0b6bcb',weight:5,opacity:.8,dashArray:ed.dirtyRoute?'6 9':null}).addTo(ed.layer);
  st.forEach((s,i)=>{ const m=L.marker([s.lat,s.lng],{draggable:!ed.ro&&!s.depot, icon:L.divIcon({className:'',html:`<div class="pinm ${s.depot?'dep':''}" style="${s.start?'background:#12804a':''}">${i+1}</div>`,iconSize:[26,26],iconAnchor:[13,13]})}).addTo(ed.layer).bindTooltip(s.name+(s.start?' – plecare (șofer)':''));
    m.on('dragend',()=>{ const ll=m.getLatLng(); s.lat=+ll.lat.toFixed(5); s.lng=+ll.lng.toFixed(5); stopsChanged(false); }); });
  if(fit){ const d=S.settings.depot||{};
    if(st.length>1) ed.map.fitBounds(L.latLngBounds(st.map(s=>[s.lat,s.lng])).pad(0.2),{maxZoom:14,animate:false});
    else if(st.length) ed.map.setView([st[0].lat,st[0].lng],12,NA);
    else if(d.lat!=null) ed.map.setView([d.lat,d.lng],10,NA); else ed.map.setView([44.55,25.75],9,NA); }
}
function acSearch(q){
  const box=$('#acl'); if(!box) return; const d=S.settings.depot||{}, st=ed.v.stops;
  const near=d.lat!=null?d:(st.length?st[st.length-1]:null), res=F.searchLoc(q,near);
  ed.ac=res; box.classList.toggle('hidden',!res.length);
  box.innerHTML=res.map((r,i)=>`<div data-act="acPick" data-i="${i}">${esc(r.name)} <span class="small">(${esc(r.county)})${near?' · '+F.num(r.dist)+' km':''}</span></div>`).join('');
}
function addStop(s){
  const st=ed.v.stops; let ex=st.find(x=>sk(x)===sk(s));
  const pf=ed.pickFor, old=(pf!=null&&ed.v.passengers[pf])?ed.v.passengers[pf].stop:'';
  if(ed.pickStart && !s.depot){
    st.forEach(x=>{ delete x.start; });
    if(ex) st.splice(st.indexOf(ex),1); else ex=s;
    ex.start=true; st.unshift(ex); ed.pickStart=false;
  }
  else if(!ex){ if(st.length && st[st.length-1].depot && !s.depot) st.splice(st.length-1,0,s); else st.push(s); }
  if(pf!=null && ed.v.passengers[pf] && !s.depot){ ed.v.passengers[pf].stop=sk(s);
    if(ed.locFor){ ed.empLoc[ed.locFor]=locOf(s); if(old && old!==sk(s)) dropOrphan(old); } }
  ed.pickFor=null; ed.locFor=null; stopsChanged(true);
}
function stopsChanged(fit){
  edPass(); edRoute(); ed.dirtyRoute=ed.v.stops.length>=2; clearTimeout(ed.timer);
  if(ed.v.stops.length<2){ Object.assign(ed.v,{routeKm:0,routeMin:0,routeGeom:'',routeSrc:''}); ed.seq++; ed.timer=null; }
  else ed.timer=setTimeout(runRoute,600);
  edDraw(fit); edSummary();
}
function runRoute(){
  ed.timer=null; const me=ed, seq=++ed.seq, pts=ed.v.stops.map(s=>({lat:s.lat,lng:s.lng}));
  ed.pending=F.route(pts,S.settings.orsKey).then(r=>{ if(ed!==me || seq!==me.seq) return;
    Object.assign(me.v,{routeKm:Math.round(r.km*10)/10, routeMin:Math.round(r.min), routeGeom:r.geom, routeSrc:r.src, routeAt:F.today()}); me.dirtyRoute=false; edDraw(false); edSummary(); });
  return ed.pending;
}
function closeModal(){ if(ed){ clearTimeout(ed.timer); if(ed.map) kill(ed.map); ed=null; } ui.carBase=null; ui.empBase=null; modalEl.innerHTML=''; }

/* ================= Harta ================= */
/* ---------- Harta: filtre (proiect, program, transport, localitate, locuri, cautare) ---------- */
const mapF=()=>ui.mf||(ui.mf={prog:'', tr:'', loc:'', seats:'', q:''});
const mapFOn=()=>{ const f=mapF(); return !!(f.prog||f.tr||f.loc||f.seats||f.q); };
function mapList(){ const f=mapF(), q=F.norm(f.q), day=F.today();
  return shown().filter(v=>{ if(f.prog){ const k=F.vehProg(v,day).key||'-'; if(k!==f.prog) return false; }
    if(f.tr){ if(f.tr==='own'){ if(F.noReg(v)) return false; } else if(f.tr==='pers'){ if(!v.pers) return false; } else if(f.tr==='ext'){ if(!v.ext) return false; } else if(!(v.ext && v.carrierId===f.tr)) return false; }
    if(f.loc && !(v.stops||[]).some(s=>!s.depot && sk(s)===f.loc)) return false;
    if(f.seats==='free' && !(F.freeSeats(v)>0)) return false; if(f.seats==='full' && F.freeSeats(v)>0) return false;
    if(q && F.norm([v.plate,v.driver,v.ext?carName(v):'',(v.passengers||[]).map(p=>p.name).join(' '),(v.stops||[]).map(s=>s.name).join(' ')].join(' ')).indexOf(q)<0) return false;
    return true; }); }
/* angajatii fara masina (cu localitate), pentru punctele de pe harta; tin cont de proiect, program, localitate si cautare */
function mapFreeEmps(all){ const f=mapF(), q=F.norm(f.q), vis=F.visibleProjects();
  const base=S.emps.filter(e=>vis.includes(e.project) && (!ui.proj || e.project===ui.proj) && !F.empVehicle(e.id) && e.loc && e.loc.lat!=null);
  return all?base:base.filter(e=>{ if(f.prog && (F.progInfo(e.program,undefined,e.project).key||'-')!==f.prog) return false; if(f.loc && sk(e.loc)!==f.loc) return false; if(q && F.norm(e.name+' '+e.loc.name).indexOf(q)<0) return false; return true; }); }
function viewHarta(){
  const f=mapF(), all=shown(), day=F.today(), o=(v,t,cur)=>`<option value="${esc(v)}" ${v===cur?'selected':''}>${esc(t)}</option>`;
  const progs=progBase(day);
  const other={}; all.forEach(v=>{ const i=F.vehProg(v,day); if(i.name && !i.kind) other[i.key]=i.name; }); Object.keys(other).sort().forEach(k=>progs.push([k, other[k]]));
  const locs={}; all.forEach(v=>(v.stops||[]).forEach(s=>{ if(!s.depot) locs[sk(s)]=s.name+(s.county?' ('+s.county+')':''); }));
  const fe=mapFreeEmps(true), noLoc=S.emps.filter(e=>F.visibleProjects().includes(e.project) && (!ui.proj || e.project===ui.proj) && !F.empVehicle(e.id) && !(e.loc && e.loc.lat!=null)).length;
  if(ui.mapEmp) fe.forEach(e=>{ locs[sk(e.loc)]=e.loc.name+(e.loc.county?' ('+e.loc.county+')':''); });
  const cars=(S.settings.carriers||[]).filter(x=>all.some(v=>v.ext && v.carrierId===x.id)), hasExt=all.some(v=>F.noReg(v)), hasPers=all.some(v=>v.pers), hasFirm=all.some(v=>v.ext);
  if(f.loc && !locs[f.loc]) f.loc=''; if(f.prog && f.prog!=='-' && !progs.some(p=>p[0]===f.prog)) f.prog='';
  $('#view').innerHTML=`<div class="bar">${projChips()}<button class="chip ${ui.mapEmp?'on':''}" data-act="mapEmp" title="Arată pe hartă, ca puncte portocalii, angajații care nu sunt pe nicio rută.${noLoc?' '+noLoc+(noLoc===1?' angajat fără localitate nu poate fi arătat.':' angajați fără localitate nu pot fi arătați.'):''}">Angajați fără mașină (${fe.length})</button>
      <div class="ac" id="mapLocBox" style="min-width:280px"><input type="search" id="mapLoc" autocomplete="off" placeholder="Caută o localitate pe hartă…" value="${ui.mapPin?esc(ui.mapPin.name):''}" title="Pune un punct pe hartă la orice localitate din țară, chiar dacă nu e pe nicio rută. Rutele rămân afișate, ca să vezi ce mașină ai putea abate pe acolo."><div class="acl hidden" id="mapLocAcl"></div></div>
      <span class="grow"></span><span class="small" id="mapSum"></span></div>
    <div class="bar" id="mapFilters">
      <select data-mf="prog" title="Programul de lucru al mașinii în săptămâna aceasta">${o('','Toate programele',f.prog)}${progs.map(p=>o(p[0],p[1],f.prog)).join('')}${o('-','Fără program',f.prog)}</select>
      ${hasExt?`<select data-mf="tr">${o('','Tot transportul',f.tr)}${o('own','Mașini ale firmei',f.tr)}${hasPers?o('pers','Mașini personale',f.tr):''}${hasFirm?o('ext','Firme externe',f.tr):''}${cars.map(x=>o(x.id,'Firma: '+x.name,f.tr)).join('')}</select>`:''}
      <select data-mf="loc" title="Filtru: rămân doar rutele care au oprire în localitatea aleasă">${o('','Toate localitățile de pe rute',f.loc)}${Object.keys(locs).sort((p,q)=>locs[p].localeCompare(locs[q],'ro')).map(k=>o(k,locs[k],f.loc)).join('')}</select>
      <select data-mf="seats">${o('','Toate mașinile',f.seats)}${o('free','Cu locuri libere',f.seats)}${o('full','Fără locuri libere',f.seats)}</select>
      <input type="search" data-mf="q" id="mapQ" class="grow" placeholder="Filtrează rutele după număr auto, șofer, pasager sau oprire…" value="${esc(f.q)}">
      <button class="btn" data-act="mapReset" id="mapReset">Șterge filtrele</button></div>
    <div class="panel"><div class="mapwrap"><div class="side" id="mapSide"></div><div class="mp"><div id="fleetMap"></div></div></div></div>`;
  $$('#mapFilters select').forEach(e=>{ e.style.width='auto'; e.addEventListener('change',()=>{ f[e.dataset.mf]=e.value; hartaDraw(); }); });
  $('#mapFilters input').addEventListener('input',e=>{ f.q=e.target.value; hartaDraw(); });
  const ml=$('#mapLoc'), mla=$('#mapLocAcl'), mlShow=()=>{ const d=S.settings.depot||{}, r=F.searchLoc(ml.value, d.lat!=null?d:null); ui.mAc=r; mla.classList.toggle('hidden',!r.length);
    mla.innerHTML=r.map((x,i)=>`<div data-act="mapPinPick" data-i="${i}">${esc(x.name)} <span class="small">(${esc(x.county)})</span></div>`).join(''); };
  ml.addEventListener('input',()=>{ if(!ml.value && ui.mapPin){ act.mapPinClear(); return; } mlShow(); });
  ml.addEventListener('keydown',e=>{ if(e.key==='Enter'){ e.preventDefault(); if(ui.mAc && ui.mAc.length) act.mapPinPick({dataset:{i:0}}); } else if(e.key==='Escape') mla.classList.add('hidden'); });
  $('#view').addEventListener('click',e=>{ if(!e.target.closest('#mapLocBox')) mla.classList.add('hidden'); });
  fleetMap=L.map('fleetMap',{keyboard:false}); L.tileLayer(TILE,{maxZoom:19,attribution:ATTR}).addTo(fleetMap); fleetMap._lay=L.layerGroup().addTo(fleetMap);   /* keyboard:false – altfel primul clic pe harta muta pagina si rateaza punctul */
  hartaDraw();
}
function hartaDraw(){
  if(!fleetMap) return; const list=mapList(), col={}; S.vehicles.slice().sort((a,b)=>a.id<b.id?-1:1).forEach((v,i)=>col[v.id]=COLORS[i%COLORS.length]);
  const on=list.filter(v=>!ui.hidden[v.id]), km=on.reduce((s,v)=>s+F.kmYear(v),0), total=shown().length, day=F.today();
  const femps=ui.mapEmp?mapFreeEmps(false):[];
  $('#mapSum').innerHTML=`Rute afișate: <b>${on.length}</b>${list.length<total?' din '+total:''} · total estimat <b>${F.num(km/12)} km/lună</b> (${F.num(km)} km/an)${ui.mapEmp?' · <b>'+femps.length+'</b> '+(femps.length===1?'angajat fără mașină':'angajați fără mașină'):''}`;
  $('#mapReset').style.display=mapFOn()?'':'none';
  $('#mapSide').innerHTML=list.map(v=>{ const pi=F.vehProg(v,day), fr=F.freeSeats(v); return `<div class="leg" data-act="toggleRoute" data-id="${esc(v.id)}" style="opacity:${ui.hidden[v.id]?.45:1}">
        <span class="sw" style="background:${col[v.id]}"></span><div style="flex:1"><b>${esc(F.vName(v))}</b> <span class="badge b-pr">${esc(v.project)}</span>${v.ext?' <span class="badge b-ext">extern</span>':''}${v.pers?' <span class="badge b-pers">personală</span>':''}<br><span class="small">${esc(v.driver)} · ${(v.passengers||[]).length} pasageri · ${fr>0?fr+(fr===1?' loc liber':' locuri libere'):'fără locuri libere'}${pi.name?'<br>'+esc(pi.name)+(pi.hours?' · '+esc(pi.hours):''):''}<br>${v.routeKm?F.num(v.routeKm*2,1)+' km tur-retur · '+F.fmtMin(v.routeMin)+' pe sens · '+F.num(F.kmYear(v))+' km/an':'fără rută'}</span></div>
        <button class="btn sm" data-act="openVehicle" data-id="${esc(v.id)}">${F.canEdit(v.project)?'Modifică':'Detalii'}</button></div>`; }).join('')||`<div class="empty">${total?'Nicio rută nu corespunde filtrelor.':'Nicio mașină.'}</div>`;
  const pin=ui.mapPin, pnear=pin?pinNear(pin,on):[];
  if(pin) $('#mapSide').insertAdjacentHTML('afterbegin', pinCard(pin,pnear,col,day));
  const lay=fleetMap._lay; lay.clearLayers(); const b=[], d=S.settings.depot||{}, f=mapF();
  on.forEach(v=>{ const st=v.stops||[]; if(!st.length) return;
    const pts=v.routeGeom?F.decodePoly(v.routeGeom):st.map(s=>[s.lat,s.lng]);
    if(pts.length>1) L.polyline(pts,{color:col[v.id],weight:4,opacity:.85}).addTo(lay).bindTooltip(F.vName(v)+(v.routeKm?' · '+F.num(v.routeKm,1)+' km pe sens · '+F.fmtMin(v.routeMin):''),{sticky:true});
    st.forEach(s=>{ b.push([s.lat,s.lng]); if(s.depot) return;
      const names=(v.passengers||[]).filter(p=>p.stop===sk(s)).map(p=>p.name).filter(Boolean), hit=f.loc && sk(s)===f.loc;
      L.circleMarker([s.lat,s.lng],{radius:hit?9:6,color:hit?'#002664':'#fff',weight:hit?3:2,fillColor:col[v.id],fillOpacity:1}).addTo(lay).bindTooltip('<b>'+esc(s.name)+'</b> · '+esc(F.vName(v))+(names.length?'<br>'+names.map(esc).join('<br>'):'')); }); });
  if(femps.length){ const g={}; femps.forEach(e=>{ const k=sk(e.loc); (g[k]=g[k]||{loc:e.loc, es:[]}).es.push(e); });
    const cand=on.filter(v=>F.freeSeats(v)>0 && (v.stops||[]).some(s=>!s.depot));
    Object.values(g).forEach(x=>{ const near=cand.map(v=>{ let best=null; (v.stops||[]).forEach(s=>{ if(s.depot) return; const dd=F.hav(x.loc,s); if(!best || dd<best.d) best={d:dd, s}; }); return {v, d:best.d, s:best.s}; }).filter(r=>r.d<=20).sort((p,q)=>{ const sp=x.es.some(e=>e.project===p.v.project)?0:1, sq=x.es.some(e=>e.project===q.v.project)?0:1; return sp-sq || p.d-q.d; }).slice(0,3);
      b.push([x.loc.lat,x.loc.lng]);
      const html=`<div class="mpop"><b>${esc(x.loc.name)}${x.loc.county?' ('+esc(x.loc.county)+')':''}</b> <span class="small">· ${x.es.length===1?'un angajat fără mașină':x.es.length+' angajați fără mașină'}</span>
        ${x.es.map(e=>`<div>${esc(e.name)} <span class="badge b-pr">${esc(e.project)}</span>${e.program?' <span class="small">'+esc(F.progTxt(e.program,day,e.project))+'</span>':''}</div>`).join('')}
        <div class="small" style="margin-top:8px">${near.length?'Rute afișate, cu locuri libere, în apropiere:':'Nicio rută afișată cu locuri libere la mai puțin de 20 km.'}</div>
        ${near.map(r=>{ const fr=F.freeSeats(r.v), pi=F.vehProg(r.v,day); return `<div><b>${esc(F.vName(r.v))}</b> <span class="badge b-pr">${esc(r.v.project)}</span> · ${fr===1?'1 loc liber':fr+' locuri libere'} · ${r.d<0.5?'trece prin localitate':'la '+F.num(r.d,1)+' km ('+esc(r.s.name)+')'}${pi.name?' · '+esc(pi.name):''} <button class="btn sm" data-open="${esc(r.v.id)}">Deschide</button></div>`; }).join('')}</div>`;
      L.marker([x.loc.lat,x.loc.lng],{icon:L.divIcon({className:'',html:`<div class="pinm emp">${x.es.length}</div>`,iconSize:[26,26],iconAnchor:[13,13]}), zIndexOffset:400, keyboard:false}).addTo(lay)
        .bindTooltip('<b>'+esc(x.loc.name)+'</b> · '+(x.es.length===1?esc(x.es[0].name):x.es.length+' angajați')+' fără mașină').bindPopup(html,{maxWidth:380})
        .on('popupopen',ev=>{ ev.target.closeTooltip(); ev.popup.getElement().querySelectorAll('[data-open]').forEach(bt=>bt.addEventListener('click',()=>act.openVehicle({dataset:{id:bt.dataset.open}}))); }); }); }
  F.dests().forEach((x,i)=>{ if(x.lat==null) return; b.push([x.lat,x.lng]); L.marker([x.lat,x.lng],{icon:L.divIcon({className:'',html:'<div class="pinm dep">'+(i?'D'+(i+1):'D')+'</div>',iconSize:[26,26],iconAnchor:[13,13]}), keyboard:false}).addTo(lay).bindTooltip(esc(x.name)+(i?'':' (destinația principală)')); });
  if(pin){ const pb=[[pin.lat,pin.lng]];
    pnear.slice(0,3).forEach(r=>{ pb.push([r.n.lat,r.n.lng]); if(r.n.d>=0.3) L.polyline([[pin.lat,pin.lng],[r.n.lat,r.n.lng]],{color:col[r.v.id],weight:2,opacity:.9,dashArray:'5 6'}).addTo(lay).bindTooltip(F.num(r.n.d,1)+' km în linie dreaptă până la traseul '+esc(F.vName(r.v)),{sticky:true}); });
    L.marker([pin.lat,pin.lng],{icon:L.divIcon({className:'',html:'<div class="pinm pin">★</div>',iconSize:[30,30],iconAnchor:[15,15]}), zIndexOffset:900, keyboard:false}).addTo(lay).bindTooltip('<b>'+esc(pin.name)+'</b>'+(pin.county?' ('+esc(pin.county)+')':''),{permanent:true, direction:'top', offset:[0,-14]});
    if(ui.mapKeep) fleetMap.setView(ui.mapKeep.c, ui.mapKeep.z, NA); else if(pb.length>1) fleetMap.fitBounds(L.latLngBounds(pb).pad(0.35),{maxZoom:12,animate:false}); else fleetMap.setView(pb[0],11,NA);
    return; }
  if(ui.mapKeep) fleetMap.setView(ui.mapKeep.c, ui.mapKeep.z, NA); else if(b.length>1) fleetMap.fitBounds(L.latLngBounds(b).pad(0.15),{maxZoom:13,animate:false}); else if(b.length) fleetMap.setView(b[0],11,NA); else fleetMap.setView([44.55,25.75],9,NA);
}

/* ---------- localitate cautata pe harta: rutele afisate, de la cea mai apropiata ---------- */
function pinNear(pin, on){ return on.map(v=>{ const st=v.stops||[]; if(!st.length) return null; const pts=v.routeGeom?F.decodePoly(v.routeGeom):st.map(s=>[s.lat,s.lng]), n=F.nearLine(pin,pts); let bs=null;
    st.forEach(s=>{ if(s.depot) return; const dd=F.hav(pin,s); if(!bs || dd<bs.d) bs={d:dd, s}; }); return n?{v, n, bs}:null; }).filter(Boolean).sort((p,q)=>p.n.d-q.n.d); }
function pinCard(pin, near, col, day){ const det=ui.mapDet||{};
  return `<div class="pincard"><div style="display:flex;gap:8px;align-items:center"><span class="pinm pin" style="flex:none">★</span><div style="flex:1"><b>${esc(pin.name)}</b>${pin.county?' <span class="small">('+esc(pin.county)+')</span>':''}<br><span class="small">localitate căutată · rutele rămân afișate</span></div><button class="x" data-act="mapPinClear" title="Scoate punctul de pe hartă">✕</button></div>
    ${near.length?'':'<div class="small" style="margin-top:8px">Nicio rută afișată cu traseu. Verifică filtrele.</div>'}
    ${near.slice(0,5).map(r=>{ const v=r.v, fr=F.freeSeats(v), pi=F.vehProg(v,day), x=det[v.id];
      return `<div class="pinrow"><span class="sw" style="background:${col[v.id]}"></span><div style="flex:1"><b>${esc(F.vName(v))}</b> <span class="badge b-pr">${esc(v.project)}</span> ${F.seatsOf(v)>0?`<span class="badge ${fr>0?'b-ok':'b-bad'}">${fr>0?(fr===1?'1 loc liber':fr+' locuri libere'):'fără locuri'}</span>`:'<span class="badge b-warn">locuri necompletate</span>'}<br>
        <span class="small">${r.n.d<0.7?'traseul trece prin localitate':'traseul trece la <b>'+F.num(r.n.d,1)+' km</b> în linie dreaptă'}${r.bs?' · cea mai apropiată oprire: '+esc(r.bs.s.name)+(r.bs.d>=0.7?', la '+F.num(r.bs.d,1)+' km':''):''}${pi.name?'<br>'+esc(pi.name)+(pi.hours?' · '+esc(pi.hours):''):''}</span>
        <div class="pindet">${!x?`<button class="btn sm" data-act="mapDetour" data-id="${esc(v.id)}" title="Calculează traseul mașinii cu o oprire în plus în ${esc(pin.name)} și arată cu cât se lungește drumul">Calculează ocolul</button>`
          :x.st==='run'?'<span class="small">Se calculează ocolul…</span>'
          :x.st==='err'?'<span class="small">Ocolul nu a putut fi calculat.</span>'
          :`<span class="small">Cu oprire în ${esc(pin.name)}${x.after?', după '+esc(x.after):''}: <b>${x.dkm<0.3?'fără ocol':'+'+F.num(x.dkm,1)+' km'}</b>${x.dmin>=1?' și <b>+'+F.fmtMin(x.dmin)+'</b>':''} pe sens${x.day>=1?' (≈ +'+F.num(x.day)+' km pe zi)':''}${x.src==='linie'?' · estimare în linie dreaptă':''}</span>`}</div></div></div>`; }).join('')}
    ${near.length>5?`<div class="small" style="margin-top:8px">Sunt arătate cele mai apropiate 5 rute din ${near.length} afișate.</div>`:''}</div>`; }
/* oprirea in plus se pune intre doua opriri vecine, acolo unde lungeste cel mai putin; ordinea celorlalte opriri ramane cea a rutei */
function pinInsert(stops, pin){ const st=stops.map(s=>({lat:s.lat, lng:s.lng, name:s.name})), lo=stops[0].start?1:0, hi=stops[stops.length-1].depot?st.length-1:st.length; let bi=hi, bd=Infinity;
  for(let i=lo;i<=hi;i++){ const a=st[i-1], b=st[i], add=(a?F.hav(a,pin):0)+(b?F.hav(pin,b):0)-((a&&b)?F.hav(a,b):0); if(add<bd){ bd=add; bi=i; } }
  const out=st.slice(); out.splice(bi,0,{lat:pin.lat, lng:pin.lng, name:pin.name}); return {pts:out, after:bi>0?st[bi-1].name:''}; }

/* ================= Km si alimentari ================= */
/* masinile din registru care au rute in lista afisata (proiectul ales), cu rutele lor */
function kmCars(){ const m={}, add=(c,v)=>{ (m[c.id]=m[c.id]||{c, vs:[]}).vs.push(v); }; shown().forEach(v=>{ const c=F.carOf(v); if(!c) return; add(c,v); const r=F.replacedNow(c); if(r) add(r,v); }); return Object.keys(m).map(k=>m[k]).sort((a,b)=>a.vs[0].project.localeCompare(b.vs[0].project) || a.c.plate.localeCompare(b.c.plate)); }
/* de cand se arata citirile: ultimele 120 de zile sau, la alegere, de la o luna mai veche */
const kmFrom=()=>{ const t=new Date(); t.setDate(t.getDate()-F.LOG_DAYS); const d=F.iso(t); return (ui.kmFrom && ui.kmFrom+'-01'<d)?ui.kmFrom+'-01':d; };
const monthsFrom=ym=>{ const out=[], now=F.today().slice(0,7); for(let m=ym, g=0; m<=now && g<120; m=F.monthAdd(m,1), g++) out.push(m); return out; };
function kmFeed(cars){ const from=kmFrom(), out=[];
  cars.forEach(x=>F.odoFeed(x.c, from).forEach(r=>out.push(Object.assign({car:x.c}, r)))); return out.sort((a,b)=>a.date<b.date?1:a.date>b.date?-1:(b.odo||0)-(a.odo||0)); }
const feedSrc=r=>r.src==='citire'?'citire de km':r.src==='alimentare'?'fișierul de alimentări':(r.liters>0?'alimentare scrisă aici':'citire scrisă aici');
function viewKm(){
  const all=kmCars(), now=F.today().slice(0,7), tol=F.kmTol(); if(ui.kmVehicle && !all.some(x=>x.c.id===ui.kmVehicle)) ui.kmVehicle='';
  const from=kmFrom(), loading=needMonths(monthsFrom(F.prevMonth(from.slice(0,7))), 'km'), mBad=ui.mBad;
  const cars=all.filter(x=>!ui.kmVehicle || x.c.id===ui.kmVehicle), editable=all.filter(x=>F.canEditCars() && x.vs.some(v=>F.canEdit(v.project))), rows=kmFeed(cars), nIgn=rows.filter(r=>r.ign).length;
  $('#view').innerHTML=`<div class="bar">${projChips()}<select id="kmV" style="width:auto"><option value="">Toate mașinile</option>${all.map(x=>`<option value="${esc(x.c.id)}" ${ui.kmVehicle===x.c.id?'selected':''}>${esc(x.c.plate)} · ${esc(x.vs.map(v=>v.driver).filter(Boolean).join(', '))}</option>`).join('')}</select>
      <label style="margin:0" title="Implicit se arată ultimele ${F.LOG_DAYS} de zile. Alege o lună mai veche ca să vezi și citirile de atunci; se încarcă doar atunci.">Arată de la luna</label><input type="month" id="kmFromM" value="${esc(ui.kmFrom||'')}" max="${esc(F.today().slice(0,7))}" style="width:auto">${ui.kmFrom?'<button class="btn sm" data-act="kmFromClear" title="Înapoi la ultimele '+F.LOG_DAYS+' de zile">✕</button>':''}${loading?'<span class="small">se încarcă lunile mai vechi…</span>':''}
      <span class="grow"></span><button class="btn" data-act="csvKm">Export Excel (CSV)</button></div>
    ${mBad?'<div class="note warn" id="mBad">Citirile mai vechi nu au putut fi încărcate, deci lista și calculele de mai jos pot fi incomplete pentru lunile dinainte. Verifică legătura la internet. <button class="btn sm" data-act="mRetry">Încearcă din nou</button></div>':''}
    ${editable.length?`<div class="panel pad" style="margin-bottom:14px" id="kmForm"><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;align-items:end">
      <div><label>Mașină</label><select id="lV">${editable.map(x=>`<option value="${esc(x.c.id)}" ${ui.kmVehicle===x.c.id?'selected':''}>${esc(x.c.plate)}</option>`).join('')}</select></div>
      <div><label>Data</label><input type="date" id="lD" value="${F.today()}" max="${F.today()}"></div>
      <div><label>Km la bord</label><input type="number" id="lO" min="0" step="1"></div>
      <div><label>Litri alimentați (opțional)</label><input type="number" id="lL" min="0" step="0.01"></div>
      <div><label>Cost, lei (opțional)</label><input type="number" id="lC" min="0" step="0.01"></div>
      <div><label>Observații</label><input type="text" id="lN"></div>
      <div><button class="btn pri" data-act="addLog" style="width:100%">Adaugă</button></div></div>
      <div class="small" style="margin-top:8px">Doar km, fără litri și cost = <b>citire de kilometraj</b>, la fel ca „+ km” din Mașini; este luată ca sigură în calcule. Cu litri sau cost = <b>alimentare</b> scrisă de mână, pentru mașinile care nu apar în fișierul lunar de alimentări.</div></div>`:''}
    <div class="panel scroll" style="margin-bottom:14px"><table id="kmSum"><thead><tr><th>Mașină</th><th>Proiect</th><th class="n">Ultimul km la bord</th><th class="n">Km reali / lună</th><th class="n">Km estimați / lună</th><th class="n">Diferență</th><th class="n">Consum real</th><th class="n">Carburant</th></tr></thead><tbody>
      ${cars.map(x=>{ const c=x.c, last=F.odoLast(c), n=F.kmNow(c), k=n.k, est=F.carKmMonth(c,n.ym), pct=(k.ok && est>0)?(k.kmMonth-est)/est*100:null, fr=F.fuelReal(c,n.ym), pj=Array.from(new Set(x.vs.map(v=>v.project)));
        return `<tr><td><b>${esc(c.plate)}</b> <span class="small">${esc(x.vs.map(v=>v.driver).filter(Boolean).join(', '))}</span>${rentBadges(c)?' '+rentBadges(c):''}</td><td>${pj.map(p=>`<span class="badge b-pr">${esc(p)}</span>`).join(' ')}</td>
        <td class="n">${last?`${F.num(last.odo)}<br><span class="small">${F.fmtDate(last.date)} · ${last.src==='citire'?'citire':last.src==='alimentare'?'alimentare':'scrisă aici'}</span>`:'—'}</td>
        <td class="n">${k.ok?`<b>${F.num(k.kmMonth)}</b>${k.ign?` <span class="badge b-warn" title="Citiri care nu se potrivesc cu celelalte; nu intră în calcul">${k.ign===1?'1 citire ignorată':k.ign+' citiri ignorate'}</span>`:''}<br><span class="small">${ymTxt(n.ym)}: ${F.num(k.km)} km în ${k.wd} zile lucr.</span>`:(k.bad?`<span class="badge b-bad" title="Kilometrii de bord din ${ymTxt(n.ym)} sunt scriși greșit și nu pot fi folosiți; în Costuri luna se ia după estimare.">km de bord de verificat</span>`:`—${k.why?'<br><span class="small">'+esc(k.why)+'</span>':''}`)}</td>
        <td class="n">${est?F.num(est):'—'}</td>
        <td class="n">${pct!=null?`<span class="badge ${Math.abs(pct)<=tol?'b-ok':'b-warn'}">${pct>0?'+':''}${F.num(pct)}%</span>`:'—'}</td>
        <td class="n">${(k.ok && k.cons)?F.num(k.cons,1)+' l/100 km':'—'}</td>
        <td class="n">${fr.cost?`${F.num(fr.cost,2)} lei<br><span class="small">${ymTxt(n.ym)} · ${fr.n===1?'o alimentare':fr.n+' alimentări'}</span>`:'—'}</td></tr>`; }).join('')||'<tr><td colspan="8" class="empty">Nicio mașină.</td></tr>'}
    </tbody></table></div>
    ${nIgn?`<div class="note warn">${nIgn===1?'O citire este ignorată în calcule, pentru că nu se potrivește':nIgn+' citiri sunt ignorate în calcule, pentru că nu se potrivesc'} cu celelalte (kilometrii scad, sar prea mult sau dau un consum imposibil). ${nIgn===1?'Apare tăiată':'Apar tăiate'} în lista de mai jos.${F.isAdmin()?' Cele din fișierul de alimentări se corectează în Costuri, din fereastra mașinii.':''}</div>`:''}
    <div class="panel scroll"><table id="kmList"><thead><tr><th>Data</th><th>Mașină</th><th class="n">Km la bord</th><th class="n">Km de la citirea dinainte</th><th class="n">Litri</th><th class="n">Consum</th><th class="n">Cost</th><th>Sursă</th><th>Observații</th><th>Introdus de</th><th></th></tr></thead><tbody>
      ${rows.map(r=>{ const del=r.src==='citire'?F.canEditCars():(r.src==='jurnal' && r.logId && F.canEdit(r.project));
        return `<tr${r.ign?' style="color:var(--mute)"':''}><td class="nw">${F.fmtDate(r.date)}${r.time?' <span class="small">'+esc(r.time)+'</span>':''}</td><td><b>${esc(r.car.plate)}</b></td><td class="n">${r.odo?(r.ign?'<s>'+F.num(r.odo)+'</s>':F.num(r.odo)):'—'}</td>
        <td class="n">${r.ign?'<span class="badge b-bad">ignorată</span>':(r.diff!=null?F.num(r.diff):'—')}</td><td class="n">${r.liters?F.num(r.liters,2):'—'}</td><td class="n">${r.cons!=null?F.num(r.cons,1)+' l/100':'—'}</td><td class="n">${r.cost?F.num(r.cost,2)+' lei':'—'}</td>
        <td class="small">${feedSrc(r)}</td><td>${esc(r.note)}</td><td class="small">${esc(r.by)}</td>
        <td>${del?(r.src==='citire'?`<button class="x" data-act="delReading" data-car="${esc(r.car.id)}" data-d="${esc(r.date)}" title="Șterge citirea">✕</button>`:`<button class="x" data-act="delLog" data-id="${esc(r.logId)}" title="Șterge">✕</button>`):''}</td></tr>`; }).join('')||'<tr><td colspan="11" class="empty">Nu există citiri de kilometraj sau alimentări '+(ui.kmFrom?'din '+ymTxt(from.slice(0,7))+' până azi':'în ultimele '+F.LOG_DAYS+' de zile')+'.</td></tr>'}
    </tbody></table></div>
    <p class="small">Aici se adună toate citirile de km ale mașinilor: cele scrise de mână (aici sau din Mașini, „+ km”)${F.isAdmin()?', alimentările din fișierul lunar importat în Costuri':''} și alimentările scrise aici. Calculul este același ca în Flotă și Costuri.<br>
    <b>Km reali pe lună</b> = km dintre prima și ultima citire bună a lunii (sau de la ultima citire din luna dinainte), aduși la zilele lucrătoare ale lunii. Este arătată cea mai recentă lună cu citiri, din ultimele trei. <b>Consumul</b> se socotește între două alimentări, de la plin la plin.<br>
    Sunt afișate citirile ${ui.kmFrom?'din '+ymTxt(from.slice(0,7))+' până azi':'din ultimele '+F.LOG_DAYS+' de zile'}; cu „Arată de la luna” vezi și altele mai vechi.${F.isAdmin()?'':' Alimentările din fișierul lunar și costurile lor sunt vizibile doar administratorilor.'}</p>`;
  $('#kmV').addEventListener('change',e=>{ ui.kmVehicle=e.target.value; ui.dirty=false; render(); });
  $('#kmFromM').addEventListener('change',e=>{ const v=e.target.value; setTimeout(()=>{ ui.kmFrom=v||''; ui.mFail=''; ui.dirty=false; render(); },0); });
  const f=$('#kmForm'); if(f) f.addEventListener('input',()=>{ ui.dirty=true; });
}

/* Salveaza o citire de km pe masina (car.odoLog). Intoarce true daca s-a salvat. old = data citirii pe care o inlocuieste (la modificare). */
async function odoSave(c, d, tm, km, old, note){
  if(!d || d>F.today()){ toast('Alege data la care mașina avea acești km (cel mult azi).',true); return false; }
  if(!(km>0) || km!==Math.round(km)){ toast('Scrie kilometrajul de bord, ca număr întreg.',true); return false; }
  const same=(c.odoLog||[]).find(x=>x.date===d); if(same && old!==d && !confirm('Există deja o citire în '+F.fmtDate(d)+' ('+F.num(same.odo)+' km). O înlocuiesc?')) return false;
  const oth=F.odoAll(c).filter(x=>!(x.src==='citire' && (x.date===d || x.date===old)) && !x.ign), man=oth.filter(x=>x.src==='citire'), pm=man.filter(x=>x.date<d).pop(), nm=man.find(x=>x.date>d);
  if(pm && km<pm.odo){ toast('Kilometrajul e mai mic decât citirea introdusă pentru '+F.fmtDate(pm.date)+' ('+F.num(pm.odo)+' km).',true); return false; }
  if(nm && km>nm.odo){ toast('Kilometrajul e mai mare decât citirea introdusă pentru '+F.fmtDate(nm.date)+' ('+F.num(nm.odo)+' km).',true); return false; }
  const cl=oth.filter(x=>x.src!=='citire' && ((x.date<d && x.odo>km) || (x.date>d && x.odo<km)));
  if(cl.length && !confirm('Citirea nu se potrivește cu '+(cl.length===1?'kilometrajul de la alimentarea din '+F.fmtDate(cl[0].date)+' ('+F.num(cl[0].odo)+' km)':cl.length+' kilometraje scrise la alimentări')+'.\n\nDacă citirea ta este cea bună, '+(cl.length===1?'acela va fi ignorat':'acelea vor fi ignorate')+' în calcule până sunt corectate. Salvez?')) return false;
  const pv=oth.filter(x=>x.date<d && x.odo<=km).pop();
  if(pv){ const days=Math.max(1, Math.round((Date.parse(d)-Date.parse(pv.date))/86400000)); if((km-pv.odo)/days>1200 && !confirm('Ar însemna '+F.num(km-pv.odo)+' km în '+days+(days===1?' zi':' zile')+' de la citirea dinainte. Salvez oricum?')) return false; }
  const prev=(c.odoLog||[]).find(x=>x.date===(old||d)), rec={date:d, odo:km, by:S.user.name, at:Date.now()}; if(tm) rec.time=tm; const nt=note===undefined?(prev&&prev.note)||'':note; if(nt) rec.note=nt;
  const log=(c.odoLog||[]).filter(x=>x.date!==d && x.date!==old).concat([rec]).sort((a,b)=>a.date<b.date?-1:1).slice(-200);
  try{ await DB.saveCarOdo(c.id, log); (S.cars.find(x=>x.id===c.id)||{}).odoLog=log; return true; }catch(e){ fail(e); return false; }
}

/* cand o masina inchiriata pleaca de pe ultima ei ruta, tinem minte km pe zi, ca estimarea din lunile inchirierii sa ramana in Costuri */
async function rentKeep(old, newPlate){ const c=(old && !F.noReg(old))?S.cars.find(x=>x.id===F.plateId(old.plate)):null; if(!c || !c.rent || F.plateId(newPlate||'')===c.id || !F.canEditCars()) return;
  if(F.carVehicles(c).some(v=>v.id!==old.id)) return; const d=Math.round(F.kmDayOf([old])*10)/10; if(!(d>0) || d===c.rentKmDay) return;
  try{ await DB.saveCar(Object.assign({}, c, {rentKmDay:d})); c.rentKmDay=d; }catch(e){ console.error(e); } }

/* ================= Masini (registru) ================= */
/* Din 1.22.0 registrul nu mai este completat singur din rute: o rută cu o mașină care lipsește din registru este semnalată în Flotă și în „De făcut”. */
// pasagerii si soferii scrisi de mana in versiunile vechi trec in lista de angajati (o singura data)
function migratePeople(){
  if(!S.peopleLoaded || !S.carsLoaded || !F.canEditAny()) return; ui.mig2=ui.mig2||{}; const created=[], saves=[];
  const find=(proj,name)=>S.emps.concat(created).find(e=>e.project===proj && F.norm(e.name)===F.norm(name));
  S.vehicles.forEach(v=>{ if(ui.mig2[v.id] || !F.canEdit(v.project)) return; let ch=false; const nv=JSON.parse(JSON.stringify(v));
    (nv.passengers||[]).forEach(p=>{ const nm=String(p.name||'').trim(); if(p.empId || !nm) return; let e=find(v.project,nm);
      if(!e){ const s=(nv.stops||[]).find(x=>sk(x)===p.stop && !x.depot); e={id:F.uid(), project:v.project, name:nm, loc:locOf(s), program:'', note:''}; created.push(e); }
      p.empId=e.id; ch=true; });
    const dn=String(nv.driver||'').trim();
    if(dn && !nv.driverEmpId && !nv.ext){ let e=find(v.project,dn); if(!e){ const s=(nv.stops||[]).find(x=>x.start); e={id:F.uid(), project:v.project, name:dn, loc:locOf(s)||locOf(F.driverLoc(F.carOf(v))), program:'', note:''}; created.push(e); } nv.driverEmpId=e.id; ch=true; }
    if(ch){ ui.mig2[v.id]=1; saves.push(nv); } });
  if(!saves.length) return;
  (async()=>{ try{ if(created.length) await DB.bulkEmps(created);
      for(const nv of saves){ await DB.saveVehicle(nv, nv.project); const c=F.carOf(nv);
        if(c && c.driver && !c.driverEmpId && nv.driverEmpId && F.norm(c.driver)===F.norm(nv.driver) && F.canEditCars()){ const e=S.emps.concat(created).find(x=>x.id===nv.driverEmpId); await DB.saveCar(Object.assign({}, c, {driverEmpId:nv.driverEmpId, driverLoc:e?locOf(e.loc):null})); } }
    }catch(e){ console.error(e); } })();
}
const carsOfProj=()=>S.cars.filter(c=>!ui.proj || F.carProjects(c).indexOf(ui.proj)>=0);
function carRows(){ const q=F.norm(ui.qc||''), f=ui.carF||''; return carsOfProj().filter(c=>{ const st=F.rentState(c), out=F.isOut(c); return f==='old'?st==='predat':(f==='out'?out:(st!=='predat' && !out && (f!=='rent' || F.isRent(c)) && (f!=='itp' || (!F.isRent(c) && F.itpBadge(c.itp).cls!=='b-ok')) && (f!=='ctr' || (!F.isRent(c) && (d=>d!=null && d<=30)(F.daysTo((F.costOf(c.id)||{}).to)))))); }).filter(c=>!q || F.norm(c.plate+' '+(c.model||'')+' '+(c.driver||'')+' '+(c.project||'')+' '+(c.rent?'inchiriata '+(c.rentFirm||''):'')+' '+(c.out?'scoasa din flota '+(c.outNote||''):'')+' '+F.carRoutes(c,true).map(v=>v.driver+' '+v.project).join(' ')).indexOf(q)>=0).sort((a,b)=>a.plate.localeCompare(b.plate)); }
function viewMasini(){
  const adm=F.isAdmin(), inPr=carsOfProj(), cars=inPr.filter(F.carActive), nOld=inPr.filter(c=>F.rentState(c)==='predat').length, nOut=inPr.filter(c=>F.isOut(c)).length, rents=cars.filter(F.isRent), soon=rents.filter(c=>F.rentState(c)==='activ' && F.daysTo(c.rentTo)<=F.RENT_WARN).length, now=F.today().slice(0,7);
  const ids=new Set(cars.filter(c=>!F.isRent(c)).map(c=>c.id)), free=cars.filter(c=>!F.carRoutes(c,true).length).length, itp=cars.filter(c=>!F.isRent(c) && F.itpBadge(c.itp).cls!=='b-ok').length, noPr=cars.filter(c=>!F.carProjects(c).length).length;
  const nCtr=adm?S.costs.filter(c=>ids.has(c.id)).filter(c=>{ const d=F.daysTo(c.to); return d!=null && d<=30; }).length:0;
  if((ui.carF==='old' && !nOld) || (ui.carF==='rent' && !rents.length) || (ui.carF==='out' && !nOut) || (ui.carF==='itp' && !itp) || (ui.carF==='ctr' && !nCtr)) ui.carF='';
  const cost=cars.reduce((s,c)=>s+F.carRate(c,now),0), exp=S.costs.filter(c=>ids.has(c.id)).filter(c=>{ const d=F.daysTo(c.to); return d!=null && d<=90; }).length;
  $('#view').innerHTML=`<div class="cards">
      <div class="card"><div class="k">${ui.proj?'Mașini în '+esc(ui.proj):'Mașini în registru'}</div><div class="v">${cars.length}</div>${(!ui.proj && noPr)?`<div class="s">${noPr} fără proiect</div>`:''}</div>
      <div class="card"><div class="k">Fără rută</div><div class="v">${free}</div></div>
      <div class="card"><div class="k">ITP de urmărit</div><div class="v" style="color:${itp?'var(--bad)':'inherit'}">${itp}</div><div class="s">lipsă, expirat sau sub 30 de zile</div></div>
      ${(rents.length||nOld)?`<div class="card"><div class="k">Închiriate acum</div><div class="v" style="color:${soon?'var(--bad)':'inherit'}">${rents.filter(c=>F.rentState(c)==='activ').length}</div><div class="s">${soon?(soon===1?'una se termină':soon+' se termină')+' în cel mult '+F.RENT_WARN+' zile':(nOld?(nOld===1?'una predată':nOld+' predate')+', păstrate în istoric':'pe termen scurt')}</div></div>`:''}
      ${adm?`<div class="card"><div class="k">Rate lunare, total</div><div class="v">${F.num(cost)}</div><div class="s">lei în luna aceasta, fără carburant${rents.length?'; chiriile, pe zilele de închiriere':''}</div></div>
      <div class="card"><div class="k">Contracte care expiră</div><div class="v" style="color:${exp?'var(--bad)':'inherit'}">${exp}</div><div class="s">în următoarele 90 de zile sau expirate</div></div>`:''}</div>
    <div class="bar">${projChips()}${itp?`<button class="chip ${ui.carF==='itp'?'on':''}" data-act="carF" data-x="itp" title="ITP lipsă, expirat sau care expiră în cel mult 30 de zile">ITP de urmărit (${itp})</button>`:''}${nCtr?`<button class="chip ${ui.carF==='ctr'?'on':''}" data-act="carF" data-x="ctr" title="Contracte care expiră în cel mult 30 de zile sau au expirat">Contracte care expiră (${nCtr})</button>`:''}${rents.length?`<button class="chip ${ui.carF==='rent'?'on':''}" data-act="carF" data-x="rent">Închiriate (${rents.length})</button>`:''}${nOld?`<button class="chip ${ui.carF==='old'?'on':''}" data-act="carF" data-x="old" title="Mașini închiriate a căror perioadă s-a încheiat; rămân aici pentru istoric">Predate (${nOld})</button>`:''}${nOut?`<button class="chip ${ui.carF==='out'?'on':''}" data-act="carF" data-x="out" title="Mașini care au ieșit din flotă; rămân în registru, ca lunile trecute din Costuri să nu se schimbe">Scoase din flotă (${nOut})</button>`:''}<input type="search" id="qc" class="grow" placeholder="Caută după număr, model, șofer sau proiect…" value="${esc(ui.qc||'')}">
      <button class="btn" data-act="csvCars">Export Excel (CSV)</button>${F.canEditCars()?'<button class="btn" data-act="tpl" data-k="cars">Șablon Excel</button><label class="btn">Import Excel<input type="file" accept=".xlsx" data-imp="cars" style="display:none"></label><button class="btn pri" data-act="newCar">+ Mașină nouă</button>':''}</div>
    <div class="panel scroll" id="ctable"></div>
    <p class="small">Proiectul unei mașini se alege din fereastra ei sau din importul Excel. Dacă nu este ales, în listă apare proiectul rutei pe care merge mașina.<br>
    <b>O mașină care pleacă din flotă</b> nu se șterge: ${adm?'completezi „Scoasă din flotă” în fereastra ei':'un administrator completează „Scoasă din flotă”'}. Rămâne în registru la „Scoase din flotă”, cu tot istoricul, dar nu mai poate fi aleasă pe rute. Ștergerea este doar pentru mașini introduse din greșeală.<br>
    <b>Mașini închiriate pe termen scurt:</b> ${adm?'se marchează din fereastra mașinii, la „Contract”':'le marchează un administrator'}. Nu li se urmărește ITP-ul, iar după sfârșitul perioadei trec la „Predate” și nu mai pot fi alese pe rute. O închiriată care înlocuiește o mașină aflată în service merge pe rutele aceleia, fără să schimbi ruta.</p>
    ${adm?'<p class="small">Km contractuali, perioada, rata lunară și limita cardului sunt vizibile doar administratorilor. Costul pe lună = rata + carburantul estimat din rută pentru luna curentă; rata intră doar în perioada contractului, pe zile în lunile incomplete. Comparația cu alimentările reale este în pagina „Costuri”.</p>':''}`;
  $('#qc').addEventListener('input',e=>{ ui.qc=e.target.value; carTable(); }); carTable();
}
/* etichete pentru o masina inchiriata sau pentru una aflata in service si inlocuita de o inchiriata */
function rentBadges(c){ if(!c) return ''; const st=F.rentState(c), left=st==='activ'?F.daysTo(c.rentTo):null, r=F.replacedNow(c), per=F.fmtDate(c.rentFrom)+' – '+F.fmtDate(c.rentTo);
  if(st==='activ') return `<span class="badge b-rent" title="Închiriată${c.rentFirm?' de la '+esc(c.rentFirm):''}, ${per}">închiriată</span>${(left!=null && left<=F.RENT_WARN)?` <span class="badge b-warn" title="Închirierea se termină la ${F.fmtDate(c.rentTo)}">${left<=0?'ultima zi':left===1?'mai e o zi':'mai sunt '+left+' zile'}</span>`:''}`;
  if(st==='viitor') return `<span class="badge b-rent" title="${per}">închiriată din ${F.fmtDate(c.rentFrom)}</span>`;
  if(st==='predat') return `<span class="badge b-bad" title="Închirierea s-a încheiat la ${F.fmtDate(c.rentTo)}">închiriere încheiată</span>`;
  return r?`<span class="badge b-warn" title="Mașina este în service; pe rutele ei merge ${esc(r.plate)} (închiriată) până la ${F.fmtDate(r.rentTo)}">în service · merge ${esc(r.plate)}</span>`:''; }
const odoSrc={citire:'citire de km introdusă de mână', alimentare:'alimentare din fișierul lunar', jurnal:'din „Km și alimentări”'};
function openOdo(id, edit){
  const c=S.cars.find(x=>x.id===id); if(!c) return; const all=F.odoAll(c), last=F.odoLast(c), can=F.canEditCars(), nIgn=all.filter(x=>x.ign).length;
  const e=(can && edit)?(c.odoLog||[]).find(x=>x.date===edit):null; let pg=null; const info=all.map(r=>{ const d=(pg && !r.ign)?r.odo-pg.odo:null; if(!r.ign) pg=r; return {r, d}; }), rows=info.slice(-14).reverse();
  modalEl.innerHTML=`<div class="ov"><div class="modal" style="max-width:680px"><div class="mh"><h2>${esc(c.plate)} – kilometraj</h2><button class="x" data-act="closeModal">✕</button></div>
    <div class="mb" data-cid="${esc(c.id)}" data-edit="${e?esc(e.date):''}">
      ${can?`<div class="g3"><div class="fld"><label>Data la care mașina avea acești km</label><input type="date" id="oDate" value="${e?esc(e.date):F.today()}" max="${F.today()}"></div>
        <div class="fld"><label>Ora (opțional)</label><input type="time" id="oTime" value="${e?esc(e.time||''):''}"></div>
        <div class="fld"><label>Km bord</label><input type="number" id="oKm" min="1" step="1" value="${e?esc(e.odo):''}" placeholder="${last?'ex. '+F.num(last.odo):'ex. 61600'}"></div></div>
      <div class="small" style="margin:-4px 0 12px">${e?'Modifici citirea din <b>'+F.fmtDate(e.date)+'</b>. ':''}${last?'Ultima citire bună: <b>'+F.num(last.odo)+' km</b> la '+F.fmtDate(last.date)+' ('+odoSrc[last.src]+').':'Mașina nu are încă nicio citire de km.'} Poți scrie și o citire mai veche: alege data ei. Citirile de aici sunt luate ca sigure: o alimentare cu km care nu se potrivesc cu ele este ignorată în calcule.</div>`:''}
      ${nIgn?`<div class="note warn">${nIgn===1?'O citire de la alimentări este ignorată':nIgn+' citiri de la alimentări sunt ignorate'}: nu se potrivesc cu celelalte (kilometrii scad, sar prea mult sau dau un consum imposibil). Un administrator le poate corecta în Costuri, din fereastra mașinii.</div>`:''}
      <div class="panel scroll" style="max-height:44vh"><table id="odoT"><thead><tr><th>Data</th><th class="n">Km bord</th><th class="n">Km de la citirea dinainte</th><th>Sursă</th><th></th></tr></thead><tbody>
      ${rows.map(x=>{ const r=x.r, d=x.d;
        return `<tr${r.ign?' style="color:var(--mute)"':''}><td class="nw">${F.fmtDate(r.date)}${r.time?' <span class="small">'+esc(r.time)+'</span>':''}</td><td class="n">${r.ign?'<s>'+F.num(r.odo)+'</s>':'<b>'+F.num(r.odo)+'</b>'}</td><td class="n">${r.ign?'<span class="badge b-bad">ignorată</span>':(d==null?'—':(d<0?`<span class="badge b-bad">${F.num(d)}</span>`:F.num(d)))}</td><td class="small">${esc(odoSrc[r.src])}${r.by?' · '+esc(r.by):''}</td><td class="nw">${(can && r.src==='citire')?`<button class="btn sm" data-act="editOdoRead" data-d="${esc(r.date)}" title="Modifică data, ora sau kilometrii">Modifică</button> <button class="x" data-act="delOdoRead" data-d="${esc(r.date)}" title="Șterge citirea">✕</button>`:''}</td></tr>`; }).join('')||'<tr><td colspan="5" class="empty">Nicio citire.</td></tr>'}
      </tbody></table></div>
      ${all.length>14?`<p class="small">Sunt afișate ultimele 14 citiri din ${all.length}.</p>`:''}</div>
    <div class="mf"><span style="flex:1"></span>${can?`${e?'<button class="btn" data-act="editOdoRead" data-d="">Renunță la modificare</button>':''}<button class="btn pri" data-act="saveOdoRead">${e?'Salvează modificarea':'Salvează citirea'}</button>`:''}<button class="btn" data-act="closeModal">Închide</button></div></div></div>`;
  const k=$('#oKm'); if(k){ k.focus(); k.addEventListener('keydown',ev=>{ if(ev.key==='Enter'){ ev.preventDefault(); act.saveOdoRead(); } }); }
}
function carTable(){
  const adm=F.isAdmin(), list=carRows(), now=F.today().slice(0,7);
  if(!list.length){ $('#ctable').innerHTML='<div class="empty">'+(S.cars.length?'Nicio mașină nu corespunde căutării sau proiectului ales.':'Registrul de mașini este gol.')+'</div>'; return; }
  $('#ctable').innerHTML=`<table><thead><tr><th title="Număr auto, model, locuri și șoferul implicit">Mașină</th><th>Proiect</th><th>ITP</th><th class="n">Km bord</th><th>Rută</th><th class="n" title="${adm?'Km estimați din rută pe an și, dedesubt, km din contract':'Km estimați din rută pe an'}">Km pe an</th>
    ${adm?'<th title="Perioada contractului și rata lunară">Contract</th><th class="n" title="Rata lunii + carburantul estimat din rută; dedesubt, cardul de carburant în luna aceasta">Cost pe lună</th>':''}</tr></thead><tbody>
    ${list.map(c=>{ const vs=F.carRoutes(c,true), it=F.itpBadge(c.itp), est=vs.reduce((s,v)=>s+F.kmYear(v),0), k=F.costOf(c.id)||{}, ky=F.kmContractYear(k), dz=F.daysTo(k.to), fuel=F.fuelThisMonth(c), lim=Number(k.cardLimit)||0, fe=F.fuelEst(c,now), od=F.odoLast(c), odAge=od?F.daysTo(od.date):null;
      const rent=F.isRent(c), out=F.isOut(c), rb=rentBadges(c), rf=F.rentFor(c), rn=F.replacedNow(c), used=rent?F.rentKmUsed(c):null, rate=F.carRate(c,now), onR=(out || (rent && F.rentState(c)==='predat')) && F.carVehicles(c).length;
      const kmc=!adm?'':(rent?(Number(k.kmContract)>0?`${used!=null?F.num(used):'—'} din ${F.num(k.kmContract)} incluși${used!=null?` <span class="badge ${used<=k.kmContract?'b-ok':'b-bad'}">${F.num(used/k.kmContract*100)}%</span>`:''}${used==null?'<br>lipsesc citirile de km':''}`:(used!=null?F.num(used)+' făcuți în închiriere':'')):(ky?'<span title="Km din contract, pe an">contract '+F.num(ky)+'</span>'+(est?`<br><span class="badge ${est<=ky?'b-ok':'b-warn'}" title="Km estimați din rută față de km din contract, pe an">${F.num(est/ky*100)}%</span>`:''):''));
      return `<tr class="${F.canEditCars()?'click':''}" data-act="${F.canEditCars()?'editCar':''}" data-id="${esc(c.id)}"${out?' style="color:var(--mute)"':''}><td class="cw"><b class="nw">${esc(c.plate)}</b>${rb?'<br>'+rb:''}${c.out?`<br><span class="badge ${out?'b-bad':'b-warn'}" title="${esc(c.outNote||'')}">${out?'scoasă din flotă din ':'iese din flotă la '}${F.fmtDate(c.out)}</span>`:''}<br><span class="small mdl">${esc(c.model||'fără model')} · ${Number(c.seats)||0} locuri</span>${c.driver?`<br><span class="small drv" title="Șoferul implicit: devine șoferul rutei când mașina este pusă pe o rută">șofer implicit: ${esc(c.driver)}</span>`:''}</td>
        <td class="nw">${c.project?`<span class="badge b-pr">${esc(c.project)}</span>`:(vs.length?Array.from(new Set(vs.map(v=>v.project))).map(p=>`<span class="badge b-pr" title="Proiectul rutei pe care merge mașina; pe mașină nu este ales încă unul">${esc(p)}</span>`).join(' '):'<span class="badge b-warn">fără proiect</span>')}</td>
        <td>${(rent||out)?`<span class="small" title="${rent?'La mașinile închiriate ITP-ul ține de firma de închirieri':'Mașina nu mai este în flotă'}">nu se urmărește</span>`:`<span class="badge ${it.cls}">${esc(it.txt)}</span>`}</td><td class="n nw">${od?`<b>${F.num(od.odo)}</b><br><span class="small" title="${esc(odoSrc[od.src])}">${F.fmtDate(od.date)}${(odAge!=null && odAge<-45 && !out)?' <span class="badge b-warn">vechi</span>':''}</span>`:'<span class="small">—</span>'}${F.canEditCars()?`${od?'<br>':' '}<button class="btn sm" data-act="openOdo" data-id="${esc(c.id)}" title="Adaugă kilometrajul la zi" style="margin-top:3px">+ km</button>`:''}</td><td class="cw">${vs.length?vs.map(v=>`<span class="badge b-pr">${esc(v.project)}</span> ${esc(v.driver)}`).join('<br>'):'<span class="small">fără rută</span>'}${(rf && F.rentState(c)!=='predat')?`<br><span class="small">${F.rentState(c)==='viitor'?'va merge':'merge'} în locul <b>${esc(rf.plate)}</b></span>`:''}${rn?`<br><span class="small">acum merge <b>${esc(rn.plate)}</b>, până la ${F.fmtDate(rn.rentTo)}</span>`:''}${onR?`<br><span class="badge b-bad" title="${out?'Mașina a ieșit din flotă':'Închirierea s-a încheiat'}, dar este încă trecută pe rută. Deschide ruta din Flotă și alege altă mașină.">încă pe rută</span>`:''}</td>
        <td class="n nw">${est?'<b>'+F.num(est)+'</b>':'—'}${kmc?'<br><span class="small">'+kmc+'</span>':''}</td>
        ${adm?`<td class="cw">${rent?`${c.rentFirm?esc(c.rentFirm)+'<br>':''}<span class="nw per">${F.fmtDate(c.rentFrom)} – ${F.fmtDate(c.rentTo)}</span>`:((k.from||k.to)?'<span class="nw per">'+(k.from?F.fmtDate(k.from):'…')+' – '+(k.to?F.fmtDate(k.to):'…')+'</span>'+(dz!=null&&dz<=90&&!out?`<br><span class="badge ${dz<0?'b-bad':'b-warn'}">${dz<0?'expirat':'mai sunt '+dz+' zile'}</span>`:''):'<span class="small">fără perioadă</span>')}${k.costMonth?`<br><span class="small">${rent?'chirie':'rată'} <b>${F.num(k.costMonth)}</b> lei pe lună</span>`:''}</td>
        <td class="n" title="${rent?'chiria pentru zilele de închiriere din luna aceasta + carburant estimat din rută':'rata lunii (doar zilele din perioada contractului) + carburant estimat din rută'}">${(rate||fe)?'<b>'+F.num(rate+fe)+'</b> lei':'—'}${rent?'':(lim?`<br><span class="small">card ${F.num(fuel)} / ${F.num(lim)} lei</span><br><span class="badge ${fuel<=lim?'b-ok':'b-bad'}" title="Cât din limita cardului de carburant s-a folosit în luna aceasta">${F.num(fuel/lim*100)}%</span>`:(fuel?`<br><span class="small">card ${F.num(fuel)} lei</span>`:''))}</td>`:''}</tr>`; }).join('')}</tbody></table>`;
}
function carDrvInfo(){
  const d=ui.carDrv, e=empById(d.empId), el=e?locOf(e.loc):null, isNew=!!String(d.name||'').trim() && !d.empId, editable=F.visibleProjects().filter(F.canEdit);
  if(isNew && !d.proj) d.proj=d.defProj||((ui.proj&&F.canEdit(ui.proj))?ui.proj:editable[0]);
  const locBox=d.newLoc?`<div style="display:flex;gap:8px;align-items:center"><span class="badge b-pr">${esc(locTxt(d.newLoc))}</span><button class="btn sm" data-act="cDrvLocClear">Schimbă</button></div>`
    :`<div class="ac"><input type="search" id="cDrvLoc" autocomplete="off" placeholder="Caută localitatea…"><div class="acl hidden" id="cDrvLocAcl"></div></div>`;
  $('#cDrvInfo').innerHTML=!String(d.name||'').trim()?'Devine șoferul rutei când mașina este pusă pe o rută.'
    :d.empId?('Din lista de angajați'+(el?' · pleacă din '+esc(locTxt(el)):'')+(el?'':`<div class="fld" style="margin-top:8px"><label>Șoferul nu are localitate – alege de unde pleacă mașina (se salvează și la angajat)</label>${locBox}</div>`))
    :`<div class="hint" style="margin:6px 0 8px">Șofer nou: la salvare se adaugă în lista de angajați.</div><div class="g2"><div class="fld"><label>Proiectul angajatului</label><select id="cDrvProj">${editable.map(p=>`<option ${p===d.proj?'selected':''}>${esc(p)}</option>`).join('')}</select></div>
      <div class="fld"><label>Localitatea de unde pleacă mașina</label>${locBox}</div></div>`;
}
function carDrvSuggest(){ const q=F.norm(ui.carDrv.name), box=$('#cDrvAcl'); let list=S.emps.filter(e=>!q || F.norm(e.name).indexOf(q)>=0).sort((x,y)=>x.name.localeCompare(y.name,'ro')).slice(0,8); ui.cDrvList=list;
  box.classList.toggle('hidden',!list.length); box.innerHTML=list.map((e,k)=>{ const oc=F.empCar(e.id); return `<div data-act="cDrvPick" data-k="${k}"><b>${esc(e.name)}</b> <span class="small">${e.loc?esc(e.loc.name)+(e.loc.county?' ('+esc(e.loc.county)+')':''):'fără localitate'} · ${esc(e.project)}${oc?' · acum '+oc.role+' pe '+esc(oc.plate):''}</span></div>`; }).join(''); }
function openCar(id){
  const c=id?S.cars.find(x=>x.id===id):{id:null,plate:'',model:'',seats:7,itp:'',cons:null,note:'',project:(ui.proj && F.canEdit(ui.proj))?ui.proj:''}, k=(id&&F.costOf(id))||{}, adm=F.isAdmin();
  const rp=id?Array.from(new Set(F.carVehicles(c).map(v=>v.project))):[], cp=c.project||(rp.length===1?rp[0]:''), pl=F.visibleProjects().filter(F.canEdit); if(cp && pl.indexOf(cp)<0) pl.push(cp);
  modalEl.innerHTML=`<div class="ov"><div class="modal" style="max-width:640px"><div class="mh"><h2>${id?esc(c.plate):'Mașină nouă'}</h2><button class="x" data-act="closeModal">✕</button></div>
    <div class="mb" data-cid="${esc(id||'')}"><div id="cWarn"></div><div class="g2">
      <div class="fld"><label>Nr auto${id?(adm?' <span class="small">– poate fi corectat; contractul, alimentările și rutele îl urmează</span>':' <span class="small">– îl corectează un administrator</span>'):''}</label><input type="text" id="cPlate" value="${esc(c.plate)}" placeholder="B 000 XXX" ${(id && !adm)?'disabled':''}></div>
      <div class="fld"><label>Proiect${(!c.project && cp)?' <span class="small">– propus după ruta mașinii</span>':''}</label><select id="cProj"><option value="">— fără proiect —</option>${pl.map(p=>`<option ${p===cp?'selected':''}>${esc(p)}</option>`).join('')}</select></div>
      <div class="fld"><label>Marcă / model</label><input type="text" id="cModel" value="${esc(c.model||'')}"></div>
      <div class="fld"><label>Locuri (cu tot cu șofer)</label><input type="number" id="cSeats" min="1" max="60" value="${esc(c.seats)}"></div>
      <div class="fld"><label>ITP valabil până la</label><input type="date" id="cItp" value="${esc(c.itp||'')}"></div>
      <div class="fld"><label>Consum (l / 100 km)</label><input type="number" id="cCons" min="0" max="40" step="0.1" value="${esc(c.cons==null?'':c.cons)}" placeholder="implicit ${esc(S.settings.defCons)} din Setări"></div></div>
      <div class="g2"><div class="fld ac"><label>Șofer implicit (din lista de angajați; unul nou se adaugă acolo)</label><input type="text" id="cDriver" value="${esc(c.driver||'')}" autocomplete="off" placeholder="Numele șoferului"><div class="acl hidden" id="cDrvAcl"></div></div>
      <div class="fld"><label>Observații</label><input type="text" id="cNote" value="${esc(c.note||'')}"></div></div>
      <div class="small" id="cDrvInfo" style="margin:-4px 0 10px"></div>
      ${adm?`<div class="sec"><h3>Contract <span class="small">– chiria, rata și km sunt vizibile doar administratorilor</span></h3></div>
      <div id="cContract" class="${c.rent?'isRent':''}"><label style="display:flex;gap:8px;align-items:center;margin:0 0 12px;font-weight:600;cursor:pointer"><input type="checkbox" id="cRent" style="width:auto" ${c.rent?'checked':''}> Mașină închiriată pe termen scurt</label>
      <div class="g2">
      <div class="fld rentOn"><label>Firma de la care este închiriată</label><input type="text" id="rFirm" value="${esc(c.rentFirm||'')}"></div>
      <div class="fld rentOn"><label>Înlocuiește o mașină din flotă, cât e în service</label><select id="rRepl"><option value="">— nu, este o mașină în plus —</option>${S.cars.filter(x=>!x.rent && x.id!==id).sort((a,b)=>a.plate.localeCompare(b.plate)).map(x=>`<option value="${esc(x.id)}" ${c.replaces===x.id?'selected':''}>${esc(x.plate)}${F.carVehicles(x).length?' · '+esc(F.carVehicles(x).map(v=>v.project+' '+v.driver).join(', ')):' · fără rută'}</option>`).join('')}</select></div>
      <div class="fld"><label><span class="rentOff">Contract de la</span><span class="rentOn">Închiriată de la</span></label><input type="date" id="kFrom" value="${esc((c.rent?c.rentFrom:k.from)||'')}"></div>
      <div class="fld"><label><span class="rentOff">Contract până la</span><span class="rentOn">Închiriată până la (ziua predării)</span></label><input type="date" id="kTo" value="${esc((c.rent?c.rentTo:k.to)||'')}"></div>
      <div class="fld"><label><span class="rentOff">Rată lunară (lei)</span><span class="rentOn">Chirie lunară (lei)</span></label><input type="number" id="kCost" min="0" step="0.01" value="${esc(k.costMonth==null?'':k.costMonth)}"></div>
      <div class="fld"><label><span class="rentOff">Km contractuali</span><span class="rentOn">Km incluși, pe toată perioada (opțional)</span></label><div style="display:flex;gap:6px"><input type="number" id="kKm" min="0" step="1" style="flex:1;min-width:90px" value="${esc(k.kmContract==null?'':k.kmContract)}"><select id="kUnit" class="rentOff" style="width:auto;flex:none"><option value="an" ${k.kmUnit!=='total'?'selected':''}>pe an</option><option value="total" ${k.kmUnit==='total'?'selected':''}>pe tot contractul</option></select></div></div>
      <div class="fld rentOff"><label>Limită card carburant (lei pe lună)</label><input type="number" id="kCard" min="0" step="0.01" value="${esc(k.cardLimit==null?'':k.cardLimit)}"></div></div>
      <div class="small rentOn" style="margin-top:-2px">Chiria intră în Costuri doar în lunile închirierii, pe zilele din fiecare lună. ITP-ul nu se urmărește. Dacă înlocuiește o mașină aflată în service, ruta nu se schimbă: pe perioada aceasta merge mașina închiriată, cu locurile ei, iar după ziua predării revine singură mașina din flotă.</div></div>`
      :(c.rent?`<div class="note">Mașină închiriată${c.rentFirm?' de la '+esc(c.rentFirm):''}, ${F.fmtDate(c.rentFrom)} – ${F.fmtDate(c.rentTo)}${F.rentFor(c)?'; merge în locul mașinii '+esc(F.rentFor(c).plate):''}. Perioada o schimbă un administrator.</div>`:'')}
      ${(adm && id)?`<div class="sec rentOffBox"><h3>Scoasă din flotă <span class="small">– în loc de ștergere: mașina rămâne în registru, cu istoricul ei</span></h3></div>
      <div class="g2 rentOffBox"><div class="fld"><label>Ultima zi în flotă (gol = este în flotă)</label><input type="date" id="cOut" value="${esc(c.out||'')}"></div>
      <div class="fld"><label>Motiv (opțional)</label><input type="text" id="cOutNote" value="${esc(c.outNote||'')}" placeholder="ex. contract încheiat, vândută, daună totală"></div></div>
      <div class="small rentOffBox" style="margin-top:-4px">După această zi mașina trece la „Scoase din flotă”, nu mai poate fi aleasă pe rute și nu mai intră în Costuri. Lunile dinainte rămân cum erau.</div>`
      :((!adm && c.out)?`<div class="note">${F.isOut(c)?'Scoasă din flotă din ':'Iese din flotă la '}${F.fmtDate(c.out)}${c.outNote?' ('+esc(c.outNote)+')':''}. Data o schimbă un administrator.</div>`:'')}
    </div><div class="mf">${id&&adm?'<button class="btn danger" data-act="delCar" title="Doar pentru o mașină introdusă din greșeală. O mașină care a mers în flotă se scoate din flotă, nu se șterge.">Șterge mașina</button>':''}<span style="flex:1"></span><button class="btn" data-act="closeModal">Renunță</button><button class="btn pri" data-act="saveCar">Salvează</button></div></div></div>`;
  { const cr=$('#cRent'), box=()=>$$('.rentOffBox',modalEl).forEach(x=>x.classList.toggle('hidden',!!(cr && cr.checked))); if(cr) cr.addEventListener('change',()=>{ $('#cContract').classList.toggle('isRent',cr.checked); box(); }); box(); }
  ui.carBase=id?{id, sig:carSig(id)}:null;
  { const rv=id?F.carVehicles(c)[0]:null, st=rv?(rv.stops||[]).find(s=>s.start):null; ui.carDrv={name:c.driver||'', empId:c.driverEmpId||'', loc:c.driverLoc||null, defProj:rv?rv.project:'', newLoc:(!c.driverEmpId&&st)?locOf(st):null}; } carDrvInfo();
  const mb=$('.mb',modalEl);
  mb.addEventListener('input',e=>{ if(e.target.id==='cDriver'){ ui.carDrv=Object.assign({}, ui.carDrv, {name:e.target.value, empId:'', loc:null}); carDrvSuggest(); carDrvInfo(); }
    else if(e.target.id==='cDrvLoc'){ const dp=S.settings.depot||{}, r=F.searchLoc(e.target.value, dp.lat!=null?dp:null); ui.cdl=r; const b=$('#cDrvLocAcl'); b.classList.toggle('hidden',!r.length); b.innerHTML=r.map((x,k)=>`<div data-act="cDrvLocPick" data-k="${k}">${esc(x.name)} <span class="small">(${esc(x.county)})</span></div>`).join(''); } });
  mb.addEventListener('change',e=>{ if(e.target.id==='cDrvProj') ui.carDrv.proj=e.target.value; });
  mb.addEventListener('focusin',e=>{ if(e.target.id==='cDriver') carDrvSuggest(); });
  mb.addEventListener('click',e=>{ if(!e.target.closest('.ac')){ $('#cDrvAcl').classList.add('hidden'); const b=$('#cDrvLocAcl'); if(b) b.classList.add('hidden'); } });
}

// soferul implicit ajunge pe rutele masinii care nu au sofer sau il aveau pe cel vechi
async function syncDriver(car, oldName){
  if(!car.driver) return 0; let n=0;
  for(const v of F.carVehicles(car)){ if(!F.canEdit(v.project) || (v.driver && v.driver!==oldName) || (v.driver===car.driver && (v.driverEmpId||'')===(car.driverEmpId||''))) continue;
    const nv=JSON.parse(JSON.stringify(v)); nv.driver=car.driver; nv.driverEmpId=car.driverEmpId||''; nv.updatedAt=Date.now(); nv.updatedBy=S.user.name; await DB.saveVehicle(nv, v.project); n++; }
  return n;
}

/* ================= Angajati ================= */
function empRows(){ const q=F.norm(ui.qe||''); return S.emps.filter(e=>(!ui.proj||e.project===ui.proj) && (!ui.empFree||!F.empCar(e.id)) && (!ui.eprog || (F.progInfo(e.program,undefined,e.project).key||'-')===ui.eprog) && (!q || F.norm(e.name+' '+(e.loc?e.loc.name:'')+' '+F.progTxt(e.program,wkDay(),e.project)).indexOf(q)>=0)).sort((a,b)=>a.project.localeCompare(b.project)||a.name.localeCompare(b.name,'ro')); }
function viewAngajati(){
  const all=S.emps.filter(e=>!ui.proj||e.project===ui.proj), withCar=all.filter(e=>F.empCar(e.id)).length, po=progOpts(wkDay(), all.map(e=>F.progInfo(e.program,wkDay(),e.project))); if(ui.eprog && ui.eprog!=='-' && !po.some(p=>p[0]===ui.eprog)) ui.eprog='';
  $('#view').innerHTML=`<div class="cards">
      <div class="card"><div class="k">Angajați</div><div class="v">${all.length}</div></div>
      <div class="card"><div class="k">Cu mașină</div><div class="v">${withCar}</div></div>
      <div class="card"><div class="k">Fără mașină</div><div class="v" style="color:${all.length-withCar?'var(--warn)':'inherit'}">${all.length-withCar}</div></div></div>
    ${weekBar()}${respLine()}
    <div class="bar">${projChips()}${progSelect('eProgF', ui.eprog||'', po, 'Arată doar angajații cu programul ales (orele sunt cele din săptămâna afișată)')}<button class="chip ${ui.empFree?'on':''}" data-act="empFree">Doar fără mașină</button><input type="search" id="qe" class="grow" placeholder="Caută după nume, localitate sau program…" value="${esc(ui.qe||'')}">
      <button class="btn" data-act="csvEmps">Export Excel (CSV)</button>${F.canEditAny()?'<button class="btn" data-act="tpl" data-k="emps">Șablon Excel</button><label class="btn">Import Excel<input type="file" accept=".xlsx" data-imp="emps" style="display:none"></label><button class="btn pri" data-act="newEmp">+ Angajat nou</button>':''}</div>
    <div class="panel scroll" id="etable"></div>
    <p class="small">Pasagerii și șoferii se aleg doar din această listă; localitatea lor intră automat în rută. Cu „Pune pe mașină” treci un angajat direct pe o rută, fără să deschizi Flota. Dacă îi schimbi cuiva localitatea aici, ruta lui apare „de actualizat” în Flotă.</p>`;
  $('#qe').addEventListener('input',e=>{ ui.qe=e.target.value; empTable(); }); $('#eProgF').addEventListener('change',e=>{ ui.eprog=e.target.value; empTable(); }); empTable();
}
function empTable(){
  const list=empRows();
  if(!list.length){ $('#etable').innerHTML='<div class="empty">'+(S.emps.length?'Niciun angajat nu corespunde filtrului.':'Nu există încă angajați.')+'</div>'; return; }
  const canAs=S.vehicles.some(v=>F.canEdit(v.project)), asBtn=(e,t,tip)=>canAs?` <button class="btn sm" data-act="assignOpen" data-id="${esc(e.id)}" title="${tip}">${t}</button>`:'';
  $('#etable').innerHTML=`<table><thead><tr><th>Nume</th><th>Proiect</th><th>Localitate</th><th>Program de lucru</th><th>Mașină</th><th>Observații</th></tr></thead><tbody>
    ${list.map(e=>{ const v=F.empCar(e.id), can=F.canEdit(e.project); return `<tr class="${can?'click':''}" data-act="${can?'editEmp':''}" data-id="${esc(e.id)}"><td><b>${esc(e.name)}</b></td><td><span class="badge b-pr">${esc(e.project)}</span></td>
      <td>${e.loc?esc(e.loc.name)+(e.loc.county?' <span class="small">('+esc(e.loc.county)+')</span>':''):'<span class="small">—</span>'}</td><td class="nw">${progHtml(F.progInfo(e.program,wkDay(),e.project))}</td>
      <td>${v?'<b>'+esc(v.plate)+'</b> <span class="small">'+(v.role==='șofer'?'șofer'+(v.v?'':' (mașina nu e pe rută)'):'pasager · șofer '+esc(v.driver||'—'))+'</span>'+((v.v && v.role!=='șofer')?asBtn(e,'Mută','Mută-l pe altă mașină sau scoate-l de pe aceasta'):''):'<span class="badge b-warn">fără mașină</span>'+asBtn(e,'Pune pe mașină','Alege mașina; oprirea lui intră singură în rută')}</td><td>${esc(e.note||'')}</td></tr>`; }).join('')}</tbody></table>`;
}
/* ---------- angajat pus direct pe o masina, din pagina Angajati ---------- */
function assignList(e){ const l=locOf(e.loc), ek=F.progInfo(e.program,undefined,e.project).key||'', cur=F.empVehicle(e.id);
  return S.vehicles.filter(v=>F.canEdit(v.project)).map(v=>{ const st=v.stops||[], has=!!l && st.some(s=>!s.depot && sk(s)===sk(l)); let d=null;
      if(l && st.length){ const n=F.nearLine(l, v.routeGeom?F.decodePoly(v.routeGeom):st.map(s=>[s.lat,s.lng])); d=has?0:(n?n.d:null); }
      const vp=F.vehProg(v,wkDay()); return {v, d, has, free:F.freeSeats(v), same:v.project===e.project, cur:cur===v, prog:vp, diff:!!(ek && vp.key && vp.key!==ek)}; })
    .sort((a,b)=>(b.cur-a.cur) || (b.same-a.same) || ((a.d==null?1e9:a.d)-(b.d==null?1e9:b.d)) || F.vName(a.v).localeCompare(F.vName(b.v),'ro')); }
function assignRows(e){ const l=locOf(e.loc), q=F.norm(ui.asq||''), list=assignList(e).filter(x=>!q || F.norm(F.vName(x.v)+' '+(x.v.driver||'')+' '+x.v.project+' '+(x.v.stops||[]).map(s=>s.name).join(' ')).indexOf(q)>=0);
  return list.map(x=>{ const v=x.v, n=F.seatsOf(v);
    return `<div class="asrow${x.cur?' cur':''}"><div style="flex:1"><b>${esc(F.vName(v))}</b> <span class="badge b-pr">${esc(v.project)}</span>${F.isExt(v)?' <span class="badge b-ext">extern</span>':F.isPers(v)?' <span class="badge b-pers">personală</span>':''} ${n>0?`<span class="badge ${x.free>0?'b-ok':'b-bad'}">${x.free>0?(x.free===1?'1 loc liber':x.free+' locuri libere'):'fără locuri'} din ${n}</span>`:'<span class="badge b-warn">locuri necompletate</span>'}${x.diff?` <span class="badge b-bad" title="Mașina are alt program decât angajatul">${esc(x.prog.name)}</span>`:''}<br>
      <span class="small">șofer ${esc(v.driver||'—')}${(x.prog.name && !x.diff)?' · '+esc(x.prog.name)+(x.prog.hours?' '+esc(x.prog.hours):''):''} · ${!l?'angajatul nu are localitate':x.has?'are deja oprire în '+esc(l.name):x.d==null?'ruta nu are încă traseu':x.d<0.7?'traseul trece prin '+esc(l.name):'traseul trece la <b>'+F.num(x.d,1)+' km</b> de '+esc(l.name)}</span><br>
      <span class="small">${esc((v.stops||[]).map(s=>s.name).join(' – '))||'fără opriri'}</span></div>
      ${x.cur?`<span class="badge b-ok">aici este acum</span> <button class="btn sm" data-act="assignOff" data-id="${esc(e.id)}">Scoate de pe mașină</button>`:`<button class="btn pri sm" data-act="assignDo" data-id="${esc(e.id)}" data-v="${esc(v.id)}">Pune aici</button>`}</div>`; }).join('')||'<div class="empty">Nicio mașină nu corespunde.</div>'; }
function openAssign(id){ const e=empById(id); if(!e) return; const cur=F.empCar(e.id), drv=!!(cur && cur.role==='șofer'), l=locOf(e.loc); ui.asq='';
  modalEl.innerHTML=`<div class="ov"><div class="modal" style="max-width:760px"><div class="mh"><h2>Pune pe mașină – ${esc(e.name)}</h2><button class="x" data-act="closeModal">✕</button></div>
    <div class="mb"><div class="small" style="margin-bottom:10px"><span class="badge b-pr">${esc(e.project)}</span> ${l?esc(locTxt(e.loc)):'fără localitate'}${e.program?' · '+esc(F.progTxt(e.program,wkDay(),e.project)):''}${cur?' · acum '+cur.role+' pe <b>'+esc(cur.plate)+'</b>':' · fără mașină'}</div>
      ${drv?`<div class="note warn">${esc(e.name)} este șofer pe ${esc(cur.plate)}. Șoferul unei mașini se schimbă din fereastra rutei, în Flotă.</div>`
        :`${l?'':'<div class="note warn">Angajatul nu are localitate în listă: va fi trecut pe mașină fără oprire, iar ruta nu se schimbă. Completează-i întâi localitatea dacă vrei ca mașina să treacă pe la el.</div>'}
        <input type="search" id="asq" placeholder="Caută după număr auto, șofer, proiect sau oprire…" style="margin-bottom:8px">
        <div class="panel scroll" style="max-height:52vh" id="asList">${assignRows(e)}</div>
        <p class="small" id="asInfo">Mașinile din proiectul lui sunt primele, apoi în ordinea distanței de la localitatea lui până la traseu. Dacă ruta nu are oprire acolo, oprirea se adaugă între două opriri vecine, unde lungește cel mai puțin drumul, și traseul se recalculează.</p>`}</div>
    <div class="mf"><span style="flex:1"></span><button class="btn" data-act="closeModal">Închide</button></div></div></div>`;
  const q=$('#asq'); if(q) q.addEventListener('input',()=>{ ui.asq=q.value; $('#asList').innerHTML=assignRows(e); });
}
/* oprirea noua intra intre doua opriri vecine, acolo unde lungeste cel mai putin; plecarea si depozitul raman la capete */
function bestSlot(stops, p){ const lo=(stops[0] && stops[0].start)?1:0, hi=(stops.length && stops[stops.length-1].depot)?stops.length-1:stops.length; let bi=hi, bd=Infinity;
  for(let i=lo;i<=hi;i++){ const a=stops[i-1], b=stops[i], add=(a?F.hav(a,p):0)+(b?F.hav(p,b):0)-((a&&b)?F.hav(a,b):0); if(add<bd){ bd=add; bi=i; } } return bi; }
/* vid=null: doar scos de pe masina. Salveaza rutele atinse si intoarce ce s-a schimbat. */
async function assignEmp(e, vid){ const l=locOf(e.loc), key=l?sk(l):'', d=S.settings.depot||{}, todo=[], res={from:[], ins:false, after:'', has:false};
  S.vehicles.filter(o=>o.id!==vid && (o.passengers||[]).some(q=>q.empId===e.id)).forEach(o=>{
    if(!F.canEdit(o.project)) throw new Error('Este acum pe '+F.vName(o)+' ('+o.project+'), iar tu nu ai drept să modifici rutele din acel proiect.');
    const w=JSON.parse(JSON.stringify(o)), q=w.passengers.find(z=>z.empId===e.id), n=(w.stops||[]).length; w.passengers=w.passengers.filter(z=>z!==q);
    if(q.stop && !w.passengers.some(z=>z.stop===q.stop)) w.stops=(w.stops||[]).filter(s=>s.start || s.depot || sk(s)!==q.stop);
    todo.push({v:w, old:o.project, re:(w.stops||[]).length!==n}); res.from.push(F.vName(o)); });
  if(vid){ const o=S.vehicles.find(x=>x.id===vid); if(!o) throw new Error('Ruta nu mai există.'); if(!F.canEdit(o.project)) throw new Error('Nu ai drept să modifici rutele din '+o.project+'.');
    const v=JSON.parse(JSON.stringify(o)); v.passengers=v.passengers||[]; v.stops=v.stops||[]; let re=false;
    if(!v.passengers.some(q=>q.empId===e.id)){ v.passengers.push({name:e.name, empId:e.id, stop:key});
      if(l){ if(v.stops.some(s=>!s.depot && sk(s)===key)) res.has=true;
        else { { const dv=F.destOf(v); if(!v.stops.some(s=>s.depot) && dv.lat!=null) v.stops.push({name:dv.name||'Depozit', county:'', lat:dv.lat, lng:dv.lng, depot:true}); }
          const i=bestSlot(v.stops,l); res.after=(i>0 && v.stops[i-1])?v.stops[i-1].name:''; v.stops.splice(i,0,l); res.ins=true; re=true; } } }
    todo.push({v, old:o.project, re, target:true}); res.km0=Number(o.routeKm)||0; }
  for(const c of todo){ const v=c.v;
    if(c.re){ if(v.stops.length>=2){ const r=await F.route(v.stops.map(s=>({lat:s.lat, lng:s.lng})), S.settings.orsKey); Object.assign(v,{routeKm:Math.round(r.km*10)/10, routeMin:Math.round(r.min), routeGeom:r.geom, routeSrc:r.src, routeAt:F.today()}); }
      else Object.assign(v,{routeKm:0, routeMin:0, routeGeom:'', routeSrc:''}); }
    v.updatedAt=Date.now(); v.updatedBy=S.user.name; await DB.saveVehicle(JSON.parse(JSON.stringify(v)), c.old);
    const ix=S.vehicles.findIndex(x=>x.id===v.id); if(ix>=0) S.vehicles[ix]=v; if(c.target) res.v=v; }
  return res;
}
function openEmp(id){
  const src=id?S.emps.find(x=>x.id===id):null, editable=F.visibleProjects().filter(F.canEdit);
  ui.emp=src?JSON.parse(JSON.stringify(src)):{id:null, project:(ui.proj&&F.canEdit(ui.proj))?ui.proj:editable[0], name:'', loc:null, program:'', note:''}; ui.empOld=src?src.project:null;
  modalEl.innerHTML=`<div class="ov"><div class="modal"><div class="mh"><h2>${id?'Modifică angajatul':'Angajat nou'}</h2><button class="x" data-act="closeModal">✕</button></div>
    <div class="mb" id="empForm"><div id="eWarn"></div>
      <div class="fld"><label>Nume</label><input type="text" id="eName" value="${esc(ui.emp.name)}"></div>
      <div class="fld"><label>Proiect</label><select id="eProj">${editable.map(p=>`<option ${p===ui.emp.project?'selected':''}>${esc(p)}</option>`).join('')}</select></div>
      <div class="fld"><label>Localitatea din care vine</label><div id="eLocBox"></div></div>
      <div class="fld"><label>Program de lucru</label><select id="ePk">${empProgOpts(ui.emp.program, ui.emp.project)}</select>
        <input type="text" id="eProg" class="${(!ui.emp.program||F.progKind(ui.emp.program,ui.emp.project))?'hidden':''}" style="margin-top:6px" value="${esc(F.progKind(ui.emp.program,ui.emp.project)?'':(ui.emp.program||''))}" placeholder="ex. 07:00 - 15:30">
        <div class="small" style="margin-top:3px">Turele (Tura A, Tura B…) își schimbă orele între ele de la o săptămână la alta; aplicația arată singură programul săptămânii.</div></div>
      <div class="fld"><label>Observații</label><input type="text" id="eNote" value="${esc(ui.emp.note||'')}"></div>
    </div><div class="mf">${id?'<button class="btn danger" data-act="delEmp">Șterge</button>':''}<span style="flex:1"></span><button class="btn" data-act="closeModal">Renunță</button>${(S.vehicles.some(v=>F.canEdit(v.project)) && !(src && (F.empCar(src.id)||{}).role==='șofer'))?`<button class="btn" data-act="saveEmpCar" title="Salvează angajatul, apoi alege mașina pe care merge">${(src && F.empCar(src.id))?'Salvează și mută pe altă mașină':'Salvează și pune pe mașină'}</button>`:''}<button class="btn pri" data-act="saveEmp">Salvează</button></div></div></div>`;
  empLoc(); ui.empBase=src?{id:src.id, sig:sig(src)}:null;
  $('#ePk').addEventListener('change',e=>{ const x=$('#eProg'); x.classList.toggle('hidden',e.target.value!=='__x'); if(e.target.value==='__x') x.focus(); });
  /* la schimbarea proiectului, lista de programe devine cea a proiectului nou */
  $('#eProj').addEventListener('change',e=>{ const pk=$('#ePk'), cur=pk.value==='__x'?$('#eProg').value:pk.value; pk.innerHTML=empProgOpts(cur, e.target.value); const x=$('#eProg'), other=pk.value==='__x'; x.classList.toggle('hidden',!other); if(other) x.value=cur; });
  $('#empForm').addEventListener('input',e=>{ if(e.target.id!=='eLoc') return; const d=S.settings.depot||{}, r=F.searchLoc(e.target.value,d.lat!=null?d:null); ui.eAc=r; const b=$('#eAcl'); b.classList.toggle('hidden',!r.length);
    b.innerHTML=r.map((x,i)=>`<div data-act="eLocPick" data-i="${i}">${esc(x.name)} <span class="small">(${esc(x.county)})</span></div>`).join(''); });
}
function empLoc(){ const l=ui.emp.loc;
  $('#eLocBox').innerHTML=l?`<div style="display:flex;gap:8px;align-items:center"><span class="badge b-pr">${esc(l.name)}${l.county?' ('+esc(l.county)+')':''}</span><button class="btn sm" data-act="eLocClear">Schimbă</button></div>`
    :`<div class="ac"><input type="search" id="eLoc" autocomplete="off" placeholder="Caută localitatea…"><div class="acl hidden" id="eAcl"></div></div>`; }

/* ================= Costuri (doar administratori) ================= */
const ymTxt=ym=>ym.split('-').reverse().join('.');
const mdays=ym=>{ const p=ym.split('-').map(Number); return new Date(Date.UTC(p[0],p[1],0)).getUTCDate(); };
const shareTxt=(x,ym)=>{ if(!(x.sh<1)) return ''; const n=mdays(ym), d=Math.round(x.sh*n), z=(d===1?'o zi':d+' zile'); return x.rent?z+' de închiriere din '+n:((x.c.out && F.outShare(x.c,ym)<1)?z+' din '+n+', până la ieșirea din flotă':z+' din '+n+', restul în service'); };
/* rata intra doar pe zilele din perioada contractului */
const rateTxt=(x,ym)=>{ if(x.rent || !(x.rs<1) || !(Number((F.costOf(x.c.id)||{}).costMonth)>0)) return ''; const n=mdays(ym), d=Math.round(x.rs*n), byOut=!!x.c.out && F.outShare(x.c,ym)<1 && Math.abs(x.rs-F.outShare(x.c,ym))<1e-9; return d<=0?(byOut?'după ieșirea din flotă':'în afara contractului'):(d===1?'o zi':d+' zile')+' din '+n+(byOut?', până la ieșirea din flotă':' în contract'); };
/* Randurile de cost ale lunii. Intr-o luna inchisa, partea estimata (zile, rata, km, consum, pret, oameni) vine din ce s-a pastrat la inchidere;
   alimentarile si km reali se citesc mereu din date. all=true: fara filtrul pe proiect. */
function costRows(ym, all){ const cl=F.closedOf(ym), pE=cl?Number(cl.price)||0:Number(S.settings.fuelPrice)||0, cars=S.cars.slice();
  if(cl) Object.keys(cl.cars||{}).forEach(id=>{ if(!cars.some(c=>c.id===id)) cars.push({id, plate:cl.cars[id].plate||id, gone:true}); });
  return cars.sort((x,y)=>x.plate.localeCompare(y.plate)).map(c=>{ const e=cl?(cl.cars||{})[c.id]:null, r=F.fuelReal(c,ym); if(cl && !e && !r.src) return null;
    const sh=e?Number(e.sh):F.carShare(c,ym), rent=e?!!e.rent:F.isRent(c), rs=e?(e.rs==null?1:Number(e.rs)):F.rateShare(c,ym), rate=e?Number(e.rate)||0:F.carRate(c,ym), km=e?Number(e.km)||0:F.carKmCost(c,ym), cons=e?Number(e.cons)||0:F.carCons(c), est=km*cons/100*pE;
    if(!e && sh<=0 && !r.src && (rent || F.outShare(c,ym)<=0)) return null;   /* inchiriata in afara perioadei sau masina iesita din flota, fara alimentari in luna */
    /* luna incompleta (inchiriere, zile in service, iesire din flota): km estimati si km reali pe luna se iau doar pentru zilele in care masina a mers */
    const has=!!r.src && r.cost>0, k1=F.fuelKm(c,ym), k=(k1.ok && sh<1)?Object.assign({}, k1, {kmMonth:k1.kmMonth*sh}):k1, byEst=!k.ok && !!k.bad, cA=(byEst && km>0 && r.liters>0)?r.liters/km*100:null;   /* km de bord gresiti: luna se ia dupa estimare */
    const x={c, sh, rent, rs, rate, km, cons, est, pE, r, has, diff:has?r.cost-est:null, k, closed:!!e, proj:e?(e.proj||[]):F.carProjects(c), drv:e?(e.driver||''):(c.driver||(F.carRoutes(c)[0]||{}).driver||''), ppl:e?Number(e.ppl)||0:F.carRoutes(c).reduce((t,v)=>t+F.people(v),0), tot:has?rate+r.cost:rate+est, kd:(k.ok && km>0)?(k.kmMonth-km)/km*100:null, byEst, cA, pR:(r.liters>0 && r.cost>0)?r.cost/r.liters:null, sp:!has?null:(k.ok?F.fuelSplit(km,cons,pE,r.cost,r.liters,k):(cA?F.fuelSplit(km,cons,pE,r.cost,r.liters,{ok:true, kmMonth:km, cons:cA}):null))};
    x.st=e?(e.st||''):shareTxt(x,ym); x.rt=e?(e.rt||''):rateTxt(x,ym); return x; }).filter(Boolean).filter(x=>all || !ui.proj || x.proj.indexOf(ui.proj)>=0); }
/* ce se pastreaza la inchiderea lunii: estimarea, asa cum este acum, pentru toate proiectele */
function closeDoc(ym){ const kp=ui.proj; ui.proj=''; try{ const cars={}; costRows(ym,true).forEach(x=>{ cars[x.c.id]={plate:x.c.plate, driver:x.drv, proj:x.proj, sh:x.sh, rs:x.rs, rate:x.rate, km:x.km, cons:x.cons, ppl:x.ppl, rent:x.rent, st:x.st, rt:x.rt}; });
    return {at:Date.now(), by:S.user.name, price:Number(S.settings.fuelPrice)||0, days:F.monthDays(ym), cars,
      ext:[].concat.apply([], extRows(ym).map(g=>g.vs.map(r=>({id:r.v.id, cid:g.c.id, cname:g.c.name, project:r.v.project, plate:r.v.plate||'', driver:r.v.driver||'', stops:(r.v.stops||[]).map(z=>z.name), routeKm:Number(r.v.routeKm)||0, routeMin:Number(r.v.routeMin)||0, trips:F.trips(r.v), pas:(r.v.passengers||[]).length, k:r.k?{tType:r.k.tType||'km', tVal:Number(r.k.tVal)||0}:null, est:r.est==null?null:r.est, km:r.km})))),
      pers:persRows(ym).map(x=>({id:x.v.id, project:x.v.project, driver:x.v.driver||'', plate:x.v.plate||'', pas:(x.v.passengers||[]).length, ppl:x.ppl, card:x.card, sum:x.sum}))}; } finally { ui.proj=kp; } }
/* costul masinii impartit la oamenii pe care ii transporta (sofer angajat + pasageri) */
const perHead=(cost,n)=>(n>0 && cost>0)?`<b>${F.num(cost/n)}</b><br><span class="small">${n===1?'1 om':n+' oameni'}</span>`:(n>0?'—':'<span class="small">fără oameni</span>');
const pctBadge=(p,inv)=>p==null?'':` <span class="badge ${Math.abs(p)<=10?'b-ok':((inv?-p:p)>25?'b-bad':'b-warn')}">${p>0?'+':''}${F.num(p)}%</span>`;
const dm=d=>d.slice(8,10)+'.'+d.slice(5,7), sgn=x=>(x>0?'+':'')+F.num(x);
const kmTip=k=>k.ok?`Din kilometrajul de bord declarat la alimentări: ${F.num(k.km)} km între ${dm(k.from)} și ${dm(k.to)} (${k.wd} zile lucrătoare${k.fromPrev?', pornind de la ultima citire din luna dinainte':''}${k.extra?', cu '+k.extra+(k.extra===1?' citire introdusă':' citiri introduse')+' de mână':''}), aduși la zilele lucrătoare ale lunii.${k.ign?' '+(k.ign===1?'O citire care nu se potrivește cu celelalte a fost ignorată':k.ign+' citiri care nu se potrivesc cu celelalte au fost ignorate')+'; deschide mașina ca să o vezi și să o corectezi.':''}`:(k.bad?'Kilometrii de bord sunt scriși greșit și nu pot fi folosiți. Luna este calculată după estimarea din rută, până îi corectezi (click pe mașină).':'');
/* transport extern: cost estimat din tarif, pe firma, fata de suma facturata */
function extRows(ym){ const cl=F.closedOf(ym), by={};
  const src=cl?(cl.ext||[]).map(z=>({v:{id:z.id, ext:true, project:z.project, plate:z.plate||'', driver:z.driver||'', carrierId:z.cid||'', routeKm:Number(z.routeKm)||0, routeMin:Number(z.routeMin)||0, roundTrips:z.trips, passengers:new Array(Number(z.pas)||0).fill(0).map(()=>({})), stops:(z.stops||[]).map(n=>({name:n}))}, k:z.k||null, est:z.est==null?null:Number(z.est), km:Number(z.km)||0, cname:z.cname||''}))
    :S.vehicles.filter(v=>v.ext).map(v=>({v, k:F.extCost(v), est:F.extEst(v,ym), km:F.extKmMonth(v,ym)}));
  src.filter(x=>!ui.proj || x.v.project===ui.proj).forEach(x=>{ const k=x.v.carrierId||''; (by[k]=by[k]||[]).push(x); });
  return Object.keys(by).map(cid=>{ const c=F.carrier(cid)||{id:cid, name:by[cid][0].cname||'(firmă ștearsă)'};
    const vs=by[cid].sort((p,q)=>F.vName(p.v).localeCompare(F.vName(q.v),'ro'));
    const est=vs.reduce((t,x)=>t+(x.est||0),0), inv=ui.proj?null:F.extInv(cid,ym);   /* factura este pe toata firma: se vede doar fara filtru pe proiect */
    return {c, vs, est, km:vs.reduce((t,x)=>t+x.km,0), inv, noT:vs.filter(x=>x.est==null).length, diff:(inv!=null && est>0)?inv-est:null}; }).sort((p,q)=>p.c.name.localeCompare(q.c.name,'ro')); }
const extLabel=v=>v.plate||((v.stops||[]).length?'ruta din '+v.stops[0].name:'rută fără traseu');
const extRoute=v=>(v.stops||[]).map(s=>s.name).join(' – ');
const tariffTxt=k=>(k && Number(k.tVal)>0)?F.num(k.tVal,2)+' '+F.TARIFF[k.tType||'km']:'';
function extCostHtml(ym, own){ const rows=extRows(ym); if(!rows.length) return '';
  const est=rows.reduce((t,x)=>t+x.est,0), nInv=rows.filter(x=>x.inv!=null).length, inv=rows.reduce((t,x)=>t+(x.inv||0),0), tot=rows.reduce((t,x)=>t+(x.inv!=null?x.inv:x.est),0);
  return `<div class="sec"><h3>Transport extern – ${esc(ymTxt(ym))}</h3></div>
    <div class="panel scroll"><table id="xtable"><thead><tr><th>Firmă / rută</th><th>Proiect</th><th>Traseu</th><th>Tarif</th><th class="n">Km estimați</th><th class="n">Cost estimat</th><th class="n">Facturat (lei)</th><th class="n">Diferență</th><th class="n">Cost / om</th></tr></thead><tbody>
    ${rows.map(x=>{ const p=(x.diff!=null)?x.diff/x.est*100:null, np=x.vs.reduce((t,r)=>t+F.people(r.v),0);
      return `<tr class="grp"><td><b>${esc(x.c.name)}</b> <span class="small">${x.vs.length===1?'1 rută':x.vs.length+' rute'}</span></td><td></td><td><button class="btn sm" data-act="extMap" data-id="${esc(x.c.id)}" title="Deschide harta doar cu rutele acestei firme">Vezi rutele pe hartă</button></td><td></td><td class="n">${F.num(x.km)}</td>
        <td class="n"><b>${x.est?F.num(x.est):'—'}</b>${x.noT?` <span class="badge b-warn">${x.noT===1?'1 rută fără tarif':x.noT+' rute fără tarif'}</span>`:''}</td>
        <td class="n">${ui.proj?'<span class="small" title="Factura este pe toată firma. Alege „Toate” la proiect ca să o vezi sau să o scrii.">pe toată firma</span>':`<input type="number" min="0" step="0.01" data-extinv="${esc(x.c.id)}" id="xi_${esc(x.c.id)}" value="${x.inv==null?'':esc(x.inv)}" placeholder="suma facturii" style="width:140px;text-align:right">`}</td>
        <td class="n">${x.diff==null?'—':(x.diff>0?'+':'')+F.num(x.diff)+` <span class="badge ${Math.abs(p)<=10?'b-ok':(p>25?'b-bad':'b-warn')}">${p>0?'+':''}${F.num(p)}%</span>`}</td><td class="n">${perHead(x.inv!=null?x.inv:x.est, np)}</td></tr>`
      +x.vs.map(r=>{ const live=S.vehicles.some(v=>v.id===r.v.id); return `<tr class="${live?'click':''}" data-act="${live?'openVehicle':''}" data-id="${esc(r.v.id)}"><td style="padding-left:28px">↳ ${esc(extLabel(r.v))}${r.v.driver?' <span class="small">'+esc(r.v.driver)+'</span>':''}</td><td><span class="badge b-pr">${esc(r.v.project)}</span></td>
        <td class="xrt">${extRoute(r.v)?esc(extRoute(r.v)):'<span class="small">fără traseu</span>'}${r.v.routeKm?`<br><span class="small">${F.num(r.v.routeKm,1)} km pe sens · ${F.fmtMin(r.v.routeMin)} · ${F.trips(r.v)===1?'o cursă tur-retur pe zi':F.num(F.trips(r.v))+' curse tur-retur pe zi'} · ${(r.v.passengers||[]).length} pasageri</span>${live?` <button class="btn sm" data-act="extMap" data-id="${esc(r.v.carrierId||'')}" data-v="${esc(r.v.id)}" title="Arată pe hartă doar această rută">Hartă</button>`:''}`:''}</td>
        <td class="nw">${tariffTxt(r.k)||'<span class="badge b-warn">fără tarif</span>'}</td><td class="n">${r.km?F.num(r.km):'<span class="small">fără rută</span>'}</td><td class="n">${r.est==null?'—':F.num(r.est)}</td><td></td><td></td><td class="n">${perHead(r.est||0, F.people(r.v))}</td></tr>`; }).join(''); }).join('')}
    </tbody></table></div>
    <p class="small">Cost estimat = tariful rutei × km, curse sau zile lucrătoare din luna aleasă (ori suma fixă pe lună). Tariful se pune pe rută, în fereastra mașinii. Suma facturată se scrie pe rândul firmei și se salvează singură.<br>
    Total transport extern: estimat <b>${F.num(est)}</b> lei${nInv?' · facturat <b>'+F.num(inv)+'</b> lei ('+nInv+' din '+rows.length+(rows.length===1?' firmă':' firme')+')':''}. Costul pe om la firmele externe se împarte doar la pasageri. Total general, flotă proprie + mașini personale + transport extern: <b>${F.num(own+persTotal(ym)+tot)}</b> lei.</p>`; }
/* masini personale ale angajatilor: singurul cost este cardul de carburant */
const persRows=ym=>{ const cl=ym?F.closedOf(ym):null; return (cl?(cl.pers||[]).map(z=>({v:{id:z.id, pers:true, project:z.project, driver:z.driver||'', plate:z.plate||'', passengers:new Array(Number(z.pas)||0).fill(0).map(()=>({}))}, card:!!z.card, sum:Number(z.sum)||0, ppl:Number(z.ppl)||0}))
  :S.vehicles.filter(v=>v.pers).map(v=>{ const k=F.persCost(v)||{}; return {v, card:!!k.card, sum:Number(k.cardSum)||0, ppl:F.people(v)}; })).filter(x=>!ui.proj || x.v.project===ui.proj).sort((p,q)=>(p.v.project+p.v.driver).localeCompare(q.v.project+q.v.driver,'ro')); };
const persTotal=ym=>persRows(ym).reduce((t,x)=>t+x.sum,0);
function persCostHtml(ym){ const rows=persRows(ym); if(!rows.length) return ''; const tot=rows.reduce((t,x)=>t+x.sum,0), np=rows.reduce((t,x)=>t+x.ppl,0), nc=rows.filter(x=>x.card).length;
  return `<div class="sec"><h3>Mașini personale ale angajaților</h3></div>
    <div class="panel scroll"><table id="ptable"><thead><tr><th>Șofer (angajat)</th><th>Nr auto</th><th>Proiect</th><th class="n">Colegi luați</th><th>Card de carburant</th><th class="n">Sumă card (lei / lună)</th><th class="n">Cost / om</th></tr></thead><tbody>
    ${rows.map(x=>`<tr class="${S.vehicles.some(v=>v.id===x.v.id)?'click':''}" data-act="${S.vehicles.some(v=>v.id===x.v.id)?'openVehicle':''}" data-id="${esc(x.v.id)}"><td><b>${esc(x.v.driver||'—')}</b></td><td class="nw">${esc(x.v.plate||'—')}</td><td><span class="badge b-pr">${esc(x.v.project)}</span></td><td class="n">${(x.v.passengers||[]).length}</td>
      <td>${x.card?'<span class="badge b-ok">are card</span>':'<span class="badge b-pr">fără card</span>'}</td><td class="n">${x.sum?'<b>'+F.num(x.sum)+'</b>':'—'}</td><td class="n">${perHead(x.sum, x.ppl)}</td></tr>`).join('')}
    <tr class="grp"><td><b>Total</b></td><td></td><td></td><td class="n">${rows.reduce((t,x)=>t+(x.v.passengers||[]).length,0)}</td><td>${nc} cu card din ${rows.length}</td><td class="n"><b>${F.num(tot)}</b></td><td class="n">${perHead(tot, np)}</td></tr>
    </tbody></table></div>
    <p class="small">La mașinile personale nu se urmăresc km, alimentări sau ITP; costul este suma cardului de carburant, pusă pe rută de un administrator.</p>`; }
/* lunile mai vechi decat cele incarcate la deschidere se aduc la cerere; intoarce true cat timp se incarca */
function needMonths(yms, view){ const need=yms.filter(m=>!DB.hasMonth(m)); ui.mBad=false; if(!need.length) return false; const key=need.join(',');
  if(ui.mFail===key){ ui.mBad=true; return false; }   /* incarcarea a esuat (de obicei fara conexiune): pagina o spune si ofera „Incearca din nou”, nu arata cifre incomplete */
  if(ui.mLoad!==key){ ui.mLoad=key; DB.loadMonths(need).then(()=>{ ui.mLoad=''; if(ui.view===view) keepView(render); }).catch(e=>{ ui.mLoad=''; ui.mFail=key; fail(e); if(ui.view===view) render(); }); }
  return true; }
function viewCosturi(){
  if(!ui.cm) ui.cm=S.fuel.map(f=>f.month).sort().pop()||F.today().slice(0,7);
  if(needMonths([ui.cm, F.prevMonth(ui.cm)], 'costuri')){ $('#view').innerHTML=`<div class="bar">${projChips()}<label style="margin:0">Luna</label><input type="month" id="cMonth" value="${esc(ui.cm)}" style="width:auto"></div><div class="panel"><div class="empty">Se încarcă datele lunii ${esc(ymTxt(ui.cm))}…</div></div>`;
    $('#cMonth').addEventListener('change',e=>{ const v=e.target.value; if(v) setTimeout(()=>{ ui.cm=v; render(); },0); }); return; }
  if(ui.mBad){ $('#view').innerHTML=`<div class="bar">${projChips()}<label style="margin:0">Luna</label><input type="month" id="cMonth" value="${esc(ui.cm)}" style="width:auto"></div><div class="note warn" id="mBad">Datele lunii ${esc(ymTxt(ui.cm))} nu au putut fi încărcate, deci nu arăt cifre incomplete. Verifică legătura la internet. <button class="btn sm" data-act="mRetry">Încearcă din nou</button></div>`;
    $('#cMonth').addEventListener('change',e=>{ const v=e.target.value; if(v) setTimeout(()=>{ ui.cm=v; render(); },0); }); return; }
  const cl=F.closedOf(ui.cm), nowM=F.today().slice(0,7);
  const ym=ui.cm, rows=costRows(ym), sum=f=>rows.reduce((s,x)=>s+f(x),0), rate=sum(x=>x.rate), est=sum(x=>x.est), real=sum(x=>x.r.cost), estCmp=sum(x=>x.has?x.est:0), nReal=rows.filter(x=>x.has).length;
  const dif=real-estCmp, pct=estCmp?dif/estCmp*100:null, price=cl?Number(cl.price)||0:Number(S.settings.fuelPrice)||0;
  const kr=rows.filter(x=>x.kd!=null), nKm=kr.length, kmR=kr.reduce((t,x)=>t+x.k.kmMonth,0), kmEc=kr.reduce((t,x)=>t+x.km,0), kPct=kmEc?(kmR-kmEc)/kmEc*100:null;
  $('#view').innerHTML=`<div class="bar">${projChips()}<label style="margin:0">Luna</label><input type="month" id="cMonth" value="${esc(ym)}" style="width:auto">
      <label style="margin:0">Zile lucrătoare în lună</label><input type="number" id="cDays" min="0" max="31" value="${F.monthDays(ym)}" style="width:80px" ${cl?'disabled title="Luna este închisă"':''}><span class="small">luni–vineri: ${F.weekdays(ym)}</span>
      ${cl?`<span class="closed"><span class="badge b-ok" title="Estimarea lunii (zile, rate, km, consum, preț, oameni) este cea păstrată la închidere și nu se mai schimbă când modifici rutele, prețul sau mașinile.">Lună închisă${cl.at?' la '+F.fmtDate(F.iso(new Date(cl.at))):''}${cl.by?' de '+esc(cl.by):''}</span><button class="btn" data-act="openMonth" title="Estimarea se calculează din nou din datele de azi">Redeschide luna</button></span>`
        :`<button class="btn" data-act="closeMonth" ${ym<nowM?'':'disabled'} title="${ym<nowM?'Păstrează estimarea lunii așa cum este acum: zilele, ratele, km din rute, consumul, prețul și oamenii din mașini. Modificările de după nu o mai schimbă.':'Luna se poate închide după ce s-a terminat.'}">Închide luna</button>`}
      <span class="grow"></span><button class="btn" data-act="csvCosts">Export Excel (CSV)</button><button class="btn" data-act="tpl" data-k="fuel">Șablon alimentări</button><label class="btn pri">Import alimentări<input type="file" accept=".xlsx" data-imp="fuel" style="display:none"></label></div>
    <div class="cards">
      <div class="card"><div class="k">Rate lunare</div><div class="v">${F.num(rate)}</div><div class="s">lei</div></div>
      <div class="card"><div class="k">Carburant estimat</div><div class="v">${F.num(est)}</div><div class="s">lei, din rute × ${F.monthDays(ym)} zile${cl?', păstrat la închidere':''}</div></div>
      <div class="card"><div class="k">Carburant real</div><div class="v">${nReal?F.num(real):'—'}</div><div class="s">${nReal?'lei, pentru '+nReal+' din '+rows.length+' mașini':'nicio alimentare în '+ymTxt(ym)}</div></div>
      <div class="card"><div class="k">Real față de estimat</div><div class="v" style="color:${pct==null?'inherit':(pct>10?'var(--bad)':(pct<-10?'var(--warn)':'var(--ok)'))}">${pct==null?'—':(dif>0?'+':'')+F.num(dif)}</div><div class="s">${pct==null?'lipsesc datele reale':'lei ('+(pct>0?'+':'')+F.num(pct)+'%), doar mașinile cu alimentări'}</div></div>
      <div class="card"><div class="k">Km reali față de estimați</div><div class="v" style="color:${kPct==null?'inherit':(kPct>10?'var(--bad)':(kPct<-10?'var(--warn)':'var(--ok)'))}">${kPct==null?'—':(kPct>0?'+':'')+F.num(kPct)+'%'}</div><div class="s">${kPct==null?'lipsesc km de bord':F.num(kmR)+' față de '+F.num(kmEc)+' km, '+nKm+(nKm===1?' mașină':' mașini')}</div></div>
      <div class="card"><div class="k">Cost total</div><div class="v">${F.num(rate+(nReal?real+sum(x=>x.has?0:x.est):est))}</div><div class="s">lei: rate + carburant ${nReal?(nReal<rows.length?'real, estimat unde lipsește':'real'):'estimat'}</div></div>
    </div>
    <div class="panel scroll"><table id="costT"><thead><tr><th rowspan="2">Nr auto</th><th rowspan="2">Șofer</th><th colspan="3" class="gh">Kilometri pe lună</th><th colspan="2" class="gh">Consum (l/100 km)</th><th colspan="3" class="gh">Carburant (lei)</th><th rowspan="2" class="n">Rată lunară</th><th rowspan="2" class="n">Cost total</th><th rowspan="2" class="n">Cost / om</th></tr>
      <tr><th class="n gl">Estimați</th><th class="n">Reali (bord)</th><th class="n">Dif.</th><th class="n gl">Estimat</th><th class="n">Real</th><th class="n gl">Estimat</th><th class="n">Real</th><th class="n">Dif.</th></tr></thead><tbody>
    ${rows.map(x=>{ const p=(x.has&&x.est)?x.diff/x.est*100:null, k=x.k, cd=(k.ok&&k.cons&&x.cons)?(k.cons-x.cons)/x.cons*100:null;
      return `<tr class="${(x.r.src||k.ok||x.byEst)?'click':''}" data-act="${(x.r.src||k.ok||x.byEst)?'fuelDetail':''}" data-id="${esc(x.c.id)}"><td class="nw"><b>${esc(x.c.plate)}</b>${x.rent?'<br><span class="badge b-rent">închiriată</span>':''}${x.c.gone?'<br><span class="badge b-bad" title="Mașina nu mai este în registru; rândul vine din luna închisă">ștearsă din registru</span>':(F.isOut(x.c)?'<br><span class="badge b-pr">scoasă din flotă</span>':'')}</td><td class="cw2">${esc(x.drv)}</td>
      <td class="n gl">${x.km?F.num(x.km):(x.sh>0?'<span class="small">fără rută</span>':'—')}${x.sh<1?`<br><span class="small">${esc(x.st)}</span>`:''}</td>
      <td class="n wr" title="${esc(kmTip(k))}">${k.ok?`<b>${F.num(k.kmMonth)}</b>${k.ign?` <span class="badge b-warn">${k.ign===1?'1 citire ignorată':k.ign+' citiri ignorate'}</span>`:''}<br><span class="small">${F.num(k.km)} km în ${k.wd} zile lucr.</span>`:(x.byEst?`${x.km?F.num(x.km):'—'} <span class="badge b-warn">după estimare</span><br><span class="small">km de bord greșiți</span>`:(k.why?`<span class="small">${esc(k.why)}</span>`:'—'))}</td>
      <td class="n">${x.kd==null?'—':pctBadge(x.kd)}</td>
      <td class="n gl">${F.num(x.cons,1)}</td><td class="n">${(k.ok&&k.cons)?`<b style="color:${cd>10?'var(--bad)':'inherit'}">${F.num(k.cons,1)}</b>`:(x.cA?`<span title="Aproximativ: litrii alimentați în lună ÷ km din rută">≈ ${F.num(x.cA,1)}</span>`:'—')}</td>
      <td class="n gl">${x.est?F.num(x.est):'—'}</td>
      <td class="n wr">${x.has?`<b>${F.num(x.r.cost)}</b><br><span class="small">${F.num(x.r.liters)} l${x.pR?' · '+F.num(x.pR,2)+' lei/l':''} · ${x.r.src}</span>`:(x.r.src?`<span class="small">${F.num(x.r.liters)} l · ${x.r.src}, fără valoare</span>`:'—')}</td>
      <td class="n nw">${x.diff==null?'—':sgn(x.diff)+(p==null?'':'<br>'+pctBadge(p))}</td>
      <td class="n gl">${x.rate?F.num(x.rate)+(x.rent?'<br><span class="small">chirie'+(x.sh<1?', pe zilele din lună':'')+'</span>':''):'—'}${x.rt?'<br><span class="small">'+esc(x.rt)+'</span>':''}</td><td class="n">${x.has?'<b>'+F.num(x.rate+x.r.cost)+'</b>':((x.rate||x.est)?F.num(x.rate+x.est)+'<br><span class="small">estimat</span>':'—')}</td>
      <td class="n">${perHead(x.tot, x.ppl)}</td></tr>`; }).join('')||'<tr><td colspan="13" class="empty">Registrul de mașini este gol.</td></tr>'}
    </tbody></table></div>
    ${cl?`<div class="note"><b>Luna ${esc(ymTxt(ym))} este închisă.</b> Estimarea este cea de la închidere: ${F.num(price,2)} lei/l, ${F.num(cl.days)} zile lucrătoare, rutele, ratele și oamenii de atunci. Alimentările și km reali se pot completa sau corecta în continuare. „Redeschide luna” o calculează din nou din datele de azi.</div>`:''}
    <p class="small"><b>Estimat:</b> km = km pe sens × 2 × curse pe zi × zile lucrătoare; carburant = km × consum ÷ 100 × ${F.num(price,2)} lei/l (prețul și consumul implicit se schimbă în Setări). <b>Rata lunară</b> intră doar în perioada contractului, pe zile în lunile incomplete.<br>
    <b>Închiderea lunii:</b> cât luna e deschisă, estimarea ei se calculează din rutele, prețul și oamenii de azi, deci se schimbă când le modifici. „Închide luna” o păstrează așa cum este.<br>
    <b>Real:</b> carburantul este suma alimentărilor cu data în lună (din fișierul lunar sau, dacă lipsește, din „Km și alimentări”). Km reali vin din kilometrajul de bord: citirile de la alimentări împreună cu cele introduse în Mașini („+ km”). Se iau km dintre prima și ultima citire a lunii (sau de la ultima citire din luna dinainte), aduși la zilele lucrătoare ale lunii; o citire la început și una la sfârșit de lună dau cifra exactă. Consumul real se calculează doar între alimentări (litri ÷ km), deci nu depinde de luna în care s-a alimentat; presupune alimentări la plin.<br>
    <b>Km de bord greșiți:</b> o citire de la alimentări care nu se potrivește cu celelalte (kilometrii scad, sar cu peste 1.000 km pe zi sau dau un consum sub 2,5 ori peste 35 l/100 km) este ignorată, iar calculul merge pe citirile rămase. Citirile introduse în Mașini („+ km”) sunt luate ca sigure. Dacă nu rămân destule citiri bune, luna se calculează <b>după estimare</b>: km din rută și consum aproximativ din litrii alimentați.<br>
    Click pe o mașină pentru comparația completă și pentru împărțirea diferenței pe kilometri, consum și preț.<br>
    <b>Cost / om</b> = costul total al mașinii împărțit la oamenii pe care îi transportă: șoferul angajat și pasagerii de pe rutele ei.</p>
    ${persCostHtml(ym)}
    ${extCostHtml(ym, rate+(nReal?real+sum(x=>x.has?0:x.est):est))}`;
  $$('[data-extinv]').forEach(i=>i.addEventListener('change',e=>{ const cid=e.target.dataset.extinv, val=e.target.value, inv=Object.assign({}, (F.costOf('extinv_'+cid)||{}).inv||{}); if(val==='' || !(Number(val)>=0)) delete inv[ym]; else inv[ym]=Number(val);
    setTimeout(()=>{ DB.saveCost('extinv_'+cid,{ext:true, inv}).then(()=>toast(val===''?'Factura a fost ștearsă.':'Factura a fost salvată.')).catch(fail); },0); }));
  $('#cMonth').addEventListener('change',e=>{ const v=e.target.value; if(v) setTimeout(()=>{ ui.cm=v; render(); },0); });
  $('#cDays').addEventListener('change',e=>{ const md=Object.assign({}, S.settings.monthDays||{}), v=e.target.value; if(v===''||Number(v)===F.weekdays(ym)) delete md[ym]; else md[ym]=Number(v);
    setTimeout(()=>{ DB.saveSettings(Object.assign({}, S.settings, {monthDays:md})).catch(fail); },0); });
}
function openFuel(id){
  const ym=ui.cm, f=S.fuel.find(x=>x.carId===id && x.month===ym), x=costRows(ym,true).find(r=>r.c.id===id), c=x?x.c:null; if(!c || !x || !(x.r.src || x.k.ok || x.byEst)) return;
  const fills=F.fuelFills(c,ym), k=x.k, pE=x.pE, sp=x.sp, p=(x.has&&x.est)?x.diff/x.est*100:null, md=F.monthDays(ym);
  const mk=F.odoMarks(c), pmo=F.prevMonth(ym), prev=F.fuelFills(c,pmo).filter(i=>i.odo>0 && !mk.bad.has(F.fillKey(pmo,i))).pop()||null; let last=prev?prev.odo:null, accL=0;
  /* consumul pe plin se socoteste intre alimentarile cu km buni; litrii celor cu km ignorati se aduna la urmatoarea */
  const rowsF=fills.map(i=>{ const bad=i.odo>0 && mk.bad.has(F.fillKey(ym,i)); let kmI=null, c100=null; accL+=i.liters||0;
    if(i.odo>0 && !bad){ if(last!=null && i.odo>last){ kmI=i.odo-last; c100=accL>0?accL/kmI*100:null; } last=i.odo; accL=0; } return Object.assign({kmI, c100, bad}, i); });
  const nBad=rowsF.filter(i=>i.bad).length, exR=F.odoExtra(c,ym).map(e=>Object.assign({read:true, bad:!!(e.key && mk.bad.has(e.key))}, e)), ref=i=>i.logId?`data-olog="${esc(i.logId)}"`:`data-oix="${i.ix}"`;
  const line=(t,v,why)=>`<tr><td>${t}<br><span class="small">${why}</span></td><td class="n nw"><b style="color:${v>0.5?'var(--bad)':(v<-0.5?'var(--ok)':'inherit')}">${sgn(v)} lei</b></td></tr>`;
  modalEl.innerHTML=`<div class="ov"><div class="modal" style="max-width:900px"><div class="mh"><h2>${esc(c.plate)} – carburant ${ymTxt(ym)}</h2><button class="x" data-act="closeModal">✕</button></div>
    <div class="mb" ${f?`data-fid="${esc(f.id)}"`:''}>
      ${x.sh<1?`<div class="note">În luna aceasta mașina a mers doar o parte din zile: <b>${esc(x.st)}</b>. Kilometrii estimați, kilometrii reali pe lună${x.rent?' și chiria':''} sunt socotiți pentru aceste zile.</div>`:''}
      ${x.byEst?`<div class="note warn"><b>Km de bord sunt scriși greșit și nu pot fi folosiți.</b> ${mk.conflict?'Citirile introduse în Mașini („+ km”) se contrazic între ele: corectează-le acolo.':'Nu au rămas destule citiri bune ca să socotim kilometrii lunii.'} Până atunci, luna este calculată <b>după estimare</b>: kilometrii din rută și consumul din litrii alimentați în lună. Corectează kilometrii în coloana „Km bord” (rândurile cu roșu) și apasă „Salvează km de bord”, sau adaugă o citire sigură din Mașini.</div>`
        :(nBad||k.ign)?`<div class="note warn"><b>${(nBad||k.ign)===1?'O citire de km a fost ignorată':(nBad||k.ign)+' citiri de km au fost ignorate'}.</b> Rândurile marcate cu roșu nu se potrivesc cu celelalte citiri: kilometrii scad, sar prea mult sau dau un consum imposibil. Calculul de mai jos folosește citirile rămase. Aplicația păstrează șirul cel mai lung de citiri care se potrivesc între ele; dacă de fapt celelalte sunt greșite, corectează-le pe acelea. Valoarea corectă se scrie în coloana „Km bord”, apoi „Salvează km de bord”.</div>`:''}
      <div class="panel scroll"><table id="fuelCmp"><thead><tr><th></th><th class="n">Estimat</th><th class="n">Real</th><th class="n">Diferență</th></tr></thead><tbody>
        <tr><td>Kilometri pe lună</td><td class="n">${x.km?F.num(x.km):'fără rută'}</td><td class="n">${k.ok?`<b>${F.num(k.kmMonth)}</b><br><span class="small">${F.num(k.km)} km de bord, ${dm(k.from)} – ${dm(k.to)}, ${k.wd} zile lucrătoare → ${md} zile</span>`:(x.byEst?`${x.km?F.num(x.km):'—'}<br><span class="small">după estimare, din rută</span>`:`<span class="small">${esc(k.why||'—')}</span>`)}</td><td class="n">${x.kd==null?(x.byEst?'<span class="badge b-warn">după estimare</span>':'—'):pctBadge(x.kd)}</td></tr>
        <tr><td>Consum (l/100 km)</td><td class="n">${F.num(x.cons,1)}</td><td class="n">${(k.ok&&k.cons)?`<b>${F.num(k.cons,1)}</b><br><span class="small">${F.num(k.liters,2)} l la ${F.num(k.consKm)} km, între alimentări</span>`:(x.cA?`≈ ${F.num(x.cA,1)}<br><span class="small">${F.num(x.r.liters,2)} l alimentați în lună la ${F.num(x.km)} km din rută</span>`:'—')}</td><td class="n">${(k.ok&&k.cons&&x.cons)?pctBadge((k.cons-x.cons)/x.cons*100):((x.cA&&x.cons)?pctBadge((x.cA-x.cons)/x.cons*100):'—')}</td></tr>
        <tr><td>Preț carburant (lei/l)</td><td class="n">${F.num(pE,2)}</td><td class="n">${x.pR?'<b>'+F.num(x.pR,2)+'</b>':'—'}</td><td class="n">${(x.pR&&pE)?pctBadge((x.pR-pE)/pE*100):'—'}</td></tr>
        <tr><td><b>Carburant (lei)</b></td><td class="n">${x.est?F.num(x.est):'—'}</td><td class="n">${x.has?`<b>${F.num(x.r.cost)}</b><br><span class="small">${F.num(x.r.liters,2)} l alimentați în lună</span>`:'—'}</td><td class="n nw">${x.diff==null?'—':'<b>'+sgn(x.diff)+'</b>'+pctBadge(p)}</td></tr>
      </tbody></table></div>
      ${(sp && x.byEst)?`<h4 style="margin:14px 0 6px">De unde vine diferența de ${sgn(x.diff)} lei (după estimare)</h4>
      <div class="panel"><table id="fuelSplit"><tbody>
        ${line('Consum', sp.cons, '≈ '+F.num(x.cA,1)+' l/100 km (litrii lunii la km din rută) față de '+F.num(x.cons,1)+' estimat')}
        ${line('Preț pe litru', sp.price, F.num(sp.pR,2)+' lei/l plătit față de '+F.num(pE,2)+(x.closed?' păstrat la închiderea lunii':' din Setări'))}
      </tbody></table></div>
      <p class="small">Kilometrii sunt luați din rută, deci diferența se împarte doar pe consum și preț. Rândul „Consum” cuprinde și drumurile în afara rutei și carburantul rămas în rezervor de la o lună la alta; după ce corectezi km de bord, apar separat.</p>`
      :sp?`<h4 style="margin:14px 0 6px">De unde vine diferența de ${sgn(x.diff)} lei</h4>
      <div class="panel"><table id="fuelSplit"><tbody>
        ${line('Kilometri', sp.km, F.num(k.kmMonth)+' km reali față de '+F.num(x.km)+' estimați din rută')}
        ${line('Consum', sp.cons, F.num(k.cons,1)+' l/100 km real față de '+F.num(x.cons,1)+' estimat')}
        ${line('Preț pe litru', sp.price, F.num(sp.pR,2)+' lei/l plătit față de '+F.num(pE,2)+(x.closed?' păstrat la închiderea lunii':' din Setări'))}
        ${line('Carburant din rezervor, de la o lună la alta', sp.stock, sp.stock<0?'în lună s-a consumat mai mult decât s-a alimentat: s-a mers și cu carburant din luna dinainte':'o parte din carburantul alimentat în lună a rămas pentru luna următoare')}
      </tbody></table></div>
      <p class="small">Cele patru rânduri adunate dau exact diferența. Carburantul consumat efectiv în lună, calculat din km și consumul real: ${F.num(sp.used)} lei.</p>`
      :`<p class="small" style="margin-top:10px">Diferența nu poate fi împărțită pe kilometri, consum și preț: ${!x.has?'lipsește valoarea alimentărilor':(!(x.km>0)?'mașina nu are rută, deci nu există km estimați':(k.ok?'lipsesc litrii':(k.why||'lipsesc km de bord')))}.</p>`}
      <h4 style="margin:14px 0 6px">Alimentări</h4>

      <div class="panel scroll"><table id="fuelT"><thead><tr><th>Data</th><th class="n">Litri</th><th class="n">Valoare (lei)</th><th class="n">Lei / litru</th><th class="n">Km bord</th><th class="n">Km de la alimentarea dinainte</th><th class="n">l/100 km</th><th>Observații</th></tr></thead><tbody>
      ${prev?`<tr style="color:var(--mute)"><td>${F.fmtDate(prev.date)}</td><td class="n" colspan="3">ultima alimentare din luna dinainte</td><td class="n">${F.num(prev.odo)}</td><td></td><td></td><td></td></tr>`:''}
      ${rowsF.concat(exR).sort((p,q)=>p.date<q.date?-1:p.date>q.date?1:(p.odo||0)-(q.odo||0)).map(i=>i.read?`<tr style="color:var(--mute)"><td>${F.fmtDate(i.date)}</td><td class="n" colspan="3">citire de km, fără alimentare</td><td class="n">${i.bad?'<s>'+F.num(i.odo)+'</s>':F.num(i.odo)}</td><td class="n">${i.bad?'<span class="badge b-bad">ignorată</span>':''}</td><td></td><td class="small">${esc(odoSrc[i.src])}${i.time?' · '+esc(i.time):''}</td></tr>`:`<tr><td>${F.fmtDate(i.date)}</td><td class="n">${i.liters?F.num(i.liters,2):'—'}</td><td class="n">${i.cost?F.num(i.cost,2):'—'}</td><td class="n">${(i.liters&&i.cost)?F.num(i.cost/i.liters,2):'—'}</td><td class="n"><input type="number" class="odo" min="0" step="1" ${ref(i)} data-old="${i.odo==null?'':i.odo}" value="${i.odo==null?'':i.odo}" style="width:110px;text-align:right${i.bad?';border-color:var(--bad);color:var(--bad)':''}">${(i.odo0!=null && i.odo0!==i.odo)?`<br><span class="small" title="Valoarea din fișier, înainte de corectare">inițial ${F.num(i.odo0)}</span>`:''}</td><td class="n">${i.bad?'<span class="badge b-bad" title="Nu se potrivește cu celelalte citiri; nu intră în calcul până e corectată">ignorat</span>':(i.kmI?F.num(i.kmI):'—')}</td><td class="n">${i.c100?F.num(i.c100,1):'—'}</td><td>${esc(i.note||'')}</td></tr>`).join('')}
      <tr><td><b>Total</b></td><td class="n"><b>${F.num(x.r.liters,2)}</b></td><td class="n"><b>${F.num(x.r.cost,2)}</b></td><td class="n">${x.pR?F.num(x.pR,2):'—'}</td><td></td><td class="n">${(k.ok&&k.consKm)?'<b>'+F.num(k.consKm)+'</b>':''}</td><td class="n">${(k.ok&&k.cons)?'<b>'+F.num(k.cons,1)+'</b>':''}</td><td></td></tr></tbody></table></div>
      <p class="small">Kilometrii de bord se pot corecta direct în tabel; valoarea inițială rămâne notată sub cea nouă. Consumul pe fiecare alimentare = litrii puși ÷ km de la alimentarea dinainte cu km buni; e corect când se alimentează la plin. ${f?'Fișier încărcat '+(f.at?'la '+F.fmtDate(F.iso(new Date(f.at))):'')+(f.by?' de '+esc(f.by):'')+'.':'Alimentări introduse de mână în „Km și alimentări”.'}</p></div>
    <div class="mf">${f?'<button class="btn danger" data-act="delFuel">Șterge alimentările acestei luni</button>':''}<span style="flex:1"></span>${fills.length?`<button class="btn pri" data-act="saveOdo" data-id="${esc(id)}">Salvează km de bord</button>`:''}<button class="btn" data-act="closeModal">Închide</button></div></div></div>`;
  $$('input.odo',modalEl).forEach(i=>i.addEventListener('keydown',e=>{ if(e.key==='Enter'){ e.preventDefault(); act.saveOdo($('[data-act=saveOdo]',modalEl)); } }));
}

/* ================= Sabloane si import Excel ================= */
const IMP={
  emps:{ sheet:'Angajati', file:'sablon_angajati.xlsx', cols:[['name','Nume','nume',24],['first','Prenume','prenume',24],['project','Proiect','proiect',12],['loc','Localitate','localitate',26],['county','Județ','judet',14],['program','Program de lucru','program',20],['plate','Nr auto (mașina pe care e alocat)','nr auto|numar auto|nr masina|numar masina|masina',30],['pers','Vine cu mașina personală (da)','vine cu masina|masina personala|masina proprie|cu masina personala|personala',28],['carrier','Firmă de transport (mașină externă)','firma de transport|firma transport|firma externa|transport extern',30],['xseats','Locuri (mașina firmei)','locuri',18],['note','Observații','observatii',34]],
    adm:[['card','Card carburant, lei pe lună (la mașina personală)','card',36]] },
  cars:{ sheet:'Masini', file:'sablon_masini.xlsx', cols:[['plate','Nr auto','nr auto',14],['project','Proiect','proiect',12],['model','Marcă / model','marca',24],['seats','Locuri','locuri',9],['itp','ITP (zz.ll.aaaa)','itp',16],['driver','Șofer implicit','sofer',26],['cons','Consum (l / 100 km)','consum',18],['note','Observații','observatii',30]],
    adm:[['km','Km contractuali','km contractuali',16],['unit','Km pe (an / total)','km pe',18],['from','Contract de la','contract de la',15],['to','Contract până la','contract pana la',16],['cost','Rată lunară (lei)','rata lunara|cost lunar',16],['card','Limită card carburant (lei pe lună)','limita card',30]] }
};
IMP.projs={ sheet:'Proiecte', file:'sablon_proiecte.xlsx', cols:[['project','Proiect','proiect',26],['resp','Responsabil','responsabil',30],['phone','Telefon','telefon|tel',18]] };
IMP.fuel={ sheet:'Alimentari', file:'sablon_alimentari.xlsx', cols:[['plate','Nr auto','nr auto|numar auto|nr inmatriculare|numar inmatriculare|numar de inmatriculare|inmatriculare|nr masina|numar masina|vehicul|masina',14],['date','Data','data',14],['liters','Litri','litri|cantitate|volum',10],['cost','Valoare (lei)','valoare|suma|cost|pret total|total',14],['odo','Km bord','km|kilometraj|odometru',12],['note','Observații','observatii|statie|benzinarie|locatie|produs',30]] };
const impCols=k=>IMP[k].cols.concat((k==='cars'||k==='emps')&&F.isAdmin()?IMP[k].adm:[]);
function prepFuel(data){
  const out=data.map(o=>{ const plate=F.plateFmt(cellTxt(o.plate)), id=F.plateId(plate), car=S.cars.find(c=>c.id===id), date=toIso(o.date), lit=toNum(o.liters), cost=toNum(o.cost), odo=toNum(o.odo);
    const it={n:o._n, cells:[car?car.plate:plate, cellTxt(o.date), cellTxt(o.liters), cellTxt(o.cost), cellTxt(o.odo)], st:'new', msg:''}, bad=m=>{ it.st='err'; it.msg=m; return it; };
    if(id.length<3) return bad('lipsește numărul auto'); if(!car) return bad('mașina '+plate+' nu este în registrul „Mașini”');
    if(!date) return bad(date===null?'dată neînțeleasă':'lipsește data');
    if((lit!==null&&isNaN(lit)) || (cost!==null&&isNaN(cost))) return bad('litri sau valoare neînțelese'); if(!(cost>0) && !(lit>0)) return bad('lipsesc și litrii, și valoarea');
    it.cells[1]=F.fmtDate(date); it.cells[2]=lit==null?'':F.num(lit,2); it.cells[3]=cost==null?'':F.num(cost,2); it.cells[4]=(odo==null||isNaN(odo))?'':F.num(odo);
    if(!(cost>0)){ it.warn=true; it.msg='fără valoare în lei – nu intră în comparația de cost'; }
    it.obj={carId:id, date, liters:lit||0, cost:cost||0, odo:(odo==null||isNaN(odo))?null:odo, note:cellTxt(o.note)}; return it; });
  /* km de bord care nu se potrivesc cu citirile stiute sau intre ele: randul se importa, dar e semnalat */
  const by={}; out.forEach(it=>{ if(it.obj && it.obj.odo>0) (by[it.obj.carId]=by[it.obj.carId]||[]).push(it); });
  Object.keys(by).forEach(id=>{ const car=S.cars.find(c=>c.id===id), months=new Set(by[id].map(it=>it.obj.date.slice(0,7))), known=F.odoAll(car).filter(x=>!x.ign && !(x.src==='alimentare' && months.has(x.date.slice(0,7)))); let mx=null;
    by[id].slice().sort((p,q)=>p.obj.date<q.obj.date?-1:p.obj.date>q.obj.date?1:p.obj.odo-q.obj.odo).forEach(it=>{ const o=it.obj, pv=known.filter(x=>x.date<o.date).pop(), nx=known.find(x=>x.date>o.date); let m='';
      if(mx && o.odo<mx.odo) m='km de bord mai mici decât la alimentarea din '+F.fmtDate(mx.date)+' ('+F.num(mx.odo)+')';
      else if(pv && o.odo<pv.odo) m='km de bord mai mici decât citirea din '+F.fmtDate(pv.date)+' ('+F.num(pv.odo)+')';
      else if(nx && o.odo>nx.odo) m='km de bord mai mari decât citirea din '+F.fmtDate(nx.date)+' ('+F.num(nx.odo)+')';
      if(m){ it.warn=true; it.msg=(it.msg?it.msg+'; ':'')+m+' – de verificat după import'; } else mx=o; }); });
  return out;
}
function saveBlob(name, blob){ const el=document.createElement('a'); el.href=URL.createObjectURL(blob); el.download=name; document.body.appendChild(el); el.click(); el.remove(); }
async function makeTemplate(k){
  await F.loadExcel(); const wb=new ExcelJS.Workbook(), ws=wb.addWorksheet(IMP[k].sheet), cols=impCols(k), projs=F.visibleProjects().filter(F.canEdit);
  ws.columns=cols.map(c=>({header:c[1], width:c[3]})); ws.views=[{state:'frozen', ySplit:1}];
  ws.getRow(1).eachCell(c=>{ c.font={bold:true,color:{argb:'FFFFFFFF'}}; c.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF002664'}}; c.alignment={vertical:'middle'}; }); ws.getRow(1).height=22;
  if(k==='projs'){ ws.getColumn(3).numFmt='@'; (S.settings.projects||[]).forEach(pp=>{ const r=F.projResp(pp); ws.addRow([pp, r.name||null, r.phone||null]); }); }
  cols.forEach((c,i)=>{ const list=k==='projs'?'':c[0]==='project'?projs.join(','):(c[0]==='unit'?'an,total':(c[0]==='pers'?'da':(c[0]==='program'?F.progNamesAll().join(',').slice(0,250):''))), strict=c[0]!=='program';
    if(['itp','from','to','date'].includes(c[0])) ws.getColumn(i+1).numFmt='dd.mm.yyyy';
    if(list) for(let r=2;r<=1000;r++) ws.getCell(r,i+1).dataValidation={type:'list', allowBlank:true, formulae:['"'+list+'"'], showErrorMessage:strict, errorTitle:'Valoare nepermisă', error:'Alege din listă: '+list}; });
  const info=wb.addWorksheet('Instructiuni'); info.getColumn(1).width=110;
  const lines=k==='projs'?['Foaia „Proiecte” are câte un proiect pe rând și este deja completată cu proiectele și responsabilii din Setări. Adaugă rânduri noi dedesubt sau schimbă responsabilii, apoi încarcă fișierul cu „Import Excel”.','Proiect – obligatoriu: doar litere, cifre, spațiu, „-” și „_”, cel mult 20 de caractere. Un proiect care nu există se adaugă; unul care există rămâne cum este scris în Setări (majusculele nu contează).','Responsabil – opțional. Același nume scris la mai multe proiecte este un singur responsabil, cu toate acele proiecte. Celula goală nu schimbă responsabilul pe care proiectul îl are deja.','Telefon – opțional; ajunge scris o singură dată la un responsabil, se pune la toate proiectele lui.','Importul nu șterge niciun proiect și niciun responsabil: proiectele care lipsesc din fișier rămân neschimbate. Ștergerea se face din Setări.','Programele de lucru ale proiectelor nu se schimbă la import.']
    :k==='fuel'?['Completează foaia „Alimentari”, câte o alimentare pe rând, începând cu rândul 2. Poți încărca și direct fișierul primit de la furnizorul cardurilor, dacă are coloane cu numărul auto, data și valoarea.','Nr auto – obligatoriu; mașina trebuie să existe în registrul „Mașini”.','Data – dată Excel sau text de forma zz.ll.aaaa.','Litri și Valoare (lei) – cel puțin una dintre ele; comparația de cost folosește valoarea în lei.','Km bord – opțional.','La import, alimentările unei mașini dintr-o lună ÎNLOCUIESC ce era deja încărcat pentru acea mașină și acea lună. Poți reîncărca oricând fișierul unei luni fără să se dubleze nimic.','Exemplu: B 261 DSV | 05.12.2026 | 62,40 | 468,00 | 45210']
    :k==='emps'?['Completează foaia „Angajati”, câte un angajat pe rând, începând cu rândul 2. Nu schimba denumirile coloanelor.','Nume și Prenume – în coloane separate; numele este obligatoriu. La import cele două se unesc, iar în aplicație angajatul apare cu numele complet (Nume Prenume). Merge și un fișier mai vechi, cu numele complet scris în coloana „Nume”.','Proiect – obligatoriu, unul dintre: '+projs.join(', ')+'.','Localitate – numele localității din care vine angajatul, scris ca în nomenclator (ex. Potlogeni-Deal). Diacriticele nu contează.','Județ – opțional, dar recomandat când există mai multe localități cu același nume. Poți scrie indicativul auto (DB) sau denumirea (Dâmbovița).','Program de lucru – opțional: '+F.progNamesAll().join(', ')+' (din lista celulei). „Ture” fără literă înseamnă că lucrează în ture, dar nu știi încă în care: apare cu toate orele turelor proiectului lui, până îi alegi tura. Proiectele pot avea ore proprii de tură (Setări → Program de lucru). Turele își schimbă orele între ele în fiecare săptămână, iar aplicația arată singură programul săptămânii. Pentru alt program scrie orele (ex. 07:00 - 15:30).','Un angajat care există deja (același nume, același proiect și aceeași localitate) este actualizat, nu dublat.','Dacă un nume apare cu altă localitate decât în lista de angajați sau de două ori în fișier cu localități diferite, la import ești întrebat dacă este aceeași persoană sau alta.','Nr auto – opțional: mașina pe care e alocat angajatul (o mașină din registrul „Mașini” sau numărul unei mașini personale / externe care are deja rută). La import, aplicația pune angajații pe ruta mașinii sau creează ruta: opririle sunt localitățile lor, plecarea e de la șoferul implicit al mașinii din registru, destinația e depozitul, iar traseul se calculează singur. Rutele create sau schimbate apar în Flotă cu eticheta „de verificat”.','Șoferul nu se scrie în fișier: este șoferul implicit al mașinii, din registrul „Mașini”. Cine era deja pe ruta mașinii și nu apare în fișier rămâne pe ea.','Vine cu mașina personală – scrie „da” la angajatul care vine cu mașina lui. La import i se creează ruta de tip „mașină personală”, cu el șofer și plecarea din localitatea lui (4 locuri pentru colegi; se schimbă din fereastra rutei). În „Nr auto”, pe rândul lui, scrii numărul mașinii lui (opțional). Colegii pe care îi ia au același număr în „Nr auto”, fără „da”.'].concat(F.isAdmin()?['Card carburant, lei pe lună – doar la rândurile cu „da”: suma lunară a cardului de carburant al mașinii personale. Coloana apare doar în șablonul administratorilor.']:[]).concat(['Exemplu: Popescu | Ion | '+(projs[0]||'ADR')+' | Poroinica | DB | Tura A | B 101 ABC','Firmă de transport – pentru mașina unei firme externe (microbuz, autobuz), care nu e în registrul „Mașini”: scrie numărul ei la „Nr auto” și numele firmei aici. La import se creează ruta de tip „firmă externă”, cu angajații din fișier ca pasageri; firma se adaugă singură în Setări dacă nu există. „Locuri” = locurile mașinii firmei (opțional; ajunge pe un singur rând). Dacă firma vine cu două mașini pe aceeași rută, scrie-le cu „/” (B 11 DLS / B 444 DLS): ruta ia primul număr, iar al doilea rămâne în observațiile ei.','Exemplu, mașină personală: Ionescu | Dan | '+(projs[0]||'ADR')+' | Titu | DB | Tura A | DB 12 ABC | da   ·   colegul lui: Marin | Gigi | '+(projs[0]||'ADR')+' | Titu | DB | Tura A | DB 12 ABC'])
    :['Completează foaia „Masini”, câte o mașină pe rând, începând cu rândul 2. Nu schimba denumirile coloanelor.','Nr auto – obligatoriu (ex. B 261 DSV).','Proiect – opțional, unul dintre: '+projs.join(', ')+'. Dacă îl lași gol la o mașină nouă, în listă apare proiectul rutei pe care merge mașina.','Locuri – cu tot cu șofer; dacă lipsește la o mașină nouă, se pune 7.','Consum – litri la 100 km, pentru estimarea carburantului; dacă lipsește, se folosește consumul implicit din Setări.','ITP și datele de contract – ca dată Excel sau text de forma zz.ll.aaaa.','O mașină care există deja în registru este actualizată: celulele goale nu șterg nimic.'].concat(F.isAdmin()?['Km pe – „an” dacă numărul de km contractuali este pe an, „total” dacă este pe toată perioada contractului (atunci sunt necesare și datele contractului).','Rata lunară și limita cardului – în lei.']:[]).concat(['Șofer implicit – numele șoferului căruia îi este arondată mașina. Dacă numele se regăsește o singură dată în lista de angajați, se leagă de acel angajat și localitatea lui devine punctul de plecare al rutei.','Exemplu: B 261 DSV | Ford Transit | 9 | 09.06.2029 | Popa Marius']);
  lines.forEach(t=>info.addRow([t])); info.getRow(1).font={bold:true};
  saveBlob(IMP[k].file, new Blob([await wb.xlsx.writeBuffer()],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
}
const cellVal=v=>{ if(v==null) return ''; if(v instanceof Date) return v; if(typeof v==='object'){ if(v.richText) return v.richText.map(r=>r.text).join(''); if(v.result!==undefined) return cellVal(v.result); if(v.text!==undefined) return String(v.text); return ''; } return v; };
const cellTxt=v=>(v instanceof Date)?F.fmtDate(v.toISOString().slice(0,10)):String(v==null?'':v).trim();
const okDate=(y,m,d)=>{ y=+y; m=+m; d=+d; const t=new Date(Date.UTC(y,m-1,d)); return (y>=1990&&y<=2100&&t.getUTCFullYear()===y&&t.getUTCMonth()===m-1&&t.getUTCDate()===d)?y+'-'+String(m).padStart(2,'0')+'-'+String(d).padStart(2,'0'):null; };
const toIso=v=>{ if(v===''||v==null) return ''; if(v instanceof Date) return isNaN(v)?null:okDate(v.getUTCFullYear(),v.getUTCMonth()+1,v.getUTCDate());
  if(typeof v==='number'){ const d=new Date(Math.round((v-25569)*86400000)); return isNaN(d)?null:okDate(d.getUTCFullYear(),d.getUTCMonth()+1,d.getUTCDate()); }
  const s=String(v).trim(); if(!s) return ''; let m=s.match(/^(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{4})(\D.*)?$/); if(m) return okDate(m[3],m[2],m[1]);
  m=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/); return m?okDate(m[1],m[2],m[3]):null; };
const toNum=v=>{ if(v===''||v==null) return null; if(typeof v==='number') return v; let s=String(v).replace(/\s|lei|km/gi,''); if(/^\d{1,3}(\.\d{3})+$/.test(s)) s=s.replace(/\./g,''); else if(s.indexOf(',')>=0) s=s.replace(/\./g,'').replace(',','.'); const n=Number(s); return (s===''||isNaN(n))?NaN:n; };
async function importFile(k, file){
  if(!file) return;
  if(k==='projs' && ui.dirty) return toast('Ai modificări nesalvate în Setări. Apasă întâi „Salvează setările” (sau reîncarcă pagina ca să renunți la ele), apoi importă fișierul.', true);
  try{
    await F.loadExcel(); const wb=new ExcelJS.Workbook(); await wb.xlsx.load(await file.arrayBuffer());
    const ws=wb.worksheets[0]; if(!ws) throw new Error('Fișierul nu are nicio foaie.');
    const rows=[]; ws.eachRow({includeEmpty:false},(row,n)=>{ const arr=[]; row.eachCell({includeEmpty:true},(c,col)=>{ arr[col-1]=cellVal(c.value); }); rows.push({n, a:arr}); });
    const cols=impCols(k); let hi=-1, idx={};
    const syn=c=>c[2].split('|'), find=(h,c)=>{ for(const s of syn(c)){ const ix=h.findIndex(x=>x && x.indexOf(s)===0); if(ix>=0) return ix; } return -1; };
    for(let r=0;r<Math.min(rows.length,25)&&hi<0;r++){ const h=rows[r].a.map(x=>F.norm(cellTxt(x))); if(find(h,cols[0])>=0 && (k!=='fuel' || find(h,cols[1])>=0)){ hi=r; cols.forEach(c=>{ idx[c[0]]=find(h,c); }); if(k==='emps' && idx.pers>=0 && idx.plate===idx.pers) idx.plate=-1; } }
    if(hi<0) throw new Error('Nu găsesc rândul cu denumirile coloanelor (lipsește coloana „'+cols[0][1]+'”'+(k==='fuel'?' sau „Data”':'')+'). Folosește șablonul.');
    if(k==='fuel' && idx.cost<0 && idx.liters<0) throw new Error('Fișierul nu are nici coloană de valoare, nici de litri.');
    const data=rows.slice(hi+1).map(r=>{ const o={_n:r.n}; cols.forEach(c=>{ o[c[0]]=idx[c[0]]>=0?r.a[idx[c[0]]]:''; if(o[c[0]]==null) o[c[0]]=''; }); return o; }).filter(o=>cols.some(c=>cellTxt(o[c[0]])!==''));
    if(!data.length) throw new Error('Fișierul nu conține niciun rând completat sub antet.');
    if(k==='fuel'){ const ms={}; data.forEach(o=>{ const d=toIso(o.date); if(d){ ms[d.slice(0,7)]=1; ms[F.prevMonth(d.slice(0,7))]=1; } }); const need=Object.keys(ms).filter(m=>!DB.hasMonth(m)); if(need.length) await DB.loadMonths(need); }
    ui.imp={k, name:file.name, items:({emps:prepEmps, cars:prepCars, fuel:prepFuel, projs:prepProjs})[k](data)}; showImport();
  }catch(e){ toast('Import eșuat: '+((e&&e.message)||e), true); }
}
/* proiecte si responsabili din Excel: adauga proiectele care lipsesc si pune responsabilii; nu sterge nimic */
function prepProjs(data){
  const st=S.settings, cur=st.projects||[], seen={}, tel=v=>{ let t=cellTxt(v).replace(/\s+/g,' ').trim(); if(/^7\d{8}$/.test(t)) t='0'+t; return t; }, telK=t=>String(t||'').replace(/\D/g,'');
  /* numele cunoscute (scrierea din Setari are intaietate) si telefoanele lor: cele din fisier; daca fisierul nu are niciunul, cel din Setari */
  const known={}; cur.forEach(p=>{ const r=F.projResp(p); if(r.name){ const k=F.norm(r.name), x=known[k]=known[k]||{name:r.name, phones:[], old:[]}; if(r.phone && !x.old.some(q=>telK(q)===telK(r.phone))) x.old.push(r.phone); } });
  const items=data.map(o=>{ const code=cellTxt(o.project).replace(/\s+/g,' ').trim(), name=cellTxt(o.resp).replace(/\s+/g,' ').trim(), phone=tel(o.phone), it={n:o._n, cells:[code,name,phone], st:'new', msg:'', warn:false}, bad=m=>{ it.st='err'; it.msg=m; return it; };
    if(!code) return bad('lipsește proiectul');
    const ex=cur.find(p=>F.norm(p)===F.norm(code));
    if(!ex && !/^[A-Za-z0-9 _-]{1,20}$/.test(code)) return bad(code.length>20?'numele proiectului are '+code.length+' caractere (cel mult 20)':'nume de proiect nepermis: doar litere, cifre, spațiu, „-” și „_” (fără diacritice, „/” sau punct)');
    const k=F.norm(ex||code); if(seen[k]) return bad('proiectul apare de două ori în fișier (rândul '+seen[k]+')'); seen[k]=o._n;
    if(!name && phone) return bad('telefon fără numele responsabilului');
    it.code=ex||code; it.isNew=!ex; it.name=name; it.phone=phone; it.cells[0]=it.code; it.st=ex?'upd':'new';
    if(name){ const x=known[F.norm(name)]=known[F.norm(name)]||{name, phones:[], old:[]}; if(phone && !x.phones.some(q=>telK(q)===telK(phone))) x.phones.push(phone); }
    return it; });
  items.forEach(it=>{ if(it.st==='err') return; const notes=[], old=F.projResp(it.code);
    if(it.name){ const x=known[F.norm(it.name)]; it.name=x.name;                        /* aceeasi scriere a numelui peste tot */
      if(!it.phone && x.phones.length===1) it.phone=x.phones[0];
      else if(!it.phone && !x.phones.length && x.old.length) it.phone=x.old[0];
      else if(x.phones.length>1){ it.warn=true; notes.push('„'+x.name+'” apare cu telefoane diferite ('+x.phones.join(', ')+') – în Setări vor fi rânduri separate; scrie același telefon peste tot'); }
      it.cells[1]=it.name; it.cells[2]=it.phone; }
    else if(old.name){ it.name=old.name; it.phone=old.phone||''; it.kept=true; }
    const same=!it.isNew && F.norm(old.name||'')===F.norm(it.name||'') && (old.name||'')===(it.name||'') && telK(old.phone)===telK(it.phone);
    it.same=same; it.obj={code:it.code, name:it.name, phone:it.phone};
    if(it.isNew) notes.unshift(it.name?'proiect nou, responsabil '+it.name:'proiect nou, fără responsabil');
    else if(same) notes.unshift(it.kept?'există deja; responsabilul rămâne '+old.name:(it.name?'există deja, cu același responsabil':'există deja, fără responsabil'));
    else notes.unshift(old.name?(F.norm(old.name)===F.norm(it.name)?'se schimbă telefonul responsabilului':'responsabilul se schimbă: '+old.name+' → '+it.name):'primește responsabil: '+it.name);
    it.msg=notes.join('; '); });
  return items; }
function prepEmps(data){
  const projs=F.visibleProjects().filter(F.canEdit), d=S.settings.depot||{}, near=d.lat!=null?d:null, seen={};
  const lk=l=>l?F.norm(l.name)+'|'+F.norm(l.county||''):'', lt=l=>l?l.name+(l.county?' ('+l.county+')':''):'fără localitate';
  const items=data.map(o=>{ const name=[cellTxt(o.name),cellTxt(o.first)].filter(Boolean).join(' ').replace(/\s+/g,' ').trim(), it={n:o._n, cells:[name,cellTxt(o.project),cellTxt(o.loc),cellTxt(o.county),cellTxt(o.program)], st:'new', msg:''};
    const pr=cellTxt(o.project), proj=projs.find(p=>F.norm(p)===F.norm(pr)) || (!pr&&projs.length===1?projs[0]:null);
    if(!name){ it.st='err'; it.msg='lipsește numele'; return it; }
    if(!proj){ it.st='err'; it.msg=pr?'proiectul „'+pr+'” nu există sau nu ai drept pe el':'lipsește proiectul'; return it; }
    const f=cellTxt(o.loc)?F.findLoc(cellTxt(o.loc),cellTxt(o.county),near):{loc:null,note:''}, loc=f.loc||null, prog=proj?F.progCanon(cellTxt(o.program), proj):cellTxt(o.program), notes=[];
    it.key=proj+'|'+F.norm(name); it.lk=loc?lk(loc):(cellTxt(o.loc)?'txt|'+F.norm(cellTxt(o.loc)):''); it.loc=loc; it.proj=proj; it.name=name;
    const tw=seen[it.key]=seen[it.key]||[], dup=tw.find(x=>x.lk===it.lk);
    if(dup){ it.st='err'; it.msg='apare de două ori în fișier, cu aceeași localitate (rândul '+dup.n+')'; return it; } tw.push(it);
    it.mk=ex=>({id:ex?ex.id:F.uid(), project:proj, name, loc:loc||(ex?ex.loc||null:null), note:cellTxt(o.note)||(ex?ex.note||'':''), program:prog||(ex?ex.program||'':'')});
    it.cells[1]=proj; it.cells[4]=prog; if(loc) it.cells[2]=loc.name, it.cells[3]=loc.county;
    if(f.note) notes.push(f.note+(loc?'':'; se importă fără localitate'));
    if(F.progInfo(prog,undefined,proj).fixed) notes.push('program scris ca ore fixe: nu se rotește săptămânal (scrie tura, de exemplu Tura A; dacă lucrează mereu la aceste ore, scrie „fix” după ele)');
    const pls=cellTxt(o.plate).split('/').map(x=>F.plateFmt(x)).filter(x=>F.plateId(x)), pl=pls[0]||'', pid=F.plateId(pl), pl2=pls.slice(1).join(', '), isP=impYes(o.pers), firm=cellTxt(o.carrier).replace(/\s+/g,' ').trim(), xs=toNum(o.xseats), cs=cellTxt(o.card), cardN=cs===''?0:Number(String(cs).replace(/\s/g,'').replace(',','.'));
    it.pl=pid?pl:''; it.pid=pid||'';
    if(isP){ const car=pid?S.cars.find(c=>c.id===pid):null;                /* vine cu masina lui: ruta de tip „masina personala” */
      if(firm) notes.push('rândul are și mașină personală, și firmă de transport – firma nu se ia în seamă');
      if(car){ it.cells[5]=car.plate; notes.push('mașina '+car.plate+' este în registrul „Mașini”, deci nu poate fi trecută ca mașină personală – se importă fără mașină'); }
      else { it.pers=true; it.cells[5]=(pid?pl+' · ':'')+'mașina lui'; if(cs!==''){ if(!(cardN>0)) notes.push('suma de card „'+cs+'” nu este un număr – nu se ia în seamă'); else it.card=cardN; } } }
    else { if(pid){ const car=S.cars.find(c=>c.id===pid), rv=car?null:S.vehicles.find(v=>F.noReg(v) && F.plateId(v.plate)===pid); it.cells[5]=car?car.plate:pl;
        if(car) it.tg={car}; else if(rv && F.canEdit(rv.project)) it.tg={v:rv}; else if(rv) notes.push('ruta mașinii '+pl+' este în proiectul '+rv.project+', pe care nu ai drept – se importă fără mașină'); else it.pend=true;
        if(firm){ if(car) notes.push('mașina '+car.plate+' este în registrul „Mașini”, deci firma de transport „'+firm+'” nu se ia în seamă'); else if(!rv){ it.pend=false; it.xfirm=firm; it.xalso=pl2; it.xseats=(xs>=1 && xs<=80)?xs:0; if(cellTxt(o.xseats)!=='' && !it.xseats) notes.push('numărul de locuri „'+cellTxt(o.xseats)+'” nu este înțeles – ruta se creează fără locuri'); it.cells[5]=pl+(pl2?' / '+pl2:'')+' · '+firm; } } }
      else if(firm) notes.push('firma de transport „'+firm+'” are nevoie și de numărul mașinii (coloana „Nr auto”) – se importă fără mașină');
      if(pl2 && it.tg && it.tg.car) notes.push('în „Nr auto” sunt mai multe numere – se ia primul ('+it.tg.car.plate+')');
      if(cs!=='') notes.push('suma de card se ia în seamă doar la rândurile cu mașină personală („da”)'); }
    it.notes=notes; return it; });
  /* masinile personale declarate in fisier: colegii care au acelasi numar in „Nr auto” merg pe ruta lor */
  { const drv={}; items.forEach(it=>{ if(it.st==='err' || !it.pers || !it.pid) return; if(drv[it.pid]){ it.pers=false; it.card=0; it.cells[5]=it.pl; it.notes.push('numărul '+it.pl+' este deja mașina personală de pe rândul '+drv[it.pid].n+' – se importă fără mașină'); } else drv[it.pid]=it; });
    const xf={}; items.forEach(it=>{ if(it.st==='err' || !it.xfirm) return; if(drv[it.pid]){ it.notes.push('numărul '+it.pl+' este mașina personală de pe rândul '+drv[it.pid].n+' – firma de transport nu se ia în seamă'); it.xfirm=''; it.pend=true; return; }
      const f0=xf[it.pid]=xf[it.pid]||it; if(F.norm(f0.xfirm)!==F.norm(it.xfirm)) it.notes.push('mașina '+it.pl+' apare și cu firma „'+f0.xfirm+'” (rândul '+f0.n+') – rămâne aceea'); it.tg={xk:it.pid}; });
    /* colegii care au numarul unei masini externe din fisier, dar fara firma scrisa, merg pe aceeasi ruta */
    items.forEach(it=>{ if(it.st==='err' || !it.pend) return; if(drv[it.pid]) it.tg={pk:it.pid}; else if(xf[it.pid]){ it.tg={xk:it.pid}; it.pend=false; } else it.notes.push('mașina '+it.pl+' nu e în registrul „Mașini” și nu are rută – se importă fără mașină'+(F.isAdmin()?' (dacă e a unei firme de transport, scrie firma în coloana „Firmă de transport”)':'')); }); }
  /* acelasi nume: in fisier sau in lista existenta */
  items.forEach(it=>{ if(it.st==='err') return; const nn=F.norm(it.name), notes=it.notes;
    const cands=S.emps.filter(e=>e.project===it.proj && F.norm(e.name)===nn), exact=it.loc?cands.find(e=>lk(e.loc)===lk(it.loc)):null;
    const twins=seen[it.key].filter(x=>x!==it), other=S.emps.filter(e=>e.project!==it.proj && F.norm(e.name)===nn);
    let ex=null, ask=false;
    if(exact) ex=exact; else if(cands.length===1 && (!cands[0].loc || !it.loc)) ex=cands[0]; else if(cands.length) ask=true;
    if(twins.length) notes.unshift('același nume și pe rândul '+twins.map(x=>x.n+' ('+(x.loc?lt(x.loc):(x.cells[2]||'fără localitate'))+')').join(', '));
    if(ask) notes.unshift('există deja în '+it.proj+': '+cands.map(e=>lt(e.loc)).join(', '));
    if(other.length) notes.push('același nume există și în '+other.map(e=>e.project+' ('+lt(e.loc)+')').join(', '));
    if(ask || (twins.length && !ex)){ it.st='ask'; it.pick='';
      it.opts=(ask?cands.map(e=>['upd:'+e.id,'Aceeași persoană cu cel din '+lt(e.loc)+(it.loc?' – îi schimb localitatea în '+lt(it.loc):' – îi actualizez datele')]):[]).concat([['new',ask?'Altă persoană cu același nume – o adaug ca angajat nou':'Persoane diferite cu același nume – adaug rândul'],['skip','Nu importa acest rând']]); }
    else { it.obj=it.mk(ex); if(ex) it.st='upd'; }
    it.warn=notes.length>0; it.msg=notes.join('; '); });
  return items;
}
const impYes=x=>['da','d','x','yes','y','1','true','adevarat'].indexOf(F.norm(cellTxt(x)))>=0;
/* ---------- rutele care rezulta din importul de angajati cu numar de masina ---------- */
/* masina personala a unui angajat din fisier: ruta lui (noua sau cea pe care o are deja) + colegii care au numarul ei */
function persPlan(x){ const it=x.drvIt, p={pers:true, car:null, v:null, ms:x.ms, add:[], same:0, moved:[], seats:4, occ:0, noDrv:false};
  if(!it){ p.label=x.pl||'Mașină personală'; p.project=(x.ms[0]||{}).project||''; p.drv=''; p.isNew=true; p.add=x.ms; p.err='șoferul ei nu se importă (rândul lui este sărit sau așteaptă o alegere), deci colegii rămân fără mașină'; return p; }
  const e=it.obj, mine=S.vehicles.find(v=>v.pers && v.driverEmpId===e.id), byPl=it.pid?S.vehicles.find(v=>F.noReg(v) && F.plateId(v.plate)===it.pid && v!==mine):null, other=S.vehicles.find(v=>!v.pers && v.driverEmpId===e.id);
  p.v=mine||null; p.plate=it.pl; p.card=(F.isAdmin() && it.card>0)?it.card:0; p.drvEmp=e; p.drv=e.name; p.project=mine?mine.project:e.project; p.isNew=!mine; p.label=(it.pl?it.pl+' · ':'')+'mașina lui '+e.name;
  const cur=mine?(mine.passengers||[]):[], on=m=>cur.some(q=>q.empId===m.id);
  p.add=x.ms.filter(m=>m.id!==e.id && !on(m)); p.same=x.ms.filter(on).length; p.seats=mine?F.seatsOf(mine):4; p.occ=cur.length+p.add.length; p.over=p.seats>0 && p.occ>p.seats;
  p.moved=p.add.filter(m=>S.vehicles.some(o=>o!==mine && (o.passengers||[]).some(q=>q.empId===m.id))).map(m=>m.name); p.drvOff=S.vehicles.filter(o=>o!==mine && (o.passengers||[]).some(q=>q.empId===e.id)).map(o=>F.vName(o));
  p.noStart=!locOf(e.loc) && !(mine && (mine.stops||[]).some(s=>s.start)); p.plateNew=!!(mine && it.pid && F.plateId(mine.plate)!==it.pid); p.cardNew=p.card>0 && (!mine || Number((F.persCost(mine)||{}).cardSum)!==p.card);
  if(byPl) p.err='numărul '+it.pl+' este deja pe altă rută ('+(byPl.ext?'transport extern':'mașina personală a lui '+(byPl.driver||'altcuiva'))+')';
  else if(other && !mine) p.err=e.name+' este șofer pe '+F.vName(other)+'; schimbă întâi șoferul acelei rute';
  else if(!F.canEdit(p.project)) p.err='nu ai drept pe proiectul '+p.project;
  return p; }
/* masina unei firme de transport, scrisa in fisier: ruta noua de tip „firma externa”, cu angajatii din fisier ca pasageri */
function extPlan(x){ const cnt={}; x.ms.forEach(e=>{ cnt[e.project]=(cnt[e.project]||0)+1; }); const top=Object.keys(cnt).sort((a,b)=>cnt[b]-cnt[a] || a.localeCompare(b))[0];
  const cr=(S.settings.carriers||[]).find(c=>F.norm(c.name)===F.norm(x.firm)), p={ext:true, car:null, v:null, ms:x.ms, add:x.ms, same:0, moved:[], isNew:true, plate:x.pl, firm:cr?cr.name:x.firm, carrier:cr||null, project:top, label:x.pl+(x.also?' (și '+x.also+')':''), also:x.also||'', drv:'', seats:x.seats||0, occ:x.ms.length, noDrv:false, noStart:false};
  p.over=p.seats>0 && p.occ>p.seats; p.moved=x.ms.filter(e=>S.vehicles.some(o=>(o.passengers||[]).some(q=>q.empId===e.id))).map(e=>e.name);
  if(!F.canEdit(top)) p.err='nu ai drept pe proiectul '+top; else if(!cr && !F.isAdmin()) p.err='firma „'+x.firm+'” nu este în Setări; o poate adăuga un administrator';
  return p; }
function routePlan(items){ const g={}, norm=F.norm;
  items.forEach(it=>{ const live=(it.st==='new'||it.st==='upd') && it.obj;
    if(it.pers){ if(live){ const k='p:'+(it.pid||'r'+it.n), gr=g[k]=g[k]||{pers:true, pl:it.pl, ms:[]}; gr.drvIt=it; } return; }
    if(!live || !it.tg) return;
    if(it.tg.xk){ const gr=g['x:'+it.tg.xk]=g['x:'+it.tg.xk]||{ext:true, pl:it.pl, firm:'', seats:0, ms:[]}; if(it.xfirm && !gr.firm) gr.firm=it.xfirm; if(it.xalso && !gr.also) gr.also=it.xalso; if(it.xseats>gr.seats) gr.seats=it.xseats; gr.ms.push(it.obj); return; }
    const k=it.tg.car?'c:'+it.tg.car.id:(it.tg.v?'v:'+it.tg.v.id:'p:'+it.tg.pk); (g[k]=g[k]||{car:it.tg.car||null, v:it.tg.v||null, pers:!!it.tg.pk, pl:it.pl, ms:[]}).ms.push(it.obj); });
  return Object.values(g).map(x=>{ if(x.pers) return persPlan(x); if(x.ext) return extPlan(x); const car=x.car, p={car, ms:x.ms};
    const cnt={}; x.ms.forEach(e=>{ cnt[e.project]=(cnt[e.project]||0)+1; }); const top=Object.keys(cnt).sort((a,b)=>cnt[b]-cnt[a])[0];
    if(car){ const vs=F.carVehicles(car); p.v=vs.find(v=>v.project===top)||vs[0]||null;
      const de=car.driverEmpId?(x.ms.find(e=>e.id===car.driverEmpId)||empById(car.driverEmpId)):null; p.drv=(p.v && p.v.driver) || car.driver || ''; p.drvEmp=(p.v && p.v.driverEmpId && empById(p.v.driverEmpId)) || de || null;
      p.project=p.v?p.v.project:((de && F.canEdit(de.project))?de.project:top); }
    else { p.v=x.v; p.project=x.v.project; p.drv=x.v.driver||''; p.drvEmp=empById(x.v.driverEmpId)||null; }
    p.label=car?car.plate:F.vName(p.v); p.isNew=!p.v;
    const isDrv=e=>(car && ((car.driverEmpId && e.id===car.driverEmpId) || (!car.driverEmpId && car.driver && norm(e.name)===norm(car.driver)))) || (p.v && p.v.driverEmpId && e.id===p.v.driverEmpId);
    const cur=p.v?(p.v.passengers||[]):[]; p.drvIn=x.ms.some(isDrv);
    p.add=x.ms.filter(e=>!isDrv(e) && !cur.some(q=>q.empId===e.id)); p.same=x.ms.filter(e=>!isDrv(e) && cur.some(q=>q.empId===e.id)).length;
    p.moved=p.add.filter(e=>S.vehicles.some(o=>(!p.v || o.id!==p.v.id) && (o.passengers||[]).some(q=>q.empId===e.id))).map(e=>e.name);
    const ref=p.v||{plate:car.plate}; p.seats=car?Number(car.seats)||0:F.seatsOf(p.v); p.occ=cur.length+p.add.length+((S.settings.driverSeat && !(p.v && F.noReg(p.v)))?1:0); p.over=p.seats>0 && p.occ>p.seats;
    p.noDrv=!p.drv; p.noStart=!locOf(p.drvEmp&&p.drvEmp.loc) && !(car && locOf(car.driverLoc)) && !(p.v && (p.v.stops||[]).some(s=>s.start));
    if(!F.canEdit(p.project)) p.err='nu ai drept pe proiectul '+p.project;
    return p; }).filter(p=>p.add.length || p.isNew || p.plateNew || p.cardNew).sort((a,b)=>a.label.localeCompare(b.label,'ro')); }
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
/* rutele a caror destinatie s-a schimbat in Setari: ultima oprire se muta la noua destinatie, traseul si kilometrii se recalculeaza */
async function retargetRoutes(){ const list=S.vehicles.filter(v=>F.canEdit(v.project) && F.destStale(v)); if(!list.length || ui.busyDest) return;
  if(!confirm((list.length===1?'O rută merge':list.length+' rute merg')+' la o destinație care s-a schimbat în Setări.\n\nRecalculez acum traseul și kilometrii'+(list.length>30?' (durează cam '+Math.ceil(list.length*1.7/60)+' minute; ține pagina deschisă)':'')+'?')) return;
  ui.busyDest=true; let done=0; toast('Recalculez '+(list.length===1?'o rută…':list.length+' rute…'));
  try{ for(const o of list){ const v=JSON.parse(JSON.stringify(o)), d=F.destOf(v); v.stops.forEach(s=>{ if(s.depot){ s.lat=d.lat; s.lng=d.lng; s.name=d.name; } });
      if(v.stops.length>=2){ const r=await F.route(v.stops.map(s=>({lat:s.lat, lng:s.lng})), S.settings.orsKey); Object.assign(v,{routeKm:Math.round(r.km*10)/10, routeMin:Math.round(r.min), routeGeom:r.geom, routeSrc:r.src, routeAt:F.today()}); }
      v.updatedAt=Date.now(); v.updatedBy=S.user.name; await DB.saveVehicle(v, o.project); done++; if(list.length>30) await sleep(1600); }
    toast((done===1?'O rută recalculată':done+' rute recalculate')+' către noua destinație.'); }
  catch(e){ fail(e); if(done) toast(done+' din '+list.length+' rute au fost recalculate; restul au rămas în „De făcut”.', true); }
  finally{ ui.busyDest=false; render(); } }
async function importRoutes(plans, emps, onStep){
  const d=S.settings.depot||{}, ch={}, em={}; emps.forEach(e=>{ em[e.id]=e; }); const eOf=id=>em[id]||empById(id);
  /* firmele de transport care nu sunt inca in Setari se adauga o singura data, inaintea rutelor */
  { const need=[]; plans.filter(p=>!p.err && p.ext && !p.carrier).forEach(p=>{ let c=need.find(y=>F.norm(y.name)===F.norm(p.firm)); if(!c){ c={id:F.uid(), name:p.firm, contact:'', phone:''}; need.push(c); } p.carrier=c; });
    if(need.length) await DB.saveSettings(Object.assign({}, S.settings, {carriers:(S.settings.carriers||[]).concat(need)})); }
  const get=id=>ch[id]||(ch[id]={v:JSON.parse(JSON.stringify(S.vehicles.find(v=>v.id===id))), old:S.vehicles.find(v=>v.id===id).project});
  /* cine urca pe alta masina iese de pe ruta veche; oprirea ramasa fara pasageri iese si ea */
  const takeOff=(e,vid)=>S.vehicles.forEach(o=>{ if(o.id===vid || !(o.passengers||[]).some(q=>q.empId===e.id)) return; const w=get(o.id).v, q=w.passengers.find(z=>z.empId===e.id); if(!q) return;
    w.passengers=w.passengers.filter(z=>z!==q); if(q.stop && !w.passengers.some(z=>z.stop===q.stop)) w.stops=(w.stops||[]).filter(s=>s.start || s.depot || sk(s)!==q.stop); });
  plans.filter(p=>!p.err).forEach(p=>{ let c;
    if(p.pers){ const e=p.drvEmp; c=p.v?get(p.v.id):(ch['n:p:'+e.id]={v:{id:F.uid(), project:p.project, pers:true, plate:p.plate||'', seats:4, driver:e.name, driverEmpId:e.id, program:e.program||'', roundTrips:1, passengers:[], stops:[], routeKm:0, routeMin:0, routeGeom:'', routeSrc:'', note:''}, old:null});
      if(p.plateNew) c.v.plate=p.plate; if(p.card) c.card=p.card; takeOff(e, c.v.id); }
    else if(p.ext){ c=ch['n:x:'+F.plateId(p.plate)]={v:{id:F.uid(), project:p.project, ext:true, carrierId:p.carrier.id, plate:p.plate, seats:p.seats||null, driver:'', driverPhone:'', program:'', roundTrips:1, passengers:[], stops:[], routeKm:0, routeMin:0, routeGeom:'', routeSrc:'', note:p.also?'a doua mașină a firmei pe această rută: '+p.also:''}, old:null}; }
    else if(p.v) c=get(p.v.id); else { c=ch['n:'+p.car.id]={v:{id:F.uid(), project:p.project, plate:p.car.plate, driver:'', driverEmpId:'', program:'', roundTrips:1, passengers:[], stops:[], routeKm:0, routeMin:0, routeGeom:'', routeSrc:'', note:''}, old:null}; }
    const v=c.v; if(p.car && !v.driver && !v.driverEmpId){ v.driver=p.car.driver||''; v.driverEmpId=p.car.driverEmpId||''; }
    p.add.forEach(e=>{ takeOff(e, v.id); const l=locOf(e.loc); v.passengers.push({name:e.name, empId:e.id, stop:l?sk(l):''}); });
    c.car=p.car; });
  const list=Object.values(ch); let i=0;
  for(const c of list){ const v=c.v; onStep(++i, list.length); v.stops=v.stops||[];
    v.passengers.forEach(q=>{ const e=eOf(q.empId), l=e&&locOf(e.loc); if(!e) return; q.name=e.name; if(l){ q.stop=sk(l); if(!v.stops.some(s=>sk(s)===q.stop)){ const k=v.stops.findIndex(s=>s.depot); if(k>=0) v.stops.splice(k,0,l); else v.stops.push(l); } } });
    const de=eOf(v.driverEmpId), dl=locOf(de&&de.loc) || (c.car?locOf(c.car.driverLoc):null);
    if(dl){ v.stops.forEach(s=>{ delete s.start; }); let st=v.stops.find(s=>!s.depot && sk(s)===sk(dl)); if(st) v.stops.splice(v.stops.indexOf(st),1); else st=dl; st.start=true; v.stops.unshift(st); }
    { const dv=F.destOf(v); if(!v.stops.some(s=>s.depot) && dv.lat!=null) v.stops.push({name:dv.name||'Depozit', county:'', lat:dv.lat, lng:dv.lng, depot:true}); }
    v.stops=F.bestOrder(v.stops);
    if(v.stops.length>=2){ const r=await F.route(v.stops.map(s=>({lat:s.lat, lng:s.lng})), S.settings.orsKey); Object.assign(v,{routeKm:Math.round(r.km*10)/10, routeMin:Math.round(r.min), routeGeom:r.geom, routeSrc:r.src, routeAt:F.today()}); }
    else Object.assign(v,{routeKm:0, routeMin:0, routeGeom:'', routeSrc:''});
    v.check=true; await DB.saveVehicle(JSON.parse(JSON.stringify(v)), c.old);
    if(c.card && F.isAdmin()) await DB.saveCost('pers_'+v.id, {pers:true, card:true, cardSum:c.card});
    if(list.length>30) await sleep(1600); }
  return list.length;
}
function routePlanHtml(im){ const ps=im.plans||[]; if(!ps.length) return ''; const ok=ps.filter(p=>!p.err), nn=ok.filter(p=>p.isNew).length;
  return `<div class="panel" style="padding:10px 12px;margin-bottom:10px" id="impRoutes"><label class="check" style="margin:0 0 6px"><input type="checkbox" id="impRt" ${im.routes!==false?'checked':''}> <b>Pune angajații pe mașini și calculează rutele</b> – ${nn} ${nn===1?'rută nouă':'rute noi'}, ${ok.length-nn} ${ok.length-nn===1?'completată':'completate'}; apar în Flotă cu eticheta „de verificat”</label>
    <div style="max-height:150px;overflow:auto">${ps.map(p=>`<div class="small" style="margin-top:3px"><span class="badge ${p.err?'b-bad':(p.isNew?'b-ok':'b-pr')}">${p.err?'sărită':(p.isNew?'rută nouă':'completată')}</span> <b>${esc(p.label)}</b>${p.pers?' <span class="badge b-pers">personală</span>':''}${p.ext?' <span class="badge b-ext">firmă externă · '+esc(p.firm)+(p.carrier?'':' (firmă nouă)')+'</span>':''} <span class="badge b-pr">${esc(p.project)}</span> · șofer ${p.ext?'al firmei':(p.drv?esc(p.drv):(p.pers?'—':'<span class="badge b-warn">fără șofer implicit</span>'))} · +${p.add.length} ${p.add.length===1?(p.pers?'coleg':'pasager'):(p.pers?'colegi':'pasageri')}${p.same?' ('+p.same+' erau deja)':''} · ${p.occ}/${p.seats||'?'} locuri${p.pers?' pentru colegi':''}${p.over?' <span class="badge b-bad">peste locurile mașinii</span>':''}${p.card?' · card '+F.num(p.card)+' lei pe lună':''}${p.plateNew?' · număr nou: '+esc(p.plate):''}${(p.drvOff||[]).length?' <span class="badge b-warn" title="Acum este pasager pe '+esc(p.drvOff.join(', '))+'">șoferul e scos de pe ruta pe care era pasager</span>':''}${p.noStart?' <span class="badge b-warn">fără punct de plecare</span>':''}${p.moved.length?' <span class="badge b-warn" title="'+esc(p.moved.join(', '))+'">'+p.moved.length+(p.moved.length===1?' mutat de pe altă rută':' mutați de pe alte rute')+'</span>':''}${p.err?' – '+esc(p.err):''}</div>`).join('')}</div></div>`; }
function impPick(it, val){ it.pick=val; if(!val){ it.st='ask'; it.obj=null; } else if(val==='skip'){ it.st='skip'; it.obj=null; } else if(val==='new'){ it.st='new'; it.obj=it.mk(null); }
  else { const ex=S.emps.find(e=>e.id===val.slice(4)); it.st=ex?'upd':'new'; it.obj=it.mk(ex||null); } }
function prepCars(data){
  const adm=F.isAdmin(), seen={};
  return data.map(o=>{ const plate=F.plateFmt(cellTxt(o.plate)), id=F.plateId(plate), it={n:o._n, cells:[plate,cellTxt(o.project),cellTxt(o.model),cellTxt(o.seats),cellTxt(o.itp),cellTxt(o.driver)], st:'new', msg:''}, bad=m=>{ it.st='err'; it.msg=m; return it; };
    if(id.length<3) return bad('lipsește numărul auto');
    const pr=cellTxt(o.project), proj=pr?F.visibleProjects().filter(F.canEdit).find(p=>F.norm(p)===F.norm(pr)):''; if(pr && !proj) return bad('proiectul „'+pr+'” nu există în Setări sau nu ai drept pe el');
    if(seen[id]) return bad('apare de două ori în fișier (rândul '+seen[id]+')'); seen[id]=o._n;
    const ex=S.cars.find(c=>c.id===id), seats=toNum(o.seats), itp=toIso(o.itp), cons=toNum(o.cons);
    if(cons!==null && !(cons>0 && cons<=40)) return bad('consum neînțeles');
    if(seats!==null && !(seats>=1 && seats<=60)) return bad('număr de locuri neînțeles');
    if(itp===null) return bad('data ITP neînțeleasă (folosește zz.ll.aaaa)');
    const car={id, plate:ex?ex.plate:plate, project:proj||(ex?ex.project||'':''), model:cellTxt(o.model)||(ex?ex.model||'':''), seats:seats!==null?seats:(ex?ex.seats:7), itp:itp||(ex?ex.itp||'':''), note:cellTxt(o.note)||(ex?ex.note||'':'')};
    const dn=cellTxt(o.driver); car.cons=cons!==null?cons:(ex&&ex.cons!=null?ex.cons:null); Object.assign(car,{driver:ex?ex.driver||'':'', driverEmpId:ex?ex.driverEmpId||'':'', driverLoc:ex?ex.driverLoc||null:null});
    if(dn){ const mm=S.emps.filter(e=>F.norm(e.name)===F.norm(dn)); if(mm.length===1) Object.assign(car,{driver:mm[0].name, driverEmpId:mm[0].id, driverLoc:mm[0].loc||null});
      else { Object.assign(car,{driver:dn, driverEmpId:'', driverLoc:null}); it.warn=true; it.msg=(mm.length?'mai mulți angajați cu numele „'+dn+'”':'șoferul „'+dn+'” nu e în lista de angajați')+'; se pune doar numele'; } }
    it.cells[1]=car.project; it.cells[3]=String(car.seats); it.cells[4]=F.fmtDate(car.itp); it.cells[5]=car.driver; it.obj={car}; if(ex) it.st='upd';
    if(adm && ['km','unit','from','to','cost','card'].some(c=>cellTxt(o[c])!=='')){
      const old=F.costOf(id)||{}, km=toNum(o.km), cost=toNum(o.cost), card=toNum(o.card), from=toIso(o.from), to=toIso(o.to), u=F.norm(cellTxt(o.unit));
      if([km,cost,card].some(x=>x!==null && isNaN(x))) return bad('număr neînțeles în coloanele de contract');
      if(from===null||to===null) return bad('dată de contract neînțeleasă (folosește zz.ll.aaaa)');
      const k={kmContract:km!==null?km:(old.kmContract==null?null:old.kmContract), kmUnit:u?(u.indexOf('tot')===0?'total':'an'):(old.kmUnit||'an'), from:from||old.from||'', to:to||old.to||'', costMonth:cost!==null?cost:(old.costMonth==null?null:old.costMonth), cardLimit:card!==null?card:(old.cardLimit==null?null:old.cardLimit)};
      if(k.from && k.to && k.to<k.from) return bad('sfârșitul contractului este înaintea începutului');
      if(k.kmUnit==='total' && k.kmContract && !(k.from&&k.to)) return bad('km pe total cer și datele contractului');
      it.obj.cost=k; it.cells.push(k.kmContract==null?'':F.num(k.kmContract)+' / '+k.kmUnit, (k.from||k.to)?F.fmtDate(k.from)+' – '+F.fmtDate(k.to):'', k.costMonth==null?'':F.num(k.costMonth), k.cardLimit==null?'':F.num(k.cardLimit));
    } else if(adm) it.cells.push('','','','');
    return it; });
}
function fuelGroups(items){ const g={}; items.forEach(i=>{ const o=i.obj, id=o.carId+'_'+o.date.slice(0,7); (g[id]=g[id]||{id, carId:o.carId, month:o.date.slice(0,7), items:[]}).items.push(o); }); return Object.values(g); }
function fuelImportSummary(ok){ const g=fuelGroups(ok), months=Array.from(new Set(g.map(x=>x.month))).sort(), repl=g.filter(x=>S.fuel.some(f=>f.id===x.id)).length;
  return `<span class="badge b-ok">${ok.length} alimentări</span><span class="badge b-pr">${new Set(g.map(x=>x.carId)).size} mașini</span><span class="badge b-pr">${months.map(m=>m.split('-').reverse().join('.')).join(', ')}</span><span class="badge b-ok">${F.num(ok.reduce((s,i)=>s+i.obj.cost,0),2)} lei</span>${repl?`<span class="badge b-warn">înlocuiește ${repl} ${repl===1?'lună deja încărcată':'luni-mașină deja încărcate'}</span>`:''}`; }
function showImport(){
  const im=ui.imp; if(im.k==='emps') im.plans=routePlan(im.items);
  const ok=im.items.filter(i=>i.st==='new'||i.st==='upd'), nw=ok.filter(i=>i.st==='new').length, up=ok.length-nw, er=im.items.filter(i=>i.st==='err').length, wr=ok.filter(i=>i.warn).length, ask=im.items.filter(i=>i.st==='ask').length, sk=im.items.filter(i=>i.st==='skip').length, nq=im.items.filter(i=>i.opts).length;
  const head=im.k==='projs'?['Proiect','Responsabil','Telefon']:im.k==='fuel'?['Nr auto','Data','Litri','Valoare (lei)','Km bord']:im.k==='emps'?['Nume angajat','Proiect','Localitate','Județ','Program','Mașină']:['Nr auto','Proiect','Marcă / model','Locuri','ITP','Șofer implicit'].concat(F.isAdmin()?['Km contractuali','Contract','Rată lunară','Limită card']:[]);
  modalEl.innerHTML=`<div class="ov"><div class="modal" style="max-width:1100px"><div class="mh"><h2>Import ${({emps:'angajați',cars:'mașini',fuel:'alimentări',projs:'proiecte și responsabili'})[im.k]} – ${esc(im.name)}</h2><button class="x" data-act="closeModal">✕</button></div>
    <div class="mb"><div class="bar">${im.k==='fuel'?fuelImportSummary(ok):(im.k==='projs'?`<span class="badge b-ok">${nw} ${nw===1?'proiect nou':'proiecte noi'}</span><span class="badge b-pr">${ok.filter(i=>i.st==='upd' && !i.same).length} cu responsabil schimbat</span><span class="badge b-pr">${ok.filter(i=>i.same).length} neschimbate</span>`:`<span class="badge b-ok">${nw} noi</span><span class="badge b-pr">${up} actualizate</span>`)}${wr?`<span class="badge b-warn">${wr} cu observații</span>`:''}${sk?`<span class="badge b-pr">${sk} lăsate deoparte</span>`:''}${er?`<span class="badge b-bad">${er} cu erori – nu se importă</span>`:''}${ask?`<span class="badge b-bad">${ask} de verificat</span>`:''}</div>
      ${nq?`<div class="note warn"><b>Același nume, altă localitate</b> – ${nq===1?'un rând are':nq+' rânduri au'} un nume care apare și cu altă localitate (în fișier sau în lista de angajați). Pot fi două persoane cu același nume sau aceeași persoană trecută de două ori. Alege pentru fiecare rând marcat ce fac cu el${ask?'; importul pornește după ce ai ales la toate':''}.</div>`:''}
      ${im.k==='emps'?routePlanHtml(im):''}
      <div class="panel scroll" id="impScroll" style="max-height:${(im.k==='emps'&&(im.plans||[]).length)?'40vh':'56vh'}"><table><thead><tr><th class="n">Rând</th>${head.map(h=>'<th>'+h+'</th>').join('')}<th>Rezultat</th></tr></thead><tbody>
      ${im.items.map((i,x)=>`<tr class="${i.opts?'impq':''}"><td class="n">${i.n}</td>${head.map((h,c)=>'<td>'+esc(i.cells[c]||'')+'</td>').join('')}<td><span class="badge ${(i.st==='err'||i.st==='ask')?'b-bad':(i.st==='skip'?'b-pr':(i.warn?'b-warn':(i.st==='upd'?'b-pr':'b-ok')))}">${(i.same && im.k==='projs')?'neschimbat':({err:'eroare',upd:'actualizare',new:'nou',ask:'de verificat',skip:'nu se importă'})[i.st]}</span> <span class="small">${esc(i.msg)}</span>${i.opts?`<br><select data-impsel="${x}" style="margin-top:5px;max-width:460px"><option value="">— alege ce fac cu acest rând —</option>${i.opts.map(o=>`<option value="${esc(o[0])}" ${i.pick===o[0]?'selected':''}>${esc(o[1])}</option>`).join('')}</select>`:''}</td></tr>`).join('')}
      </tbody></table></div></div>
    <div class="mf"><span class="small" style="flex:1">Nimic nu se salvează până nu apeși butonul de import.</span><button class="btn" data-act="closeModal">Renunță</button><button class="btn pri" data-act="doImport" ${(ok.length&&!ask)?'':'disabled'}>${ask?'Mai ai de ales la '+ask+(ask===1?' rând':' rânduri'):'Importă '+ok.length+(ok.length===1?' rând':' rânduri')}</button></div></div></div>`;
}

/* ================= Utilizatori ================= */
function viewUsers(){
  const us=S.users.slice().sort(byName);
  $('#view').innerHTML=`<div class="bar"><span class="grow small">Administratorul vede și modifică tot. Operatorul modifică mașinile, rutele și citirile din proiectele lui. Vizualizarea doar citește. Fără proiecte bifate = toate proiectele.</span><button class="btn pri" data-act="newUser">+ Utilizator nou</button></div>
    <div class="panel scroll"><table><thead><tr><th>Nume</th><th>Rol</th><th>Proiecte</th><th>Stare</th><th></th></tr></thead><tbody>
    ${us.map(u=>`<tr><td><b>${esc(u.name)}</b>${u.id===S.user.id?' <span class="small">(tu)</span>':''}</td><td>${ROLE[u.role]||esc(u.role)}</td>
      <td>${u.role==='admin'||!u.projects.length?'<span class="small">toate</span>':u.projects.map(p=>`<span class="badge b-pr">${esc(p)}</span>`).join(' ')}</td>
      <td><span class="badge ${u.active?'b-ok':'b-bad'}">${u.active?'activ':'inactiv'}</span></td><td class="n"><button class="btn sm" data-act="editUser" data-id="${esc(u.id)}">Modifică</button></td></tr>`).join('')}
    </tbody></table></div>`;
}
function openUser(id){
  const u=id?S.users.find(x=>x.id===id):{id:null,name:'',role:'operator',projects:[],active:true}, self=id===S.user.id;
  modalEl.innerHTML=`<div class="ov"><div class="modal"><div class="mh"><h2>${id?'Modifică utilizatorul':'Utilizator nou'}</h2><button class="x" data-act="closeModal">✕</button></div>
    <div class="mb" data-uid="${esc(id||'')}">
      <div class="fld"><label>Nume</label><input type="text" id="uName" value="${esc(u.name)}"></div>
      <div class="fld"><label>Rol</label><select id="uRole" ${self?'disabled':''}>${Object.keys(ROLE).map(r=>`<option value="${r}" ${u.role===r?'selected':''}>${ROLE[r]}</option>`).join('')}</select></div>
      <div class="fld"><label>Proiecte (nimic bifat = toate; nu se aplică administratorului)</label>${S.settings.projects.map(p=>`<label class="check"><input type="checkbox" class="uProj" value="${esc(p)}" ${u.projects.includes(p)?'checked':''}> ${esc(p)}</label>`).join('')}</div>
      <div class="fld"><label>${id?'PIN nou (lasă gol ca să rămână cel actual)':'PIN (4–6 cifre)'}</label><input type="password" id="uPin" class="pin" inputmode="numeric" maxlength="6" autocomplete="new-password"></div>
      <label class="check"><input type="checkbox" id="uActive" ${u.active?'checked':''} ${self?'disabled':''}> Cont activ</label>
    </div><div class="mf"><button class="btn" data-act="closeModal">Renunță</button><button class="btn pri" data-act="saveUser">Salvează</button></div></div></div>`;
}

/* ================= Setari ================= */
const projRow=p=>`<div class="sprow" data-rp="${esc(p||'')}" data-dest="${esc((p && (S.settings.projDest||{})[p])||'main')}">${p?`<span><span class="badge b-pr">${esc(p)}</span></span>`:'<input type="text" data-k="code" maxlength="20" placeholder="Cod proiect">'}<select data-k="resp" title="Responsabilul proiectului"></select><select data-k="dest" title="Destinația rutelor acestui proiect"></select><button class="x" data-act="delProjRow" title="Șterge proiectul">✕</button></div>`;
/* responsabilii: fiecare se scrie o singura data; proiectele lui se aleg in tabelul de proiecte (data-ps tine codurile). In baza raman tinuti pe proiect (settings.projInfo), deci restul aplicatiei nu se schimba */
const respRow=r=>`<div class="sprow r" data-rid="${F.uid()}" data-ps="${esc((r.projects||[]).join('|'))}"><input type="text" data-k="name" value="${esc(r.name||'')}" placeholder="Nume responsabil"><input type="text" data-k="phone" value="${esc(r.phone||'')}" placeholder="Telefon"><span class="small pcnt" data-k="cnt"></span><button class="x" data-act="delRespRow" title="Șterge responsabilul (proiectele lui rămân fără responsabil)">✕</button></div>`;
const respList=s=>{ const g=[]; (s.projects||[]).forEach(p=>{ const r=(s.projInfo||{})[p]; if(!r || !(r.name||r.phone)) return; const k=F.norm(r.name)+'|'+String(r.phone||'').replace(/\s+/g,''); let x=g.find(y=>y.k===k); if(!x) g.push(x={k, name:r.name||'', phone:r.phone||'', projects:[]}); x.projects.push(p); }); return g; };
const projCodes=()=>$$('#sResp [data-rp]').map(r=>r.dataset.rp || r.querySelector('[data-k=code]').value.trim()).filter(Boolean);
const respPs=r=>r.dataset.ps?r.dataset.ps.split('|'):[];
/* ---- destinatiile din Setari: copia de lucru sta in ui.dests pana la „Salveaza setarile”; click pe harta aseaza destinatia aleasa ---- */
const destRow=(x,i)=>`<div class="sprow d" data-did="${esc(x.id)}"><input type="radio" name="sDestSel" ${ui.destSel===x.id?'checked':''} title="Click pe hartă așază această destinație"><input type="text" data-k="dname" ${i?'':'id="sDepName"'} value="${esc(x.name||'')}" maxlength="40" placeholder="${i?'Nume (ex. Depozit KM 13)':'Nume (ex. Depozit Chiajna)'}"><span class="small" data-k="dpos" ${i?'':'id="sDepPos"'}></span>${i?'<button class="x" data-act="delDestRow" title="Șterge destinația">✕</button>':'<span class="small">principală</span>'}</div>`;
let destMk=[];
function destMarks(){ destMk.forEach(m=>m.remove()); destMk=[]; ui.dests.forEach((x,i)=>{ const row=$$('#sDest [data-did]')[i], pos=row&&row.querySelector('[data-k=dpos]');
    if(pos) pos.textContent=x.lat!=null?('Poziție: '+x.lat.toFixed(5)+', '+x.lng.toFixed(5)):(i?'fără poziție – alege rândul și dă click pe hartă':'Depozitul nu are încă o poziție pe hartă.');
    if(row) row.classList.toggle('on', ui.destSel===x.id);
    if(x.lat!=null && setMap) destMk.push(L.marker([x.lat,x.lng],{icon:L.divIcon({className:'',html:'<div class="pinm dep'+(ui.destSel===x.id?' sel':'')+'">'+(i?'D'+(i+1):'D')+'</div>',iconSize:[26,26],iconAnchor:[13,13]}), keyboard:false, zIndexOffset:ui.destSel===x.id?500:0}).addTo(setMap).bindTooltip(esc(x.name||'(fără nume)'))); }); }
function destDraw(){ $('#sDest').innerHTML=ui.dests.map(destRow).join(''); destMarks(); destSync(); }
/* lista de destinatii de pe randul fiecarui proiect; coloana apare doar cand sunt cel putin doua destinatii */
function destSync(){ const many=ui.dests.length>1, tab=$('#sProjTab'); if(tab) tab.classList.toggle('nod', !many);
  $$('#sResp [data-rp]').forEach(r=>{ const sel=r.querySelector('[data-k=dest]'); if(!sel) return; if(!ui.dests.some(x=>x.id===r.dataset.dest)) r.dataset.dest='main';
    sel.innerHTML=ui.dests.map((x,i)=>`<option value="${esc(x.id)}" ${x.id===r.dataset.dest?'selected':''}>${esc((x.name||'').trim()||(i?'(fără nume)':'Depozit'))}</option>`).join(''); }); }
function respSync(){ const codes=projCodes(), owner={}, rr=$$('#sRespP [data-rid]');
  rr.forEach(r=>{ const ps=respPs(r).filter(p=>codes.includes(p) && !owner[p]); ps.forEach(p=>{ owner[p]=r.dataset.rid; }); const c=r.querySelector('[data-k=cnt]');
    c.innerHTML=ps.length?`<b>${ps.length===1?'1 proiect':ps.length+' proiecte'}</b>: ${esc(ps.join(', '))}`:'<span class="badge b-warn">niciun proiect</span> alege-l la un proiect, în tabelul de sus'; c.title=ps.join(', '); });
  const opts=rr.map(r=>[r.dataset.rid, r.querySelector('[data-k=name]').value.trim()||'(fără nume)']);
  $$('#sResp [data-rp]').forEach(r=>{ const c=r.dataset.rp || r.querySelector('[data-k=code]').value.trim(), sel=r.querySelector('[data-k=resp]'), cur=c?(owner[c]||''):'';
    sel.innerHTML='<option value="">— fără responsabil —</option>'+opts.map(o=>`<option value="${esc(o[0])}" ${o[0]===cur?'selected':''}>${esc(o[1])}</option>`).join(''); sel.classList.toggle('none', !cur); });
  const pc=$('#sProjN'); if(pc) pc.textContent=codes.length; const rc=$('#sRespN'); if(rc) rc.textContent=rr.length; if(ui.dests) destSync(); projFilter(); }
/* cautarea din tabelul de proiecte: dupa cod, dupa numele responsabilului sau dupa destinatie; doar ascunde randuri, nu schimba nimic */
function projFilter(){ const q=F.norm(($('#sProjQ')||{}).value||''); let n=0; $$('#sResp [data-rp]').forEach(r=>{ const c=r.dataset.rp || r.querySelector('[data-k=code]').value, sel=r.querySelector('[data-k=resp]'), who=sel.selectedOptions[0]?sel.selectedOptions[0].text:'', ds=r.querySelector('[data-k=dest]'), dn=(ui.dests && ui.dests.length>1 && ds && ds.selectedOptions[0])?ds.selectedOptions[0].text:'', hit=!q || !r.dataset.rp || F.norm(c).indexOf(q)>=0 || F.norm(who).indexOf(q)>=0 || F.norm(dn).indexOf(q)>=0; r.classList.toggle('hidden', !hit); if(hit) n++; });
  const e=$('#sProjNone'); if(e) e.classList.toggle('hidden', n>0); }
const shiftRow=(x,team)=>`<div class="rrow c5" data-sid="${esc(x.id)}"><input type="text" data-k="name" value="${esc(x.name||'')}" placeholder="Nume (ex. Schimbul 3)"><input type="text" data-k="hours" value="${esc(F.hrsKey(x.hours))}" placeholder="22:30-06:00"><select data-k="rot"><option value="1" ${x.rot?'selected':''}>în rotație</option><option value="0" ${x.rot?'':'selected'}>program fix</option></select><select data-k="team" data-t="${team==null?'':team}"></select><button class="x" data-act="delShiftRow" title="Șterge schimbul">✕</button></div>`;
/* ---- programul de lucru se editeaza pe rand: cel implicit (scope '') sau cel propriu al unui proiect. Ce s-a schimbat la fiecare se tine in ui.shEd pana la „Salveaza setarile” ---- */
function shStored(sc){ const c=F.shiftCfg(sc), n=c.rot.length; return {own:sc?c.own:true, dir:c.dir, rows:c.list.map(x=>{ let team=null; if(x.rot){ const pos=c.rot.indexOf(x); for(let t=0;t<n;t++) if(F.shiftPos(t,F.today(),sc)===pos) team=t; } return {id:x.id, name:x.name||'', hours:F.hrsKey(x.hours), rot:!!x.rot, team}; })}; }
function shRead(){ if(!$('#sShift')) return; const sc=ui.shScope||'', own=sc?!!($('#sShOwn')||{}).checked:true, was=(ui.shEd[sc]||shStored(sc));
  if(sc && !own){ ui.shEd[sc]={own:false, had:was.had, dir:was.dir, rows:was.rows}; return; }
  ui.shEd[sc]={own:true, dir:($$('input[name=sDir]').find(r=>r.checked)||{}).value==='-1'?-1:1, rows:$$('#sShift [data-sid]').map(r=>{ const g=k=>r.querySelector('[data-k='+k+']').value; return {id:r.dataset.sid, name:g('name').trim(), hours:g('hours'), rot:g('rot')==='1', team:g('rot')==='1'?Number(g('team')):null}; })}; }
function shDraw(){ const sc=ui.shScope||'', st=ui.shEd[sc]||shStored(sc), base=ui.shEd['']||shStored(''), ro=!!sc && !st.own, show=ro?base:st, projs=projCodes().length?projCodes():(S.settings.projects||[]);
  const isOwn=p=>ui.shEd[p]?ui.shEd[p].own:!!F.ownShifts(p), o=(v,t)=>`<option value="${esc(v)}" ${v===sc?'selected':''}>${esc(t)}</option>`;
  $('#sShiftBox').innerHTML=`<div class="bar" style="margin:0 0 8px"><label style="margin:0">Programul pentru</label><select id="sShScope" style="width:auto">${o('','Toate proiectele (programul implicit)')}${projs.map(p=>o(p, p+(isOwn(p)?' – program propriu':''))).join('')}</select>
      ${sc?`<label class="check" style="margin:0"><input type="checkbox" id="sShOwn" ${st.own?'checked':''}> Proiectul ${esc(sc)} are programul lui (alte ore sau alt număr de schimburi)</label>`:''}</div>
    ${ro?`<div class="small" style="margin:0 0 6px">Proiectul ${esc(sc)} folosește programul implicit, afișat mai jos. Bifează căsuța ca să îi dai ore proprii.</div>`:''}
    <div id="sShift">${show.rows.map(x=>shiftRow(x, x.team)).join('')}</div>
    <div class="bar" style="margin:6px 0 0"><button class="btn sm" data-act="addShiftRow" ${ro?'disabled':''}>+ Schimb</button><span class="small">Săptămâna aceasta: ${F.fmtDate(F.monday()).slice(0,5)} – ${F.fmtDate(F.addDays(F.monday(),6)).slice(0,5)}. Modificările se păstrează la „Salvează setările”.</span></div>
    <div class="fld" id="sDirBox" style="margin-top:10px"><label>De la o săptămână la alta, fiecare tură trece în:</label>
      <label class="check"><input type="radio" name="sDir" value="1" ${show.dir===1?'checked':''}> schimbul următor din listă (din ultimul trece în primul)</label>
      <label class="check"><input type="radio" name="sDir" value="-1" ${show.dir===-1?'checked':''}> schimbul dinainte din listă (din primul trece în ultimul)</label></div>
    <div class="small">Schimburile „în rotație” trec în fiecare luni de la o tură la alta; la fiecare alegi ce tură lucrează în el săptămâna aceasta. Un „program fix” are mereu aceleași ore. Dacă într-o săptămână rotația nu se schimbă (de exemplu după sărbători), revino aici și alege din nou turele. Programul implicit este al tuturor proiectelor care nu au unul propriu; un angajat trecut pe „Ture” (fără A sau B) apare cu toate orele turelor proiectului lui, până îi alegi tura.</div>`;
  shiftTeams(); if(ro) $$('#sShift input, #sShift select, #sShift button, #sDirBox input').forEach(x=>{ x.disabled=true; });
  $('#sShScope').addEventListener('change',e=>{ shRead(); ui.shScope=e.target.value; shDraw(); });
  const ow=$('#sShOwn'); if(ow) ow.addEventListener('change',()=>{ ui.dirty=true; const was=ui.shEd[sc]||shStored(sc), b=ui.shEd['']||shStored('');
    /* program propriu nou: porneste de la o copie a celui implicit */
    /* debifat si bifat la loc in aceeasi editare: revin orele proiectului, nu o copie noua */
    const mine=was.own || was.had, src=mine?was:b;
    ui.shEd[sc]=ow.checked?{own:true, dir:src.dir, rows:src.rows.map(x=>Object.assign({}, x, mine?{}:{id:F.uid()}))}:{own:false, had:mine, dir:was.dir, rows:was.rows}; shDraw(); }); }
/* reface listele "saptamana aceasta: Tura X" dupa cate schimburi in rotatie sunt in formular */
function shiftTeams(){ const rows=$$('#sShift [data-sid]'), rot=rows.filter(r=>r.querySelector('[data-k=rot]').value==='1'), n=rot.length, used={};
  rows.forEach(r=>{ const sel=r.querySelector('[data-k=team]'), on=rot.includes(r); sel.style.visibility=on?'':'hidden'; if(!on){ sel.innerHTML=''; sel.dataset.t=''; } });
  rot.forEach(r=>{ const sel=r.querySelector('[data-k=team]'), raw=sel.options.length?sel.value:sel.dataset.t, t=raw===''?-1:Number(raw); r._t=(t>=0 && t<n && !used[t])?t:null; if(r._t!=null) used[r._t]=1; });
  rot.forEach(r=>{ if(r._t==null){ let t=0; while(used[t]) t++; used[t]=1; r._t=t; } const sel=r.querySelector('[data-k=team]'); sel.innerHTML=Array.from({length:n},(q,t)=>`<option value="${t}" ${t===r._t?'selected':''}>săpt. aceasta: Tura ${F.teamLetter(t)}</option>`).join(''); sel.dataset.t=r._t; });
  const box=$('#sDirBox'); if(box) box.classList.toggle('hidden', n<3); }
const carrierRow=c=>`<div class="rrow c4" data-cid="${esc(c.id)}"><input type="text" data-k="name" value="${esc(c.name||'')}" placeholder="Nume firmă"><input type="text" data-k="contact" value="${esc(c.contact||'')}" placeholder="Persoană de contact"><input type="text" data-k="phone" value="${esc(c.phone||'')}" placeholder="Telefon"><button class="x" data-act="delCarrierRow" title="Șterge firma">✕</button></div>`;
function viewSetari(){
  const s=S.settings, d=s.depot||{};
  $('#view').innerHTML=`<div class="panel pad" id="setForm" style="max-width:980px">
    <div class="g2">
      <div class="fld"><label>Titlul aplicației</label><input type="text" id="sTitle" value="${esc(s.title)}"></div>
      <div class="fld"><label>Zile lucrătoare pe an (pentru km estimați)</label><input type="number" id="sDays" min="1" max="366" value="${esc(s.workDays)}"></div>
      <div class="fld"><label>Cheie openrouteservice (calculul rutelor pe drumuri)</label><input type="text" id="sOrs" value="${esc(s.orsKey)}" placeholder="lipește cheia gratuită"></div>
      <div class="fld"><label>Preț carburant (lei / litru) – pentru costul estimat</label><input type="number" id="sPrice" min="0" step="0.01" value="${esc(s.fuelPrice)}"></div>
      <div class="fld"><label>Consum implicit (l / 100 km) – pentru mașinile fără consum completat</label><input type="number" id="sCons" min="0" max="40" step="0.1" value="${esc(s.defCons)}"></div>
      <div class="fld"><label>Prag km de bord față de rută (%) – peste el, ruta e marcată în Flotă</label><input type="number" id="sKmTol" min="1" max="100" step="1" value="${esc(F.kmTol())}"></div>
    </div>
    <label class="check"><input type="checkbox" id="sDrv" ${s.driverSeat?'checked':''}> Șoferul ocupă un loc din mașină (se scade din locurile libere)</label>
    <div class="sec"><h3>Proiecte și responsabili</h3></div>
    <div class="bar" style="margin:0 0 6px"><b>Proiecte (<span id="sProjN"></span>)</b><span class="grow"></span><input type="search" id="sProjQ" placeholder="Caută proiect, responsabil, destinație…" style="max-width:260px"></div>
    <div class="ptab" id="sProjTab"><div class="ph"><span>Proiect</span><span>Responsabil</span><span class="dcol">Destinație</span><span></span></div><div id="sResp">${s.projects.map(p=>projRow(p)).join('')}</div><div class="small hidden" id="sProjNone" style="padding:10px">Niciun proiect nu se potrivește cu căutarea.</div></div>
    <div class="bar" style="margin:6px 0 14px"><button class="btn sm" data-act="addProjRow">+ Proiect</button><span class="grow"></span><button class="btn sm" data-act="tpl" data-k="projs" title="Descarcă un Excel cu proiectele și responsabilii de acum; îl completezi și îl încarci înapoi">Șablon Excel</button><label class="btn sm" title="Adaugă proiectele care lipsesc și pune responsabilii din fișier. Nu șterge nimic.">Import Excel<input type="file" accept=".xlsx" data-imp="projs" style="display:none"></label></div>
    <div class="bar" style="margin:0 0 6px"><b>Responsabili (<span id="sRespN"></span>)</b></div>
    <div class="ptab r"><div class="ph"><span>Nume</span><span>Telefon</span><span>Proiecte</span><span></span></div><div id="sRespP">${respList(s).map(respRow).join('')}</div></div>
    <div class="bar" style="margin:6px 0 0"><button class="btn sm" data-act="addRespRow">+ Responsabil</button><span class="small">Responsabilul se scrie o singură dată în tabelul de jos, apoi se alege din listă la fiecare proiect de care răspunde. Un proiect are un singur responsabil. Responsabilul apare lângă proiect în Flotă și Angajați și în exporturi. Modificările se păstrează la „Salvează setările”.</span></div>
    <div class="sec"><h3>Firme de transport extern</h3></div>
    <div id="sCar">${(s.carriers||[]).map(carrierRow).join('')}</div>
    <div class="bar" style="margin:6px 0 0"><button class="btn sm" data-act="addCarrierRow">+ Firmă</button><span class="small">Firmele se aleg pe rutele de tip „Firmă de transport externă”. Modificările se păstrează la „Salvează setările”.</span></div>
    <div class="sec"><h3>Program de lucru – ture</h3></div>
    <div id="sShiftBox"></div>
    <div class="sec"><h3>Destinații – unde ajung rutele</h3></div>
    <div class="ptab d"><div class="ph"><span></span><span>Nume afișat</span><span>Poziție pe hartă</span><span></span></div><div id="sDest"></div></div>
    <div class="bar" style="margin:6px 0 10px"><button class="btn sm" data-act="addDestRow">+ Destinație</button><span class="small">Alege un rând (cercul din stânga), apoi dă click pe hartă ca să îi așezi poziția.</span></div>
    <div class="fld ac" style="max-width:420px"><label>Caută o localitate pentru a centra harta</label><input type="search" id="sLoc" autocomplete="off" placeholder="ex. Chiajna"><div class="acl hidden" id="sAcl"></div></div>
    <div style="position:relative;height:340px;margin:8px 0 12px;border:1px solid var(--line);border-radius:8px;overflow:hidden"><div id="setMap"></div></div>
    <div class="bar" style="margin:0"><button class="btn pri" data-act="saveSettings">Salvează setările</button><span class="small">Prima destinație este cea principală. Când sunt mai multe, fiecare proiect își alege destinația în tabelul de proiecte, iar o rută poate avea alta, din fișa ei. Rutele a căror destinație se schimbă apar în „De făcut” (pagina Flotă), de unde se recalculează.</span></div></div>
  <div class="panel pad" id="bkBox" style="max-width:980px;margin-top:14px">
    <div class="sec" style="margin-top:0"><h3>Copie de siguranță</h3></div>
    <p class="small" style="margin:0 0 10px">Copia este un fișier Excel cu toate datele aplicației, pe foi care se pot citi și filtra: rute, oameni pe mașini, mașini cu contracte, angajați, alimentări din toate lunile, citiri de km, luni închise și jurnalul. Restaurarea se face din același fișier, dintr-o foaie ascunsă; ce modifici în celelalte foi nu ajunge în aplicație. Conturile apar doar cu nume și rol, fără PIN. Păstrează fișierul într-un loc sigur: are date despre angajați și costuri.</p>
    <div id="bkInfo">${bkInfo()}</div>
    <div class="bar" style="margin:0"><button class="btn pri" data-act="bkExport">Descarcă copia de siguranță (Excel)</button><label class="btn" title="Pune la loc datele dintr-o copie descărcată mai devreme: fișierul Excel sau o copie mai veche, în format .json">Restaurează dintr-un fișier…<input type="file" accept=".xlsx,.json,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" id="bkFile" style="display:none"></label></div></div>`;
  { const bf=$('#bkFile'); if(bf) bf.addEventListener('change',()=>{ const f=bf.files[0]; bf.value=''; if(f) bkPick(f); }); if(ui.toBk){ ui.toBk=false; const bx=$('#bkBox'); if(bx) setTimeout(()=>bx.scrollIntoView({block:'center'}),0); } }
  ui.depot=d.lat!=null?{lat:d.lat,lng:d.lng}:null;
  ui.dests=[{id:'main', name:d.name||'', lat:d.lat, lng:d.lng}].concat((s.dests||[]).map(x=>({id:x.id, name:x.name||'', lat:x.lat, lng:x.lng}))); ui.destSel='main';
  setMap=L.map('setMap'); L.tileLayer(TILE,{maxZoom:19,attribution:ATTR}).addTo(setMap);
  if(ui.depot) setMap.setView([d.lat,d.lng],13); else setMap.setView([44.47,25.95],10);
  ui.shEd={}; ui.shScope=''; shDraw();
  destDraw(); { const pts=ui.dests.filter(x=>x.lat!=null).map(x=>[x.lat,x.lng]); if(pts.length>1) setMap.fitBounds(L.latLngBounds(pts).pad(0.35),{maxZoom:13,animate:false}); }
  setMap.on('click',e=>{ const x=ui.dests.find(q=>q.id===ui.destSel)||ui.dests[0]; x.lat=+e.latlng.lat.toFixed(5); x.lng=+e.latlng.lng.toFixed(5); if(x.id==='main') ui.depot={lat:x.lat, lng:x.lng}; ui.dirty=true; destMarks(); });
  respSync();
  $('#setForm').addEventListener('input',e=>{ const t=e.target; if(t.type==='file') return;   /* alegerea fisierului de import nu este o modificare a setarilor */
    if(t.id==='sProjQ') return projFilter();                                                    /* nici cautarea */
    if(t.name==='sDestSel'){ ui.destSel=t.closest('[data-did]').dataset.did; destMarks(); const x=ui.dests.find(q=>q.id===ui.destSel); if(x && x.lat!=null) setMap.panTo([x.lat,x.lng]); return; }   /* nici alegerea randului care se aseaza pe harta */
    ui.dirty=true;
    if(t.dataset.k==='dname'){ const x=ui.dests.find(q=>q.id===t.closest('[data-did]').dataset.did); if(x) x.name=t.value; destSync(); return; }
    if(t.dataset.k==='dest' && t.closest('#sResp')){ t.closest('[data-rp]').dataset.dest=t.value; return; }
    if(t.dataset.k==='code' && t.closest('#sResp')){ const old=t.dataset.prev||'', nw=t.value.trim(); if(old && old!==nw) $$('#sRespP [data-rid]').forEach(r=>{ r.dataset.ps=respPs(r).map(x=>x===old?nw:x).filter(Boolean).join('|'); }); t.dataset.prev=nw; respSync(); }   /* codul unui proiect nou, rescris: responsabilul ales ramane pe el */
    else if(t.dataset.k==='resp' && t.closest('#sResp')){ const row=t.closest('[data-rp]'), ci=row.querySelector('[data-k=code]'), code=row.dataset.rp || ci.value.trim();
      if(!code){ t.value=''; toast('Scrie întâi codul proiectului, apoi alege responsabilul.', true); ci.focus(); return; }
      if(ci) ci.dataset.prev=code; $$('#sRespP [data-rid]').forEach(r=>{ r.dataset.ps=respPs(r).filter(x=>x!==code).concat(r.dataset.rid===t.value?[code]:[]).join('|'); }); respSync(); }
    else if(t.closest('#sRespP') && t.dataset.k==='name') respSync(); if(e.target.id==='sLoc'){ const r=F.searchLoc(e.target.value,ui.depot); ui.sAc=r; const b=$('#sAcl'); b.classList.toggle('hidden',!r.length);
    b.innerHTML=r.map((x,i)=>`<div data-act="sAcPick" data-i="${i}">${esc(x.name)} <span class="small">(${esc(x.county)})</span></div>`).join(''); } });
}

/* ================= actiuni ================= */
/* ================= Copie de siguranta ================= */
const BK_READS=20000;   /* de la atatea documente, o copie de siguranta ia o parte vizibila din cele 50.000 de citiri gratuite pe zi */
/* id-urile din fisier ajung in adrese de documente: fara „/”, fara gol */
const bkIdsOk=b=>{ const okId=x=>typeof x==='string' && x.length>0 && x.length<200 && x.indexOf('/')<0 && x!=='.' && x!=='..', arr=a=>Array.isArray(a)?a:[];
  if(![b.cars,b.costs,b.fuel].every(a=>a===undefined || Array.isArray(a))) return false; if(!arr(b.cars).concat(arr(b.costs), arr(b.fuel)).every(x=>x && okId(x.id))) return false;
  return Object.keys(b.projects).every(p=>okId(p) && b.projects[p] && ['vehicles','logs','employees'].every(k=>b.projects[p][k]===undefined || (Array.isArray(b.projects[p][k]) && b.projects[p][k].every(x=>x && okId(x.id))))); };
const bkCount=b=>{ const pr=Object.keys(b.projects||{}).map(k=>b.projects[k]||{}), n=k=>pr.reduce((t,x)=>t+((x[k]||[]).length),0), fu=(b.fuel||[]); return {cars:(b.cars||[]).length, routes:n('vehicles'), emps:n('employees'), fuel:fu.filter(f=>!f.close).length, months:new Set(fu.filter(f=>!f.close).map(f=>f.month)).size, closed:fu.filter(f=>f.close).length, logs:pr.reduce((t,x)=>t+(x.logs||[]).filter(l=>l.chg==null).length,0), chg:pr.reduce((t,x)=>t+(x.logs||[]).filter(l=>l.chg!=null).length,0), docs:(b.cars||[]).length+(b.costs||[]).length+fu.length+n('vehicles')+n('employees')+n('logs')+1}; };
const bkInfo=()=>{ const k=(S.settings||{}).bk;
  return '<p class="small" style="margin:0 0 10px">'+(k&&k.at?'Ultima copie: <b>'+F.fmtDate(F.iso(new Date(k.at)))+'</b>'+(k.by?', descărcată de '+esc(k.by):'')+(k.docs?' · '+F.num(k.docs)+' documente':'')+'.':'Nu s-a descărcat încă nicio copie.')+' Recomandat: o copie pe lună și înainte de un import mare.</p>'
    +(F.mode==='firebase' && k && k.docs>=BK_READS?'<div class="note warn" id="bkBig">O copie citește toate documentele din bază: <b>'+F.num(k.docs)+'</b> la ultima copie, din cele 50.000 de citiri gratuite pe zi ale planului Firebase. Descarcă copia la sfârșitul zilei, când aplicația este puțin folosită.</div>':''); };
const bkLine=c=>`${c.cars} mașini · ${c.routes} rute · ${c.emps} angajați · alimentări pentru ${c.months} ${c.months===1?'lună':'luni'} · ${c.logs} citiri și alimentări scrise de mână · ${c.closed} ${c.closed===1?'lună închisă':'luni închise'} · ${c.chg} rânduri de jurnal`;
/* ---------- copia de siguranta este un fisier Excel: foi care se pot citi (rute, oameni, masini, angajati...) + foaia tehnica „date_restaurare”, din care se face restaurarea ---------- */
const BK_SHEET='date_restaurare', BK_MARK='dsv-fleet-backup', BK_CHUNK=30000, XLSX_MIME='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const b64enc=str=>{ const u=new TextEncoder().encode(str); let out=''; for(let i=0;i<u.length;i+=29997) out+=btoa(String.fromCharCode.apply(null,u.subarray(i,i+29997))); return out; };
const b64dec=s=>{ const bin=atob(s), u=new Uint8Array(bin.length); for(let i=0;i<bin.length;i++) u[i]=bin.charCodeAt(i); return new TextDecoder('utf-8',{fatal:true}).decode(u); };
/* suma de control a foii tehnice: prinde o foaie modificata, taiata sau stricata (nu este o protectie, doar o verificare) */
const bkSum=s=>{ let a=0x811c9dc5, b=0x01000193; for(let i=0;i<s.length;i++){ const c=s.charCodeAt(i); a=Math.imul(a^c,0x01000193); b=Math.imul(b+c,0x5bd1e995)^(b>>>15); } return ('0000000'+(a>>>0).toString(16)).slice(-8)+('0000000'+(b>>>0).toString(16)).slice(-8); };
async function bkWorkbook(b){ await F.loadExcel(); const wb=new ExcelJS.Workbook(); wb.creator='DSV Fleet'; wb.created=new Date(b.at||Date.now());
  const st=b.settings||{}, projs=Object.keys(b.projects||{}).sort(), P=k=>[].concat.apply([], projs.map(p=>((b.projects[p]||{})[k]||[]).map(x=>Object.assign({}, x, {project:p}))));
  const vehs=P('vehicles'), emps=P('employees'), all=P('logs'), logs=all.filter(l=>l.chg==null), jr=all.filter(l=>l.chg!=null), cars=b.cars||[], fuel=(b.fuel||[]).filter(f=>!f.close), closed=(b.fuel||[]).filter(f=>f.close);
  const costOf={}, carOf={}, empOf={}; (b.costs||[]).forEach(c=>{ costOf[c.id]=c; }); cars.forEach(c=>{ carOf[c.id]=c; }); emps.forEach(e=>{ empOf[e.id]=e; });
  const D=x=>{ const m=/^(\d{4})-(\d{2})-(\d{2})/.exec(String(x||'')); return m?new Date(Date.UTC(+m[1],+m[2]-1,+m[3])):null; }, p2=n=>String(n).padStart(2,'0');
  const T=ms=>{ if(!ms) return ''; const d=new Date(ms); return isNaN(d)?'':p2(d.getDate())+'.'+p2(d.getMonth()+1)+'.'+d.getFullYear()+' '+p2(d.getHours())+':'+p2(d.getMinutes()); };
  const N=(x,dec)=>{ if(x==null || x==='' || isNaN(x)) return null; const k=Math.pow(10,dec==null?2:dec); return Math.round(Number(x)*k)/k; }, Y=x=>x?'da':'';
  const plate=id=>(carOf[id]||{}).plate||id||'', stopTxt=s=>{ const a=String(s||'').split('|'); return a[0]?a[0]+(a[1]?' ('+a[1]+')':''):''; }, loc=l=>(l&&l.name)?l.name:'', cty=l=>(l&&l.county)?l.county:'';
  const carrier=id=>((st.carriers||[]).find(c=>c.id===id)||{}), kind=v=>v.ext?'firmă externă':(v.pers?'mașină personală':'mașină din flotă'), trips=v=>(v.roundTrips==null||v.roundTrips==='')?1:(Number(v.roundTrips)||0);
  const vname=v=>v.plate||(v.ext?(carrier(v.carrierId).name||'Transport extern'):(v.pers?'Mașina lui '+(v.driver||'…'):'')), ymTx=m=>String(m||'').split('-').reverse().join('.');
  const FM={d:'dd.mm.yyyy', n0:'#,##0', n1:'#,##0.0', n2:'#,##0.00'};
  const sheet=(name, cols, rows)=>{ const ws=wb.addWorksheet(name,{views:[{state:'frozen', ySplit:1}]}); ws.columns=cols.map(c=>({header:c[0], width:c[1]}));
    rows.forEach(r=>{ const row=ws.addRow(r); cols.forEach((c,i)=>{ const cell=row.getCell(i+1); if(FM[c[2]]) cell.numFmt=FM[c[2]]; cell.alignment={vertical:'top', wrapText:c[2]==='w'}; }); });
    const h=ws.getRow(1); h.height=22; h.eachCell(c=>{ c.font={bold:true,color:{argb:'FFFFFFFF'}}; c.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF002664'}}; c.alignment={vertical:'middle'}; });
    ws.autoFilter={from:{row:1,column:1}, to:{row:1,column:cols.length}}; return ws; };
  const byP=(x,y)=>String(x.project||'').localeCompare(String(y.project||''),'ro') || String(vname(x)).localeCompare(String(vname(y)),'ro');
  /* 1. despre copie */
  const c=bkCount(b), info=wb.addWorksheet('Despre copie'); info.getColumn(1).width=34; info.getColumn(2).width=96;
  [['DSV Fleet – copie de siguranță',''],['Data copiei',T(b.at?Date.parse(b.at):Date.now())],['Făcută de',b.by||''],['Versiunea aplicației',b.version||''],['',''],
   ['Mașini în registru',c.cars],['Rute',c.routes],['Angajați',c.emps],['Luni cu alimentări din fișier',c.months],['Citiri de km și alimentări scrise de mână',c.logs],['Luni închise',c.closed],['Rânduri de jurnal',c.chg],['',''],
   ['Cum se folosește','Foile „Rute”, „Oameni pe mașini”, „Mașini”, „Angajați” și celelalte sunt pentru citit, filtrat și tipărit.'],
   ['Restaurare','În aplicație: Setări → Copie de siguranță → „Restaurează dintr-un fișier…” și alegi acest fișier.'],
   ['Atenție','Restaurarea folosește doar foaia ascunsă „'+BK_SHEET+'”. Ce modifici în celelalte foi NU ajunge în aplicație. Nu șterge și nu modifica foaia ascunsă.'],
   ['Conținut','Fișierul are date despre angajați și costuri. Conturile apar doar cu nume și rol, fără PIN. Păstrează-l într-un loc sigur.']].forEach(r=>{ const row=info.addRow(r); row.getCell(2).alignment={wrapText:true, vertical:'top', horizontal:'left'}; row.getCell(1).alignment={vertical:'top'}; });
  info.getRow(1).font={bold:true, size:14, color:{argb:'FF002664'}}; [14,15,16,17].forEach(r=>{ info.getRow(r).getCell(1).font={bold:true}; }); info.getRow(16).getCell(2).font={bold:true, color:{argb:'FFB42318'}};
  /* programul rutei, cand nu e scris pe ruta: programele oamenilor de pe ea */
  const progOf=v=>[v.driverEmpId].concat((v.passengers||[]).map(p=>p.empId)).map(id=>(empOf[id]||{}).program||'').filter((x,i,a)=>x && a.indexOf(x)===i).join(', ');
  /* 2. rute */
  sheet('Rute',[['Proiect',10],['Tip',18],['Nr auto',13],['Firmă de transport',20],['Șofer',24],['Telefon șofer',14],['Program',16],['Pasageri',9,'n0'],['Locuri',8,'n0'],['Lista pasagerilor',44,'w'],['Traseu',52,'w'],['Km pe sens',11,'n1'],['Minute pe sens',11,'n0'],['Curse tur-retur pe zi',11,'n1'],['Km estimați pe an',13,'n0'],['Tarif firmă externă',12,'n2'],['Unitate tarif',20],['Card carburant (lei pe lună)',14,'n0'],['De verificat',10],['Observații',30,'w'],['Modificat la',17],['Modificat de',20]],
    vehs.slice().sort(byP).map(v=>{ const car=(!v.ext && !v.pers)?carOf[F.plateId(v.plate)]:null, k=v.ext?costOf['ext_'+v.id]:null, pc=v.pers?costOf['pers_'+v.id]:null;
      return [v.project, kind(v), v.plate||'', v.ext?(carrier(v.carrierId).name||''):'', v.driver||'', v.driverPhone||'', v.program||progOf(v), (v.passengers||[]).length, N(car?car.seats:v.seats,0),
        (v.passengers||[]).map(p=>p.name+(stopTxt(p.stop)?' – '+stopTxt(p.stop):'')).join('\n'), (v.stops||[]).map(s=>s.name+(s.county?' ('+s.county+')':'')).join(' → '),
        N(v.routeKm,1), N(v.routeMin,0), trips(v), N((Number(v.routeKm)||0)*2*trips(v)*(Number(st.workDays)||0),0), k?N(k.tVal):null, k?(F.TARIFF[k.tType||'km']||''):'', (pc && (pc.card || Number(pc.cardSum)>0))?N(pc.cardSum,0):null, Y(v.check), v.note||'', T(v.updatedAt), v.updatedBy||'']; }));
  /* 3. oameni pe masini: un rand pe om */
  const ppl=[]; vehs.slice().sort(byP).forEach(v=>{ const de=empOf[v.driverEmpId], s0=(v.stops||[]).find(s=>s.start);
    if(v.driver) ppl.push([v.project, vname(v), kind(v), 'șofer', v.driver, de?loc(de.loc):(s0?s0.name:''), de?cty(de.loc):(s0?(s0.county||''):''), de?(de.program||''):'', v.ext?'nu este angajat':'']);
    (v.passengers||[]).forEach(p=>{ const e=empOf[p.empId], a=String(p.stop||'').split('|'); ppl.push([v.project, vname(v), kind(v), 'pasager', p.name, a[0]||(e?loc(e.loc):''), a[0]?(a[1]||''):(e?cty(e.loc):''), e?(e.program||''):'', '']); }); });
  sheet('Oameni pe mașini',[['Proiect',10],['Mașină',22],['Tip',18],['Rol',10],['Nume',28],['Urcă din',24],['Județ',8],['Program',16],['Observații',20]], ppl);
  /* 4. masini */
  const routesOf={}; vehs.forEach(v=>{ if(v.ext || v.pers || !v.plate) return; const id=F.plateId(v.plate); (routesOf[id]=routesOf[id]||[]).push(v.project+': '+(v.driver||'fără șofer')); });
  sheet('Mașini',[['Nr auto',13],['Proiect',10],['Model',22],['Locuri',8,'n0'],['Consum (l/100 km)',10,'n1'],['ITP până la',12,'d'],['Șofer implicit',24],['Pe rută',28,'w'],['Km bord (ultima citire scrisă)',13,'n0'],['Data citirii',12,'d'],['Închiriată de la',20],['Închiriere de la',12,'d'],['Închiriere până la',12,'d'],['Înlocuiește mașina',13],['Scoasă din flotă la',12,'d'],['Motiv',20],['Contract de la',12,'d'],['Contract până la',12,'d'],['Km în contract',12,'n0'],['Km pe',8],['Rată lunară (lei)',12,'n0'],['Limită card carburant (lei)',12,'n0'],['Observații',30,'w']],
    cars.slice().sort((x,y)=>String(x.plate).localeCompare(String(y.plate),'ro')).map(x=>{ const k=costOf[x.id]||{}, ol=(x.odoLog||[]).slice().sort((p,q)=>p.date<q.date?-1:1).pop();
      return [x.plate||x.id, x.project||'', x.model||'', N(x.seats,0), N(x.cons,1), D(x.itp), x.driver||'', (routesOf[x.id]||[]).join('\n'), ol?N(ol.odo,0):null, ol?D(ol.date):null, x.rent?(x.rentFirm||'da'):'', x.rent?D(x.rentFrom):null, x.rent?D(x.rentTo):null, x.replaces?plate(x.replaces):'', D(x.out), x.outNote||'', D(k.from), D(k.to), N(k.kmContract,0), k.kmContract?(k.kmUnit==='total'?'total':'an'):'', N(k.costMonth,0), N(k.cardLimit,0), x.note||'']; }));
  /* 5. angajati */
  const onCar={}, mark=(key,v,role)=>{ if(key) (onCar[key]=onCar[key]||[]).push([vname(v), role]); }, nk=(p,n)=>'#'+p+'|'+F.norm(n);
  vehs.forEach(v=>{ if(!v.ext) mark(v.driverEmpId || (v.driver?nk(v.project,v.driver):''), v, 'șofer'); (v.passengers||[]).forEach(p=>mark(p.empId || nk(v.project,p.name), v, 'pasager')); });
  sheet('Angajați',[['Proiect',10],['Nume',28],['Localitate',24],['Județ',8],['Program',16],['Mașină',22],['Rol pe mașină',12],['Observații',30,'w']],
    emps.slice().sort((x,y)=>String(x.project).localeCompare(String(y.project),'ro') || String(x.name).localeCompare(String(y.name),'ro')).map(e=>{ const m=onCar[e.id]||onCar[nk(e.project,e.name)]||[];
      return [e.project, e.name, loc(e.loc), cty(e.loc), e.program||'', m.length?m.map(x=>x[0]).join(', '):'fără mașină', m.map(x=>x[1]).filter((x,i,a)=>a.indexOf(x)===i).join(', '), e.note||'']; }));
  /* 6. alimentari din fisierul lunar */
  const fr=[]; fuel.slice().sort((x,y)=>x.month<y.month?1:(x.month>y.month?-1:String(plate(x.carId)).localeCompare(String(plate(y.carId)),'ro'))).forEach(f=>{ const it=f.items||[];
    if(!it.length) fr.push([plate(f.carId), ymTx(f.month), null, null, N(f.liters), N(f.cost), 'total pe lună']); it.forEach(i=>fr.push([plate(f.carId), ymTx(f.month), D(i.date), N(i.odo,0), N(i.liters), N(i.cost), i.note||''])); });
  if(fr.length) sheet('Alimentări din fișier',[['Nr auto',13],['Luna',10],['Data',12,'d'],['Km bord',11,'n0'],['Litri',10,'n2'],['Cost (lei)',11,'n2'],['Observații',30]], fr);
  /* 7. citiri de km si alimentari scrise de mana */
  const vehOf={}; vehs.forEach(v=>{ vehOf[v.id]=v; });
  const lr=logs.map(l=>[l.date||'', [l.project, l.carId?plate(l.carId):((vehOf[l.vehicleId]||{}).plate||''), D(l.date), N(l.odo,0), N(l.liters), N(l.cost), (l.liters!=null || l.cost!=null)?'alimentare scrisă de mână':'citire de km', l.note||'', l.by||'']]);
  cars.forEach(x=>(x.odoLog||[]).forEach(o=>lr.push([o.date||'', [x.project||'', x.plate||x.id, D(o.date), N(o.odo,0), null, null, 'kilometraj la zi (din Mașini)', '', o.by||'']])));
  if(lr.length) sheet('Citiri km și alimentări',[['Proiect',10],['Nr auto',13],['Data',12,'d'],['Km bord',11,'n0'],['Litri',10,'n2'],['Cost (lei)',11,'n2'],['Fel',28],['Observații',30],['Scris de',22]], lr.sort((x,y)=>x[0]<y[0]?1:(x[0]>y[0]?-1:0)).map(x=>x[1]));
  /* 8. luni inchise */
  const cr=[]; closed.slice().sort((x,y)=>x.month<y.month?1:-1).forEach(d=>{ const head=[ymTx(d.month), T(d.at), d.by||'', N(d.price), N(d.days,0)];
    Object.keys(d.cars||{}).forEach(id=>{ const x=d.cars[id]; cr.push(head.concat([x.rent?'mașină închiriată':'mașină din flotă', x.plate||id, x.driver||'', (x.proj||[]).join(', '), N(x.rate), N(x.km,0), N(x.cons,1), N((Number(x.km)||0)*(Number(x.cons)||0)/100*(Number(d.price)||0)), N(x.ppl,0), [x.st,x.rt].filter(Boolean).join('; ')])); });
    (d.ext||[]).forEach(x=>cr.push(head.concat(['firmă externă', x.plate||x.cname||'', x.driver||'', x.project||'', N(x.est), N(x.km,0), null, null, N(x.pas,0), x.cname||''])));
    (d.pers||[]).forEach(x=>cr.push(head.concat(['mașină personală', x.plate||'', x.driver||'', x.project||'', null, null, null, x.card?N(x.sum):null, N(x.ppl,0), x.card?'card de carburant':'']))); });
  if(cr.length) sheet('Luni închise',[['Luna',10],['Închisă la',17],['Închisă de',22],['Preț carburant (lei/l)',11,'n2'],['Zile lucrătoare',10,'n0'],['Tip',18],['Nr auto',16],['Șofer',24],['Proiect',12],['Rată / tarif în lună (lei)',13,'n2'],['Km estimați',11,'n0'],['Consum (l/100 km)',10,'n1'],['Carburant estimat (lei)',13,'n2'],['Oameni',9,'n0'],['Observații',34]], cr);
  /* 9. transport extern: firme si facturi */
  const er=[]; (st.carriers||[]).forEach(f=>{ const inv=(costOf['extinv_'+f.id]||{}).inv||{}, ms=Object.keys(inv).sort().reverse(); if(!ms.length) er.push([f.name||'', f.contact||'', f.phone||'', '', null]); ms.forEach(m=>er.push([f.name||'', f.contact||'', f.phone||'', ymTx(m), N(inv[m])])); });
  if(er.length) sheet('Transport extern',[['Firmă',26],['Persoană de contact',24],['Telefon',14],['Luna',10],['Factură (lei)',13,'n2']], er);
  /* 10. jurnal */
  if(jr.length) sheet('Jurnal',[['Când',17],['Cine',22],['Ce',16],['Operație',14],['Element',26],['Proiect',10],['Detalii',90,'w']], jr.slice().sort((x,y)=>y.chg-x.chg).map(r=>[T(r.chg), r.by||'', r.kind||'', r.op||'', r.label||'', r.pj!==undefined?r.pj:(r.project||''), r.what||'']));
  /* 11. setari + 12. utilizatori */
  const sr=[['Titlul aplicației', st.title||''],['Depozit', (st.depot&&st.depot.name)||''],['Zile lucrătoare pe an', N(st.workDays,0)],['Preț mediu carburant (lei/l)', N(st.fuelPrice)],['Consum implicit (l/100 km)', N(st.defCons,1)],['Prag km de bord față de rută (%)', Number(st.kmTol)>0?Number(st.kmTol):15],['Șoferul ocupă un loc', st.driverSeat?'da':'nu']];
  (st.projects||[]).forEach(p=>{ const r=(st.projInfo||{})[p]||{}; sr.push(['Proiect '+p, r.name?('responsabil '+r.name+(r.phone?', '+r.phone:'')):'fără responsabil']); });
  ((st.shifts||{}).list||[]).forEach(x=>sr.push(['Program „'+(x.name||'')+'”', (x.hours||'')+(x.rot?' (se rotește săptămânal)':'')]));
  (st.dests||[]).forEach(x=>sr.push(['Destinație „'+(x.name||'')+'”', x.lat!=null?(x.lat+', '+x.lng):'']));
  Object.keys(st.projDest||{}).sort().forEach(pp=>{ const x=(st.dests||[]).find(q=>q.id===st.projDest[pp]); if(x) sr.push(['Destinația proiectului '+pp, x.name||'']); });
  Object.keys(st.projShifts||{}).sort().forEach(pp=>(((st.projShifts||{})[pp]||{}).list||[]).forEach(x=>sr.push(['Program „'+(x.name||'')+'” – proiectul '+pp, (x.hours||'')+(x.rot?' (se rotește săptămânal)':'')])));
  Object.keys(st.monthDays||{}).sort().forEach(m=>sr.push(['Zile lucrătoare în '+ymTx(m), N(st.monthDays[m],0)]));
  sheet('Setări',[['Setare',36],['Valoare',60]], sr);
  sheet('Utilizatori',[['Nume',28],['Rol',16],['Proiecte',30],['Activ',8]], (b.users||[]).map(u=>[u.name||'', ROLE[u.role]||u.role||'', (u.projects||[]).length?(u.projects||[]).join(', '):'toate', u.active===false?'nu':'da']));
  /* foaia tehnica: toate datele, exact cum sunt in baza, din care se face restaurarea */
  const raw=b64enc(JSON.stringify(b)), n=Math.ceil(raw.length/BK_CHUNK), tech=wb.addWorksheet(BK_SHEET,{state:'veryHidden'}); tech.getColumn(1).width=60;
  tech.addRow([BK_MARK, 1, n, raw.length, bkSum(raw), 'Nu modifica această foaie: din ea se face restaurarea.']); for(let i=0;i<n;i++) tech.addRow([raw.substr(i*BK_CHUNK, BK_CHUNK)]);
  return wb; }
async function bkMake(){ const data=await DB.exportAll(); return Object.assign({app:'dsv-fleet', kind:'backup', format:1, version:window.APP_VERSION||'', at:new Date().toISOString(), by:S.user.name}, data); }
/* citeste copia dintr-un fisier Excel (foaia tehnica) sau dintr-o copie veche .json, facuta cu versiunea 1.22.0 */
async function bkRead(file){ const buf=await file.arrayBuffer(), u=new Uint8Array(buf), E=m=>Object.assign(new Error(m),{bk:true}), not='Acesta nu este un fișier de copie de siguranță DSV Fleet.';
  if(u[0]===0x50 && u[1]===0x4B){ await F.loadExcel(); const wb=new ExcelJS.Workbook(); try{ await wb.xlsx.load(buf); }catch(e){ throw E('Fișierul Excel nu a putut fi citit. '+not); }
    const ws=wb.getWorksheet(BK_SHEET); if(!ws || String(ws.getCell(1,1).text).trim()!==BK_MARK) throw E('Fișierul Excel nu are foaia de restaurare „'+BK_SHEET+'”: nu este o copie de siguranță DSV Fleet sau foaia a fost ștearsă. Nu am schimbat nimic.');
    if(Number(ws.getCell(1,2).value)>1) throw E('Copia a fost făcută cu o versiune mai nouă a aplicației. Actualizează întâi aplicația.');
    const n=Number(ws.getCell(1,3).value)||0, len=Number(ws.getCell(1,4).value)||0, sum=String(ws.getCell(1,5).text).trim(), parts=[]; for(let r=2;r<n+2;r++) parts.push(String(ws.getCell(r,1).text||'')); const s=parts.join('');
    if(!n || s.length!==len || bkSum(s)!==sum) throw E('Foaia de restaurare din fișier a fost modificată sau este incompletă, deci nu o pot folosi. Nu am schimbat nimic. Alege o copie descărcată din aplicație, cu foaia ascunsă neatinsă.');
    try{ return JSON.parse(b64dec(s)); }catch(e){ throw E('Foaia de restaurare din fișier nu poate fi citită. Nu am schimbat nimic.'); } }
  try{ return JSON.parse(new TextDecoder('utf-8').decode(u).replace(/^\uFEFF/,'')); }catch(e){ throw E(not+' Alege fișierul Excel (.xlsx) descărcat din aplicație.'); } }
F._bk={make:bkMake, workbook:bkWorkbook, read:bkRead};   /* pentru verificari automate */
function bkPick(file){ bkRead(file).then(b=>bkOpen(file,b)).catch(e=>{ if(!(e && e.bk)) console.error(e); toast((e && e.bk)?e.message:'Fișierul nu a putut fi citit.',true); }); }
function bkOpen(file, b){ { if(!b || b.app!=='dsv-fleet' || b.kind!=='backup' || !b.settings || !Array.isArray(b.settings.projects) || !Array.isArray(b.cars) || !b.projects || typeof b.projects!=='object') return toast('Acesta nu este un fișier de copie de siguranță DSV Fleet.',true);
    if(Number(b.format)>1) return toast('Copia a fost făcută cu o versiune mai nouă a aplicației ('+(b.version||'necunoscută')+'). Actualizează întâi aplicația.',true);
    if(!bkIdsOk(b)) return toast('Fișierul de copie este deteriorat sau a fost modificat de mână: are înregistrări fără identificator valid. Nu am schimbat nimic.',true);
    const c=bkCount(b), d=b.at?new Date(b.at):null; ui.bk={b, c};
    modalEl.innerHTML=`<div class="ov"><div class="modal" style="max-width:640px"><div class="mh"><h2>Restaurare din copia de siguranță</h2><button class="x" data-act="closeModal">✕</button></div>
      <div class="mb"><p style="margin:0 0 8px">Fișier: <b>${esc(file.name)}</b>${d?' · copie din <b>'+F.fmtDate(F.iso(d))+'</b>, ora '+String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0'):''}${b.by?' · făcută de '+esc(b.by):''}${b.version?' · versiunea '+esc(b.version):''}</p>
        <p class="small" style="margin:0 0 10px">În fișier: ${bkLine(c)}.</p>
        <div class="note warn"><b>Datele de acum sunt înlocuite cu cele din fișier.</b> Tot ce s-a adăugat, modificat sau șters după data copiei se pierde. Conturile și PIN-urile rămân cele de acum, iar jurnalul de modificări rămâne întreg. Ceilalți utilizatori văd schimbarea imediat.</div>
        <p class="small" style="margin:0 0 10px">Se scriu doar documentele care diferă de cele din fișier, cel mult ${F.num(c.docs)}${F.mode==='firebase'?' (limita gratuită Firebase este de 20.000 de scrieri pe zi; dacă restaurarea se oprește la jumătate, pornește-o din nou cu același fișier)':''}. Înainte de restaurare, descarcă o copie cu datele de acum, ca să te poți întoarce.</p>
        <div class="bar" style="margin:0 0 10px"><button class="btn" data-act="bkExport">Descarcă întâi datele de acum</button></div>
        <div class="fld"><label>Ca să confirmi, scrie RESTAUREZ</label><input type="text" id="bkWord" autocomplete="off"></div><div id="bkProg"></div></div>
      <div class="mf"><span style="flex:1"></span><button class="btn" data-act="closeModal">Renunță</button><button class="btn danger" data-act="bkRestore" id="bkGo" disabled>Restaurează</button></div></div></div>`;
    $('#bkWord').addEventListener('input',e=>{ $('#bkGo').disabled=e.target.value.trim().toUpperCase()!=='RESTAUREZ'; }); } }

/* ================= Jurnal de modificari ================= */
/* Fiecare scriere trece prin DB; aici se compara ce era cu ce se scrie si se pastreaza un rand: cine, cand, ce.
   Randurile stau langa citirile de km ale proiectului si se citesc doar cand un administrator deschide pagina Jurnal. */
const jv=x=>(x==null||x==='')?'—':String(x);
const jd=(lbl,a,b)=>jv(a)!==jv(b)?lbl+': '+jv(a)+' → '+jv(b):'';
const jdate=x=>x?F.fmtDate(x):'';
function logChange(r){ if(!S.user || !r) return; const rec=Object.assign({at:Date.now(), by:S.user.name}, r), can=F.visibleProjects().filter(F.canEdit);
  rec.pj=rec.project||'';   /* proiectul elementului; randul se pastreaza intr-un proiect in care utilizatorul are drept de scriere */
  if(!rec.project || can.indexOf(rec.project)<0) rec.project=can[0]||''; if(!rec.project) return; rec.what=String(rec.what||'').slice(0,700); rec.label=String(rec.label||'').slice(0,120);
  DB.addChange(rec).then(()=>{ if(ui.jr) ui.jr.stale=true; }).catch(e=>console.error(e)); }
function vehDiff(o,n){ const out=[], push=x=>{ if(x) out.push(x); }, st=v=>(v.stops||[]).map(s=>s.name).join(' – ');
  if(!o) return [n.driver?'șofer '+n.driver:'', (n.passengers||[]).length+' pasageri', st(n)].filter(Boolean).join('; ');
  push(jd('proiect',o.project,n.project)); push(jd('mașină',o.plate,n.plate)); push(jd('șofer',o.driver,n.driver)); push(jd('program',o.program,n.program)); push(jd('curse pe zi',F.trips(o),F.trips(n)));
  const on=(o.passengers||[]).map(x=>x.name), nn=(n.passengers||[]).map(x=>x.name), add=nn.filter(x=>on.indexOf(x)<0), rem=on.filter(x=>nn.indexOf(x)<0);
  if(add.length) out.push('pasageri adăugați: '+add.join(', ')); if(rem.length) out.push('pasageri scoși: '+rem.join(', '));
  if(st(o)!==st(n)) out.push('traseu: '+(st(n)||'fără opriri'));
  if(!!o.ext!==!!n.ext || !!o.pers!==!!n.pers) out.push('tip de transport schimbat'); if(n.ext || o.ext) push(jd('firmă',carName(o),carName(n)));
  if(F.noReg(n)) push(jd('locuri',o.seats,n.seats)); push(jd('observații',o.note,n.note)); if(o.check && !n.check && !out.length) out.push('rută verificată după import');
  return out.join('; '); }
function carDiff(o,n){ if(!o) return [n.model||'', (Number(n.seats)||0)+' locuri', n.project?'proiect '+n.project:''].filter(Boolean).join(', ');
  const out=[], push=x=>{ if(x) out.push(x); }, g=f=>n[f]===undefined?o[f]:n[f];
  push(jd('proiect',o.project,g('project'))); push(jd('model',o.model,g('model'))); push(jd('locuri',o.seats,g('seats'))); push(jd('ITP',jdate(o.itp),jdate(g('itp')))); push(jd('consum',o.cons,g('cons'))); push(jd('șofer implicit',o.driver,g('driver'))); push(jd('observații',o.note,g('note')));
  if(!!o.rent!==!!g('rent')) out.push(g('rent')?'marcată ca închiriată ('+jdate(g('rentFrom'))+' – '+jdate(g('rentTo'))+')':'nu mai este închiriată');
  else if(g('rent')){ push(jd('închiriată de la',jdate(o.rentFrom),jdate(g('rentFrom')))); push(jd('închiriată până la',jdate(o.rentTo),jdate(g('rentTo')))); push(jd('firma de închirieri',o.rentFirm,g('rentFirm'))); push(jd('înlocuiește',o.replaces,g('replaces'))); }
  if((o.out||'')!==(g('out')||'')) out.push(g('out')?'scoasă din flotă din '+jdate(g('out')):'readusă în flotă');
  return out.join('; '); }
function empDiff(o,n){ if(!o) return [locTxt(locOf(n.loc)), n.program||''].filter(Boolean).join(', ');
  return [jd('nume',o.name,n.name), jd('proiect',o.project,n.project), jd('localitate',locTxt(locOf(o.loc)),locTxt(locOf(n.loc))), jd('program',o.program,n.program), jd('observații',o.note,n.note)].filter(Boolean).join('; '); }
const SETN={bk:'data ultimei copii de siguranță', title:'titlu', projects:'proiecte', projInfo:'responsabili de proiect', depot:'depozit', dests:'destinații', projDest:'destinația proiectelor', fuelPrice:'preț carburant', defCons:'consum implicit', workDays:'zile lucrătoare pe an', monthDays:'zile lucrătoare pe lună', shifts:'ture și programe', projShifts:'programul proiectelor', carriers:'firme de transport', orsKey:'cheia openrouteservice', driverSeat:'locul șoferului', kmTol:'pragul de km'};
function wrapDB(name, before){ const orig=DB[name]; if(typeof orig!=='function') return;
  DB[name]=async function(){ let info=null; try{ info=before.apply(null, arguments); }catch(e){ console.error(e); } const r=await orig.apply(DB, arguments); try{ [].concat(info||[]).filter(Boolean).forEach(logChange); }catch(e){ console.error(e); } return r; }; }
wrapDB('saveVehicle',(v)=>{ const o=S.vehicles.find(x=>x.id===v.id), w=vehDiff(o,v); return (!o || w)?{kind:'rută', op:o?'modificat':'adăugat', ref:v.id, label:F.vName(v)||'rută', project:v.project, what:w}:null; });
wrapDB('deleteVehicle',(v)=>{ const o=S.vehicles.find(x=>x.id===v.id)||v; return {kind:'rută', op:'șters', ref:v.id, label:F.vName(o)||'rută', project:o.project||v.project, what:[o.driver?'șofer '+o.driver:'', (o.passengers||[]).length+' pasageri'].filter(Boolean).join('; ')}; });
wrapDB('saveCar',(car,cost)=>{ const o=S.cars.find(x=>x.id===car.id), k=F.costOf(car.id), kc=!!cost && F.isAdmin() && sig(Object.assign({}, k||{}, {id:null}))!==sig(cost), w=[carDiff(o,car), (kc && o)?'date de contract modificate':''].filter(Boolean).join('; ');
  return (!o || w)?{kind:'mașină', op:o?'modificat':'adăugat', ref:car.id, label:car.plate||(o&&o.plate)||car.id, project:car.project||(o&&o.project)||'', what:w}:null; });
wrapDB('saveCarOdo',(id,log)=>{ const o=S.cars.find(x=>x.id===id); if(!o) return null; const a=o.odoLog||[], b=log||[], key=x=>x.date+'|'+(x.time||'')+'|'+x.odo, ak=a.map(key), bk=b.map(key), add=b.filter(x=>ak.indexOf(key(x))<0), rem=a.filter(x=>bk.indexOf(key(x))<0);
  const w=add.map(x=>'citire de km: '+F.num(x.odo)+' km la '+jdate(x.date)).concat(rem.filter(x=>!add.some(y=>y.date===x.date)).map(x=>'citire de km ștearsă: '+F.num(x.odo)+' km din '+jdate(x.date))).join('; ');
  return w?{kind:'mașină', op:'modificat', ref:id, label:o.plate, project:o.project||'', what:w}:null; });
wrapDB('deleteCar',(id)=>{ const o=S.cars.find(x=>x.id===id); return {kind:'mașină', op:'șters', ref:id, label:o?o.plate:id, project:o?(o.project||''):'', what:o?[o.model||'', (Number(o.seats)||0)+' locuri'].filter(Boolean).join(', '):''}; });
wrapDB('renameCar',(oldId,car)=>{ const o=S.cars.find(x=>x.id===oldId); return {kind:'mașină', op:'modificat', ref:car.id, label:car.plate, project:car.project||'', what:'număr auto corectat: '+(o?o.plate:oldId)+' → '+car.plate}; });
wrapDB('saveEmp',(e)=>{ const o=empById(e.id), w=empDiff(o,e); return (!o || w)?{kind:'angajat', op:o?'modificat':'adăugat', ref:e.id, label:e.name, project:e.project, what:w}:null; });
wrapDB('deleteEmp',(e)=>{ const o=empById(e.id)||e; return {kind:'angajat', op:'șters', ref:e.id, label:o.name||'', project:o.project||e.project, what:locTxt(locOf(o.loc))}; });
wrapDB('bulkEmps',(list)=>{ const ch=list.map(e=>({e, o:empById(e.id)})).map(x=>Object.assign(x,{w:empDiff(x.o,x.e)})).filter(x=>!x.o || x.w);
  if(ch.length<=3) return ch.map(x=>({kind:'angajat', op:x.o?'modificat':'adăugat', ref:x.e.id, label:x.e.name, project:x.e.project, what:x.w}));
  const nw=ch.filter(x=>!x.o).length; return {kind:'angajat', op:'import', ref:'', label:ch.length+' angajați', project:ch[0].e.project, what:nw+' adăugați, '+(ch.length-nw)+' modificați: '+ch.slice(0,12).map(x=>x.e.name).join(', ')+(ch.length>12?' …':'')}; });
wrapDB('bulkCars',(list)=>{ const ch=list.map(x=>({c:x.car, o:S.cars.find(y=>y.id===x.car.id)})).map(x=>Object.assign(x,{w:carDiff(x.o,x.c)})).filter(x=>!x.o || x.w);
  if(ch.length<=3) return ch.map(x=>({kind:'mașină', op:x.o?'modificat':'adăugat', ref:x.c.id, label:x.c.plate, project:x.c.project||'', what:x.w}));
  const nw=ch.filter(x=>!x.o).length; return {kind:'mașină', op:'import', ref:'', label:ch.length+' mașini', project:ch[0].c.project||'', what:nw+' adăugate, '+(ch.length-nw)+' modificate: '+ch.slice(0,12).map(x=>x.c.plate).join(', ')+(ch.length>12?' …':'')}; });
wrapDB('saveFuel',(docs)=>{ const ms=Array.from(new Set(docs.map(x=>x.month))).sort(); if(docs.length===1){ const c=S.cars.find(x=>x.id===docs[0].carId), old=S.fuel.some(f=>f.id===docs[0].id); return {kind:'alimentări', op:old?'modificat':'adăugat', ref:docs[0].carId, label:c?c.plate:docs[0].carId, project:c?(c.project||''):'', what:'alimentările lunii '+ymTxt(docs[0].month)+(old?' (km de bord corectați sau fișier reîncărcat)':'')}; }
  return {kind:'alimentări', op:'import', ref:'', label:docs.length+' mașini', what:'fișier de alimentări pentru '+ms.map(ymTxt).join(', ')}; });
wrapDB('deleteFuel',(id)=>{ const f=S.fuel.find(x=>x.id===id), c=f?S.cars.find(x=>x.id===f.carId):null; return {kind:'alimentări', op:'șters', ref:f?f.carId:'', label:c?c.plate:(f?f.carId:id), project:c?(c.project||''):'', what:f?'alimentările lunii '+ymTxt(f.month):''}; });
wrapDB('saveLog',(l)=>{ const o=S.logs.find(x=>x.id===l.id), c=l.carId?S.cars.find(x=>x.id===l.carId):null, v=S.vehicles.find(x=>x.id===l.vehicleId);
  return {kind:'alimentări', op:o?'modificat':'adăugat', ref:l.carId||l.vehicleId||'', label:c?c.plate:(v?F.vName(v):''), project:l.project, what:(o?'km corectați la alimentarea':'alimentare scrisă de mână')+' din '+jdate(String(l.date).slice(0,10))+(Number(l.liters)?', '+F.num(l.liters,2)+' l':'')+(Number(l.odo)?', '+F.num(l.odo)+' km':'')}; });
wrapDB('deleteLog',(l)=>{ const o=S.logs.find(x=>x.id===l.id)||l, c=o.carId?S.cars.find(x=>x.id===o.carId):null, v=S.vehicles.find(x=>x.id===o.vehicleId); return {kind:'alimentări', op:'șters', ref:o.carId||o.vehicleId||'', label:c?c.plate:(v?F.vName(v):''), project:o.project||l.project, what:'alimentare scrisă de mână din '+jdate(String(o.date||'').slice(0,10))}; });
/* setarile se compara dupa inteles: gol = lipsa; pragul de km lipsa = 15; turele fara saptamana de referinta (se muta singura in fiecare luni) */
const setSig=(k,v)=>{ if(k==='kmTol') return String(Number(v)>0?Number(v):15); const sh=v=>({l:(v.list||[]).map(x=>[x.name,x.hours,!!x.rot,x.rot?x.team:'']), d:v.dir===-1?-1:1}); if(k==='shifts') return v?sig(sh(v)):''; if(k==='projShifts'){ const ks=Object.keys(v||{}).sort(); return ks.length?sig(ks.map(p=>[p, sh(v[p])])):''; } if(v && typeof v==='object' && !Object.keys(v).length) return ''; return sig(v); };
wrapDB('saveSettings',(n)=>{ const o=S.settings||{}, ks=Array.from(new Set(Object.keys(o).concat(Object.keys(n)))).filter(k=>setSig(k,o[k])!==setSig(k,n[k]) && !(k==='shifts' && !o[k])); return ks.length?{kind:'setări', op:'modificat', ref:'', label:'Setări', what:ks.map(k=>SETN[k]||k).join(', ')}:null; });
wrapDB('saveUser',(u,pin)=>{ const o=S.users.find(x=>x.id===u.id), w=o?[jd('nume',o.name,u.name), jd('rol',ROLE[o.role],ROLE[u.role]), jd('proiecte',(o.projects||[]).join(', ')||'toate',(u.projects||[]).join(', ')||'toate'), (o.active!==false)!==(u.active!==false)?(u.active!==false?'cont reactivat':'cont dezactivat'):'', pin?'PIN schimbat':''].filter(Boolean).join('; '):ROLE[u.role]+((u.projects||[]).length?', '+u.projects.join(', '):'');
  return (!o || w)?{kind:'utilizator', op:o?'modificat':'adăugat', ref:u.id, label:u.name, what:w}:null; });
wrapDB('saveClose',(ym)=>({kind:'costuri', op:'modificat', ref:ym, label:'Luna '+ymTxt(ym), what:'lună închisă: estimarea rămâne cea de acum'}));
wrapDB('deleteClose',(ym)=>({kind:'costuri', op:'modificat', ref:ym, label:'Luna '+ymTxt(ym), what:'lună redeschisă: estimarea se calculează din nou din datele de azi'}));
const JK=['rută','mașină','angajat','alimentări','costuri','setări','utilizator','copie de siguranță'], JKC={'rută':'b-pr','mașină':'b-s1','angajat':'b-s2','alimentări':'b-s4','costuri':'b-rent','setări':'b-s3','utilizator':'b-ext','copie de siguranță':'b-bad'}, JOC={'adăugat':'b-ok','modificat':'b-warn','șters':'b-bad','import':'b-pr'};
const jtime=t=>{ const d=new Date(t); return F.fmtDate(F.iso(d))+' '+String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0'); };
const jpj=r=>r.pj!==undefined?r.pj:(r.project||'');
function jrRows(){ const j=ui.jr, q=F.norm(j.q); return (j.rows||[]).filter(r=>(!j.kind || r.kind===j.kind) && (!j.by || r.by===j.by) && (!ui.proj || jpj(r)===ui.proj) && (!q || F.norm([r.label,r.what,r.by,r.kind,r.op,jpj(r)].join(' ')).indexOf(q)>=0)); }
function jrLoad(){ const j=ui.jr; j.loading=true; DB.listChanges(Date.now()-j.days*86400000).then(r=>{ j.rows=r; j.loading=false; j.stale=false; if(ui.view==='jurnal') render(); }).catch(e=>{ j.loading=false; j.rows=j.rows||[]; fail(e); if(ui.view==='jurnal') render(); }); }
function viewJurnal(){ const j=ui.jr=ui.jr||{days:30, q:'', kind:'', by:'', rows:null, loading:false, stale:false}; if((!j.rows || j.stale) && !j.loading) jrLoad();
  const o=(v,t,cur)=>`<option value="${esc(v)}" ${String(v)===String(cur)?'selected':''}>${esc(t)}</option>`, who=Array.from(new Set((j.rows||[]).map(r=>r.by))).filter(Boolean).sort((a,b)=>a.localeCompare(b,'ro'));
  $('#view').innerHTML=`<div class="bar">${projChips()}<select id="jDays" style="width:auto" title="Perioada citită din jurnal">${[[7,'Ultimele 7 zile'],[30,'Ultimele 30 de zile'],[90,'Ultimele 90 de zile'],[365,'Ultimul an']].map(x=>o(x[0],x[1],j.days)).join('')}</select>
      <select id="jKind" style="width:auto">${o('','Toate felurile',j.kind)}${JK.map(k=>o(k,k,j.kind)).join('')}</select><select id="jBy" style="width:auto">${o('','Toți utilizatorii',j.by)}${who.map(w=>o(w,w,j.by)).join('')}</select>
      <input type="search" id="jq" class="grow" placeholder="Caută după număr auto, nume sau modificare…" value="${esc(j.q)}"><button class="btn" data-act="jrReload">Reîncarcă</button><button class="btn" data-act="csvJurnal">Export Excel (CSV)</button></div>
    <div class="panel scroll" id="jtable"></div>
    <p class="small">Jurnalul ține minte cine a adăugat, a modificat sau a șters rute, mașini și angajați, plus importurile, alimentările, setările și conturile. Sumele din contracte și valoarea alimentărilor nu se scriu aici. Se citește doar când deschizi această pagină, deci nu încarcă aplicația la pornire; modificările făcute înainte de versiunea 1.22.0 nu au fost înregistrate.</p>`;
  $('#jq').addEventListener('input',e=>{ j.q=e.target.value; jrTable(); }); $('#jKind').addEventListener('change',e=>{ j.kind=e.target.value; jrTable(); }); $('#jBy').addEventListener('change',e=>{ j.by=e.target.value; jrTable(); });
  $('#jDays').addEventListener('change',e=>{ j.days=Number(e.target.value)||30; j.rows=null; render(); }); jrTable(); }
function jrTable(){ const j=ui.jr, el=$('#jtable'); if(!el) return; if(!j.rows){ el.innerHTML='<div class="empty">Se citește jurnalul…</div>'; return; } const rows=jrRows();
  if(!rows.length){ el.innerHTML='<div class="empty">'+(j.rows.length?'Nicio înregistrare nu corespunde filtrelor.':'Nicio modificare înregistrată în perioada aleasă.')+'</div>'; return; }
  el.innerHTML=`<table><thead><tr><th>Când</th><th>Cine</th><th>Ce</th><th>Element</th><th>Modificare</th></tr></thead><tbody>${rows.slice(0,500).map(r=>`<tr><td class="nw">${jtime(r.at)}</td><td class="nw">${esc(r.by||'—')}</td><td class="nw"><span class="badge ${JKC[r.kind]||'b-pr'}">${esc(r.kind||'')}</span> <span class="badge ${JOC[r.op]||'b-pr'}">${esc(r.op||'')}</span></td><td class="nw"><b>${esc(r.label||'—')}</b>${jpj(r)?' <span class="badge b-pr">'+esc(jpj(r))+'</span>':''}</td><td class="jw">${esc(r.what||'')}</td></tr>`).join('')}</tbody></table>${rows.length>500?`<p class="small" style="padding:8px 12px">Sunt afișate primele 500 de înregistrări din ${rows.length}; restrânge perioada sau caută.</p>`:''}`; }

const act={
  tab(t){ ui.view=t.dataset.v; ui.dirty=false; ui.mFail=''; render(); },
  mRetry(){ ui.mFail=''; render(); },
  proj(t){ ui.proj=t.dataset.p; ui.dirty=false; render(); },
  respToggle(){ ui.respOpen=!ui.respOpen; ui.dirty=false; render(); },
  logout(){ logout(); },
  pickUser(t){ ui.loginUser=t.dataset.id; renderLogin(); },
  async login(){ const pin=$('#pin').value.trim(); if(!/^\d{4,6}$/.test(pin)) return renderLogin('PIN-ul are 4–6 cifre.');
    try{ const u=await DB.login(ui.loginUser,pin); if(!u) throw new Error('Utilizator inexistent.'); enter(u); }catch(e){ renderLogin((e&&e.message)||'Autentificare eșuată.'); } },
  async bootstrap(){ const n=$('#bName').value.trim(), p=$('#bPin').value.trim();
    if(!n) return renderLogin('Completează numele.'); if(!/^\d{4,6}$/.test(p)) return renderLogin('PIN-ul are 4–6 cifre.'); if(p!==$('#bPin2').value.trim()) return renderLogin('Cele două PIN-uri diferă.');
    try{ const id=await DB.bootstrap(n,p); enter(await DB.login(id,p)); }catch(e){ renderLogin('Nu am putut crea administratorul: '+((e&&e.message)||e)); } },
  newVehicle(){ openVehicle(null); },
  openVehicle(t,e){ if(e) e.stopPropagation(); openVehicle(t.dataset.id); },
  closeModal(){ closeModal(); },
  edReload(){ if(!ed) return; const id=ed.v.id; closeModal(); if(S.vehicles.some(v=>v.id===id)) openVehicle(id); },
  carReload(){ const id=ui.carBase&&ui.carBase.id; closeModal(); if(id && S.cars.some(c=>c.id===id)) openCar(id); },
  empReload(){ const id=ui.empBase&&ui.empBase.id; closeModal(); if(id && empById(id)) openEmp(id); },
  delPass(t){ const p=ed.v.passengers.splice(+t.dataset.i,1)[0];
    const s=p.stop && ed.v.stops.find(x=>sk(x)===p.stop && !x.depot);
    if(s && !ed.v.passengers.some(x=>x.stop===p.stop) && confirm('Oprirea „'+s.name+'” nu mai are pasageri. O scot din rută?')){ ed.v.stops=ed.v.stops.filter(x=>x!==s); stopsChanged(true); }
    else{ edPass(); edRoute(); edSummary(); } },
  acPick(t){ const r=ed.ac[+t.dataset.i]; addStop({name:r.name,county:r.county,lat:r.lat,lng:r.lng}); const q=$('#locq'); if(q) q.focus(); },
  stopUp(t){ const i=+t.dataset.i, s=ed.v.stops; if(i>0 && !s[i].start && !s[i-1].start){ [s[i-1],s[i]]=[s[i],s[i-1]]; stopsChanged(false); } },
  stopDown(t){ const i=+t.dataset.i, s=ed.v.stops; if(i<s.length-1 && !s[i].start){ [s[i+1],s[i]]=[s[i],s[i+1]]; stopsChanged(false); } },
  delStop(t){ const s=ed.v.stops.splice(+t.dataset.i,1)[0]; ed.v.passengers.forEach(p=>{ if(p.stop===sk(s)) p.stop=''; }); stopsChanged(true); },
  addDepot(){ const d=F.destOf(ed.v); if(d.lat==null) return toast('Destinația nu are încă o poziție. Un administrator o stabilește în Setări.',true);
    if(ed.v.stops.some(s=>s.depot)) return toast('Depozitul este deja în rută.'); ed.v.stops.push({name:d.name||'Depozit',county:'',lat:d.lat,lng:d.lng,depot:true}); ed.pickFor=null; ed.locFor=null; stopsChanged(true); },
  addClick(){ ed.addByClick=!ed.addByClick; $('#edMap').style.cursor=ed.addByClick?'crosshair':''; edRoute(); },
  recalc(){ stopsChanged(false); },
  pickStart(){ ed.pickStart=!ed.pickStart; ed.pickFor=null; edRoute(); const q=$('#locq'); if(q && ed.pickStart) q.focus(); },
  setStart(t){ const st=ed.v.stops, s=st[+t.dataset.i]; st.forEach(x=>{ delete x.start; }); s.start=true; st.splice(st.indexOf(s),1); st.unshift(s); ed.pickStart=false; stopsChanged(true); },
  optimize(){ ed.v.stops=F.bestOrder(ed.v.stops); stopsChanged(true); toast('Opririle au fost puse în ordinea cea mai scurtă.'); },
  async saveVehicle(t){
    const v=ed.v; v.plate=F.plateFmt(v.plate); v.driver=String(v.driver||'').trim(); v.program=F.progCanon(v.program, v.project);
    const x=!!v.ext, pz=!!v.pers && !x; if(!pz) delete v.pers; delete v.check;
    if(x){ if(!F.carrier(v.carrierId)) return toast('Alege firma de transport.',true); v.seats=Number(v.seats)||0; if(!v.seats) return toast('Completează numărul de locuri pentru pasageri.',true); v.driverEmpId=''; v.driverPhone=String(v.driverPhone||'').trim(); delete v.itp; }
    else { delete v.ext; delete v.carrierId; delete v.driverPhone;
      if(pz){ v.seats=Number(v.seats)||0; if(!v.seats) return toast('Completează câte locuri are mașina pentru colegi.',true); if(!v.driver) return toast('Alege șoferul: angajatul care vine cu mașina personală.',true); delete v.itp; }
      else if(!v.plate) return toast('Alege numărul auto.',true); }
    if(!v.project) return toast('Alege proiectul.',true);
    if(!x && !pz && S.vehicles.some(o=>o.id!==v.id && !F.noReg(o) && F.plateId(o.plate)===F.plateId(v.plate)) && !confirm('Mașina '+v.plate+' este deja pe o altă rută. Salvez oricum?')) return;
    if(!conflictOk()) return;
    v.passengers=v.passengers.filter(p=>String(p.name||'').trim()).map(p=>Object.assign({name:p.name.trim(), stop:p.stop||''}, p.empId?{empId:p.empId}:{}));
    v.roundTrips=Number(v.roundTrips)||0; delete v.tripsPerDay; v.driverEmpId=v.driver?(v.driverEmpId||''):''; if(F.carOf(v)){ delete v.seats; delete v.itp; }
    // lista de angajati ramane sursa: localitati schimbate de pe ruta, soferul nou si localitatea soferului = punctul de plecare
    const start=v.stops.find(s=>s.start), es={};
    Object.keys(ed.empLoc).forEach(id=>{ const e=empById(id); if(e && v.passengers.some(p=>p.empId===id)) es[id]=Object.assign({}, e, {loc:ed.empLoc[id]}); });
    if(!x && v.driver && !v.driverEmpId){ const ex=S.emps.find(e=>e.project===v.project && F.norm(e.name)===F.norm(v.driver));
      if(ex) v.driverEmpId=ex.id; else { const ne={id:F.uid(), project:v.project, name:v.driver, loc:start?locOf(start):null, program:'', note:''}; es[ne.id]=ne; v.driverEmpId=ne.id; } }
    const dr=es[v.driverEmpId]||empById(v.driverEmpId);
    if(dr && start && (!locOf(dr.loc) || sk(dr.loc)!==sk(start))){
      if(locOf(dr.loc)){ if(!F.canEdit(dr.project)) return toast('Punctul de plecare diferă de localitatea șoferului, iar tu nu ai drept să modifici angajații din '+dr.project+'.',true);
        if(!confirm('Punctul de plecare al mașinii este '+start.name+', dar șoferul '+dr.name+' are în lista de angajați localitatea '+dr.loc.name+'. Schimb localitatea șoferului în '+start.name+'?')) return; }
      es[dr.id]=Object.assign({}, dr, {loc:locOf(start)}); }
    t.disabled=true; t.textContent='Se salvează…'; ed.saving=true;
    try{ if(ed.timer){ clearTimeout(ed.timer); runRoute(); } if(ed.pending) await ed.pending;
      const el=Object.values(es).filter(e=>F.canEdit(e.project)); if(el.length) await DB.bulkEmps(JSON.parse(JSON.stringify(el)));
      v.updatedAt=Date.now(); v.updatedBy=S.user.name; const before=S.vehicles.find(o=>o.id===v.id);
      await rentKeep(before, (x||pz)?'':v.plate);
      await DB.saveVehicle(JSON.parse(JSON.stringify(v)), ed.oldProject);
      if(F.isAdmin()){ const t0=ed.tariff||{}, has=!!F.extCost(v); if(x && ed.tariffDirty){ if(Number(t0.tVal)>0) await DB.saveCost('ext_'+v.id,{ext:true, tType:t0.tType||'km', tVal:Number(t0.tVal)}); else if(has) await DB.deleteCost('ext_'+v.id); } else if(!x && has) await DB.deleteCost('ext_'+v.id);
        const hp=!!F.persCost(v), c0=ed.card||{}; if(pz && ed.cardDirty){ if(c0.card || Number(c0.cardSum)>0) await DB.saveCost('pers_'+v.id,{pers:true, card:!!c0.card || Number(c0.cardSum)>0, cardSum:Number(c0.cardSum)||0}); else if(hp) await DB.deleteCost('pers_'+v.id); } else if(!pz && hp) await DB.deleteCost('pers_'+v.id); }
      closeModal(); toast('Salvat.'); }
    catch(e){ if(ed) ed.saving=false; t.disabled=false; t.textContent='Salvează'; fail(e); }
  },
  async delVehicle(){ const v=ed.v; if(!confirm(F.noReg(v)?'Șterg definitiv ruta '+F.vName(v)+(v.ext?' (transport extern)?':' (mașină personală)?'):'Șterg definitiv mașina '+v.plate+'? Citirile ei de kilometraj rămân în jurnal, dar nu vor mai fi afișate.')) return;
    try{ await rentKeep(S.vehicles.find(o=>o.id===v.id), ''); await DB.deleteVehicle({id:v.id, project:ed.oldProject}); if(F.isAdmin() && F.costOf('ext_'+v.id)) await DB.deleteCost('ext_'+v.id); if(F.isAdmin() && F.costOf('pers_'+v.id)) await DB.deleteCost('pers_'+v.id); closeModal(); toast('Mașina a fost ștearsă.'); }catch(e){ fail(e); } },
  toggleRoute(t){ ui.hidden[t.dataset.id]=!ui.hidden[t.dataset.id]; hartaDraw(); },
  mapEmp(){ ui.mapEmp=!ui.mapEmp; render(); },
  mapPinPick(t){ const r=(ui.mAc||[])[+t.dataset.i]; if(!r) return; ui.mapPin={name:r.name, county:r.county, lat:r.lat, lng:r.lng}; ui.mapDet={}; const ml=$('#mapLoc'); if(ml) ml.value=r.name; const a=$('#mapLocAcl'); if(a) a.classList.add('hidden'); hartaDraw(); },
  mapPinClear(){ ui.mapPin=null; ui.mapDet={}; const ml=$('#mapLoc'); if(ml) ml.value=''; hartaDraw(); },
  async mapDetour(t){ const v=S.vehicles.find(x=>x.id===t.dataset.id), pin=ui.mapPin; if(!v || !pin) return; const st=v.stops||[]; if(st.length<2) return toast('Ruta nu are un traseu calculat.',true);
    ui.mapDet=ui.mapDet||{}; ui.mapDet[v.id]={st:'run'}; hartaDraw();
    try{ const ins=pinInsert(st,pin), r=await F.route(ins.pts, S.settings.orsKey); let base={km:Number(v.routeKm)||0, min:Number(v.routeMin)||0};
      if(!(base.km>0) || r.src!==v.routeSrc){ const b0=await F.route(st.map(s=>({lat:s.lat, lng:s.lng})), S.settings.orsKey); base={km:b0.km, min:b0.min}; }
      if(ui.mapPin!==pin) return; const dkm=Math.max(0,r.km-base.km);
      ui.mapDet[v.id]={st:'ok', dkm, dmin:Math.max(0,r.min-base.min), day:dkm*2*F.trips(v), src:r.src, after:ins.after}; }
    catch(e){ if(ui.mapPin===pin) ui.mapDet[v.id]={st:'err'}; }
    if(ui.view==='harta' && ui.mapPin===pin) hartaDraw(); },
  extMap(t){ const cid=t.dataset.id||'', vid=t.dataset.v||''; ui.proj=''; ui.mf={prog:'', tr:cid||'ext', loc:'', seats:'', q:''}; S.vehicles.filter(v=>v.ext && (v.carrierId||'')===cid).forEach(v=>{ ui.hidden[v.id]=vid?v.id!==vid:false; }); ui.mapPin=null; ui.view='harta'; ui.dirty=false; render(); },
  mapReset(){ ui.mf={prog:'', tr:'', loc:'', seats:'', q:''}; render(); },
  async addLog(){
    const c=S.cars.find(x=>x.id===$('#lV').value), date=$('#lD').value, odo=Number($('#lO').value), lit=$('#lL').value, cost=$('#lC').value, note=$('#lN').value.trim();
    if(!c) return toast('Alege mașina.',true); if(!date) return toast('Completează data.',true);
    const vs=F.carRoutes(c,true).filter(v=>F.canEdit(v.project)), v=vs.find(x=>x.project===ui.proj)||vs[0]; if(!v) return toast('Nu ai drept să scrii citiri pentru această mașină.',true);
    if(lit==='' && cost===''){                                   /* doar km: citire de kilometraj pe masina, ca „+ km” din Masini */
      if(!(await odoSave(c, date, '', odo, '', note))) return; if(date<kmFrom()) ui.kmFrom=date.slice(0,7); ui.dirty=false; render(); return toast('Citirea de km a fost salvată.'); }
    if(date>F.today()) return toast('Data nu poate fi în viitor.',true);
    if($('#lO').value!=='' && !(odo>0)) return toast('Kilometrii de la bord trebuie să fie un număr mai mare ca zero.',true);
    if(!(Number(lit)>0) && !(Number(cost)>0)) return toast('Scrie litrii sau costul alimentării.',true);
    if(odo>0){ const good=F.odoAll(c).filter(x=>!x.ign), pv=good.filter(x=>x.date<date).pop(), nx=good.find(x=>x.date>date);
      if(pv && odo<pv.odo && !confirm('Kilometrajul introdus ('+F.num(odo)+') este mai mic decât citirea din '+F.fmtDate(pv.date)+' ('+F.num(pv.odo)+'). Dacă îl salvez așa, va fi ignorat în calcule. Salvez oricum?')) return;
      if(nx && odo>nx.odo && !confirm('Kilometrajul introdus ('+F.num(odo)+') este mai mare decât citirea din '+F.fmtDate(nx.date)+' ('+F.num(nx.odo)+'). Dacă îl salvez așa, va fi ignorat în calcule. Salvez oricum?')) return; }
    /* luna are deja fisier de alimentari pentru masina: litrii si costul lunii se iau din fisier, deci o alimentare scrisa de mana nu s-ar vedea nicaieri */
    const ymL=date.slice(0,7); let hasFile=false;
    if(F.isAdmin()){ try{ if(!DB.hasMonth(ymL)) await DB.loadMonths([ymL]); }catch(e){ console.error(e); } hasFile=S.fuel.some(f=>f.carId===c.id && f.month===ymL);
      if(hasFile && !(odo>0)) return toast('Mașina '+c.plate+' are deja fișier de alimentări pentru '+ymTxt(ymL)+': litrii și costul lunii se iau din fișier, deci alimentarea scrisă de mână nu s-ar aduna și nu ar apărea în listă. Dacă vrei doar kilometrajul, scrie km la bord și lasă litrii și costul goale.',true); }
    try{ await DB.saveLog({id:F.uid(), vehicleId:v.id, carId:c.id, project:v.project, date, odo:odo>0?odo:null, liters:lit===''?null:Number(lit), cost:cost===''?null:Number(cost), note, by:S.user.name, at:Date.now()});
      const old=date<kmFrom(); if(old) ui.kmFrom=date.slice(0,7);   /* o alimentare mai veche decat perioada afisata: lista se intinde pana la luna ei, ca sa se vada */
      ui.dirty=false; render(); toast('Alimentarea a fost adăugată.'+(old?' Lista arată acum citirile din '+ymTxt(date.slice(0,7))+' până azi.':'')+(hasFile?' Luna '+ymTxt(ymL)+' are fișier de alimentări pentru această mașină: din rândul acesta se folosește doar kilometrajul; litrii și costul se iau din fișier.':'')); }catch(e){ fail(e); } },
  async delReading(t){ const c=S.cars.find(x=>x.id===t.dataset.car); if(!c || !confirm('Șterg citirea de km din '+F.fmtDate(t.dataset.d)+' ('+c.plate+')?')) return; const log=(c.odoLog||[]).filter(x=>x.date!==t.dataset.d);
    try{ await DB.saveCarOdo(c.id, log); c.odoLog=log; toast('Citirea a fost ștearsă.'); render(); }catch(e){ fail(e); } },
  async delLog(t){ const l=S.logs.find(x=>x.id===t.dataset.id); if(!l || !confirm('Șterg '+(l.liters>0?'alimentarea':'citirea')+' din '+F.fmtDate(l.date)+'?')) return; try{ await DB.deleteLog(l); S.logs=S.logs.filter(x=>x.id!==l.id); render(); }catch(e){ fail(e); } },
  csvFlota(){ const rows=[['Proiect','Nr auto','Șofer','Pasageri','Nr pasageri','Locuri în mașină','Locuri libere','Rută','Program','Ore săpt. '+F.weekNo(wkDay()),'ITP','Minute pe sens','Km pe sens','Km tur-retur','Curse tur-retur pe zi','Km estimați pe an','Observații','Transport','Firmă','Telefon șofer','Responsabil proiect','Km reali pe lună (bord)','Km din rută pe lună','Diferență km %','Luna km de bord']];
    fleetRows().forEach(v=>rows.push([v.project,v.plate,v.driver,(v.passengers||[]).map(p=>p.name).join(', '),(v.passengers||[]).length,F.seatsOf(v),F.freeSeats(v),(v.stops||[]).map(s=>s.name).join(' - '),F.vehProg(v,wkDay()).name,F.vehProg(v,wkDay()).hours,F.noReg(v)?'':F.fmtDate(F.itpOf(v)),v.routeMin?Math.round(v.routeMin):'',dec(v.routeKm,1),dec(v.routeKm*2,1),F.trips(v),dec(F.kmYear(v),0),v.note,v.ext?'extern':(v.pers?'mașină personală':'propriu'),v.ext?carName(v):'',v.ext?(v.driverPhone||''):'',F.projResp(v.project).name||''].concat((c=>c?(c.sus?['',dec(c.kmE,0),'',ymTxt(c.ym)+' (km de bord greșiți)']:[dec(c.k.kmMonth,0),dec(c.kmE,0),dec(c.pct,1),ymTxt(c.ym)]):['','','',''])(F.kmCheck(v)))));
    download('flota_'+F.today()+'.csv',rows); },
  csvKm(){ const rows=[['Data','Ora','Nr auto','Km la bord','Km de la citirea dinainte','Litri','Consum l/100 km','Cost lei','Sursă','Ignorată în calcule','Observații','Introdus de']];
    kmFeed(kmCars().filter(x=>!ui.kmVehicle || x.c.id===ui.kmVehicle)).forEach(r=>rows.push([F.fmtDate(r.date),r.time||'',r.car.plate,r.odo||'',r.diff==null?'':r.diff,r.liters?dec(r.liters,2):'',dec(r.cons,1),r.cost?dec(r.cost,2):'',feedSrc(r),r.ign?'da':'',r.note,r.by]));
    download('km_alimentari_'+F.today()+'.csv',rows); },
  cancelCarInline(){ ed.newPlate=false; edPlate(); },
  async addCarInline(){ const plate=F.plateFmt(($('#newPlate')||{}).value), id=F.plateId(plate); if(id.length<3) return toast('Scrie numărul auto.',true);
    let c=S.cars.find(x=>x.id===id);
    if(!c){ c={id, plate, project:(ed.v && ed.v.project)||'', model:'', seats:7, itp:'', note:''}; try{ await DB.saveCar(c); }catch(e){ return fail(e); } if(!S.cars.some(x=>x.id===id)) S.cars.push(c); toast('Mașina a fost adăugată în registru. Completează locurile și ITP-ul în „Mașini”.'); }
    ed.v.plate=c.plate; ed.newPlate=false; edPlate(); edSummary(); },
  empPick(t){ const e=ed.emps[+t.dataset.k]; if(!e) return; ed.v.passengers.push({name:e.name, empId:e.id, stop:''}); const l=locOf(e.loc);
    if(l){ ed.pickFor=ed.v.passengers.length-1; ed.locFor=null; addStop(l); } else { edPass(); edSummary(); toast(e.name+' nu are localitate în lista de angajați. Apasă ✎ ca să o alegi.'); }
    const q=$('#paddq'); if(q) q.focus(); },
  passLoc(t){ const i=+t.dataset.i, p=ed.v.passengers[i], e=empById(p.empId); if(!e) return toast('Angajatul nu este vizibil pentru tine în lista de angajați.',true);
    if(!F.canEdit(e.project)) return toast('Nu ai drept să modifici angajații din proiectul '+e.project+'.',true);
    if(!confirm('Localitatea lui '+p.name+' se schimbă și în lista de angajați, nu doar pe această rută. Continui?')) return;
    ed.pickFor=i; ed.locFor=p.empId; ed.pickStart=false; edPass(); edRoute(); const q=$('#locq'); if(q) q.focus(); },
  drvPick(t){ const e=ed.drvs[+t.dataset.k]; if(!e) return; const v=ed.v; v.driver=e.name; v.driverEmpId=e.id; ed.autoDriver=false; const inp=$('#edLeft [data-f=driver]'); if(inp) inp.value=e.name; $('#dacl').classList.add('hidden');
    const l=locOf(e.loc), st=v.stops.find(s=>s.start); if(l && (!st || sk(st)!==sk(l))){ setStart(l); stopsChanged(true); } },
  newCar(){ openCar(null); },
  editCar(t){ openCar(t.dataset.id); },
  async saveCar(){
    const id0=$('.mb',modalEl).dataset.cid||null, plate=F.plateFmt($('#cPlate').value), adm0=F.isAdmin(), ren=!!id0 && adm0 && F.plateId(plate)!==id0, id=(id0 && !ren)?id0:F.plateId(plate);
    if(id.length<3) return toast('Completează numărul auto.',true);
    if((!id0 || ren) && S.cars.some(c=>c.id===id)) return toast('Mașina '+plate+' există deja în registru.',true);
    if(id0 && !conflictOk()) return;
    const prev=S.cars.find(c=>c.id===(id0||id))||{}, dn=String(ui.carDrv.name||'').trim(); let dl=ui.carDrv.empId?((S.emps.find(e=>e.id===ui.carDrv.empId)||{}).loc||ui.carDrv.loc||null):null, empSave=null;
    if(dn && !ui.carDrv.empId){ const proj=ui.carDrv.proj||($('#cDrvProj')||{}).value; if(!proj) return toast('Alege proiectul șoferului.',true);
      const ex=S.emps.find(e=>e.project===proj && F.norm(e.name)===F.norm(dn));
      if(ex){ ui.carDrv.empId=ex.id; dl=locOf(ex.loc)||ui.carDrv.newLoc||null; if(!locOf(ex.loc) && ui.carDrv.newLoc) empSave=Object.assign({}, ex, {loc:ui.carDrv.newLoc}); }
      else { empSave={id:F.uid(), project:proj, name:dn, loc:ui.carDrv.newLoc||null, program:'', note:''}; ui.carDrv.empId=empSave.id; dl=empSave.loc; } }
    else if(dn && ui.carDrv.empId && !locOf(dl) && ui.carDrv.newLoc){ const e0=empById(ui.carDrv.empId); if(e0 && F.canEdit(e0.project)){ empSave=Object.assign({}, e0, {loc:ui.carDrv.newLoc}); dl=ui.carDrv.newLoc; } }
    const car={id, plate:(id0 && !adm0)?prev.plate:plate, project:$('#cProj').value||'', model:$('#cModel').value.trim(), seats:Number($('#cSeats').value)||0, itp:$('#cItp').value||'', note:$('#cNote').value.trim(), cons:$('#cCons').value===''?null:Number($('#cCons').value), driver:dn, driverEmpId:dn?(ui.carDrv.empId||''):'', driverLoc:dn?dl:null};
    if(!car.seats) return toast('Completează numărul de locuri.',true);
    let cost=null;
    if(F.isAdmin()){ const n=x=>{ const v=$(x).value; return v===''?null:Number(v); }, rent=$('#cRent').checked; cost={kmContract:n('#kKm'), kmUnit:rent?'total':$('#kUnit').value, from:$('#kFrom').value||'', to:$('#kTo').value||'', costMonth:n('#kCost'), cardLimit:rent?null:n('#kCard')};
      if(rent){ if(!(cost.from && cost.to)) return toast('Completează perioada închirierii: de la și până la.',true); const rp=$('#rRepl').value||'';
        const clash=rp?S.cars.find(o=>o.id!==id && o.rent && o.replaces===rp && !(o.rentTo<cost.from || o.rentFrom>cost.to)):null; if(clash) return toast('În perioada aceasta, mașina aleasă este deja înlocuită de '+clash.plate+' ('+F.fmtDate(clash.rentFrom)+' – '+F.fmtDate(clash.rentTo)+').',true);
        Object.assign(car,{rent:true, rentFrom:cost.from, rentTo:cost.to, rentFirm:$('#rFirm').value.trim(), replaces:rp}); }
      else Object.assign(car,{rent:false, rentFrom:'', rentTo:'', rentFirm:'', replaces:''});
      if(cost.from && cost.to && cost.to<cost.from) return toast('Sfârșitul contractului este înaintea începutului.',true);
      if(cost.kmUnit==='total' && cost.kmContract && !(cost.from&&cost.to)) return toast('Pentru km pe toată perioada completează și datele contractului.',true);
      if(id0){ const out=rent?'':(($('#cOut')||{}).value||''), on=F.carVehicles(prev);
        if(out && out<F.today() && on.length) return toast('Mașina este încă pe '+(on.length===1?'ruta ':'rutele ')+on.map(v=>v.project+(v.driver?' '+v.driver:'')).join(', ')+'. Pune întâi altă mașină pe rută, apoi o scoți din flotă.',true);
        car.out=out; car.outNote=out?(($('#cOutNote')||{}).value||'').trim():''; } }
    if(ren){ if(!confirm('Corectez numărul auto din '+prev.plate+' în '+plate+'?\n\nContractul, alimentările din toate lunile, citirile de km și rutele mașinii trec pe numărul nou.')) return; F.KEEP.forEach(f=>{ if(car[f]===undefined && prev[f]!==undefined) car[f]=prev[f]; }); }
    car.updatedAt=Date.now(); car.updatedBy=S.user.name; if(ui.carBase) ui.carBase.saving=true;
    try{ if(empSave) await DB.bulkEmps([JSON.parse(JSON.stringify(empSave))]); if(ren) await DB.renameCar(id0, JSON.parse(JSON.stringify(car)), cost); else await DB.saveCar(car,cost); const n=await syncDriver(car, prev.driver||''); closeModal(); const rf=car.rent?S.cars.find(o=>o.id===car.replaces):null; toast((ren?'Numărul auto a fost corectat: '+plate+'. ':'Mașina a fost salvată.')+(n?' Șoferul a fost pus și pe ruta ei.':'')+(rf?' Între '+F.fmtDate(car.rentFrom)+' și '+F.fmtDate(car.rentTo)+' merge pe rutele mașinii '+rf.plate+'.':'')+((car.out && car.out<F.today())?' Mașina este acum la „Scoase din flotă”.':'')); render(); }catch(e){ if(ui.carBase) ui.carBase.saving=false; fail(e); } },
  carF(t){ ui.carF=ui.carF===t.dataset.x?'':t.dataset.x; render(); },
  cDrvLocPick(t){ const r=ui.cdl[+t.dataset.k]; ui.carDrv.newLoc={name:r.name, county:r.county, lat:r.lat, lng:r.lng}; carDrvInfo(); },
  cDrvLocClear(){ ui.carDrv.newLoc=null; carDrvInfo(); const q=$('#cDrvLoc'); if(q) q.focus(); },
  cDrvPick(t){ const e=ui.cDrvList[+t.dataset.k]; if(!e) return; ui.carDrv=Object.assign({}, ui.carDrv, {name:e.name, empId:e.id, loc:e.loc||null, newLoc:null}); $('#cDriver').value=e.name; $('#cDrvAcl').classList.add('hidden'); carDrvInfo(); },
  async delCar(){ const id=$('.mb',modalEl).dataset.cid, c=S.cars.find(x=>x.id===id); if(!c) return; const on=F.carVehicles(c), rp=S.cars.filter(r=>r.replaces===id), nf=S.fuel.filter(f=>f.carId===id).length;
    if(on.length) return toast('Mașina '+c.plate+' este încă pe '+(on.length===1?'ruta ':'rutele ')+on.map(v=>v.project+(v.driver?' '+v.driver:'')).join(', ')+'. Pune întâi altă mașină pe rută. Dacă mașina a plecat din flotă, completează „Scoasă din flotă” în loc să o ștergi.',true);
    if(rp.length) return toast('Mașina este trecută ca înlocuită de '+rp.map(r=>r.plate).join(', ')+'. Schimbă sau șterge întâi mașina închiriată.',true);
    if(!confirm('Șterg definitiv mașina '+c.plate+' din registru?\n\nȘtergerea este pentru mașini introduse din greșeală: mașina dispare și din Costuri, inclusiv din lunile trecute care nu sunt închise'+(nf?' (are alimentări încărcate din fișier)':'')+'.\nDacă a mers în flotă și a plecat, apasă Renunță și completează „Scoasă din flotă”.')) return;
    if(ui.carBase) ui.carBase.saving=true;
    try{ await DB.deleteCar(id); closeModal(); toast('Mașina a fost ștearsă din registru.'); }catch(e){ if(ui.carBase) ui.carBase.saving=false; fail(e); } },
  csvCars(){ const adm=F.isAdmin(), rows=[['Nr auto','Proiect','Marcă / model','Șofer implicit','Locuri','ITP','Km bord','Data citirii km','Proiect rută','Șofer pe rută','Km estimați pe an','Închiriată','Închiriată de la','Închiriată până la','Firma de închirieri','Înlocuiește mașina'].concat(adm?['Km contractuali pe an','Contract de la','Contract până la','Rată lunară lei','Limită card lei','Carburant luna curentă lei']:[]).concat(['Observații'])];
    carRows().forEach(c=>{ const vs=F.carRoutes(c,true), k=F.costOf(c.id)||{}, rf=F.rentFor(c);
      const od=F.odoLast(c); rows.push([c.plate,c.project||Array.from(new Set(vs.map(v=>v.project))).join(', '),c.model||'',c.driver||'',c.seats,F.fmtDate(c.itp),od?od.odo:'',od?F.fmtDate(od.date):'',vs.map(v=>v.project).join(', '),vs.map(v=>v.driver).join(', '),dec(vs.reduce((s,v)=>s+F.kmYear(v),0),0),c.rent?(F.rentState(c)==='predat'?'predată':'da'):'',c.rent?F.fmtDate(c.rentFrom):'',c.rent?F.fmtDate(c.rentTo):'',c.rent?(c.rentFirm||''):'',rf?rf.plate:''].concat(adm?[dec(F.kmContractYear(k),0),F.fmtDate(k.from),F.fmtDate(k.to),dec(k.costMonth,2),dec(k.cardLimit,2),dec(F.fuelThisMonth(c),2)]:[]).concat([c.note||''])); });
    download('masini_'+F.today()+'.csv',rows); },
  empFree(){ ui.empFree=!ui.empFree; render(); },
  newEmp(){ openEmp(null); },
  assignOpen(t){ openAssign(t.dataset.id); },
  async assignDo(t){ const e=empById(t.dataset.id), v=S.vehicles.find(x=>x.id===t.dataset.v); if(!e || !v) return;
    { const blk=S.vehicles.find(o=>o.id!==v.id && (o.passengers||[]).some(q=>q.empId===e.id) && !F.canEdit(o.project)); if(blk) return toast(e.name+' este acum pe '+F.vName(blk)+' ('+blk.project+'), iar tu nu ai drept să modifici rutele din acel proiect.',true); }
    if(F.seatsOf(v)>0 && F.freeSeats(v)<=0 && !confirm(F.vName(v)+' nu mai are locuri libere ('+F.occupied(v)+' ocupate din '+F.seatsOf(v)+'). Îl pun oricum?')) return;
    $$('#asList button').forEach(b=>{ b.disabled=true; }); t.textContent='Se calculează ruta…';
    try{ const r=await assignEmp(e, v.id), l=locOf(e.loc), nv=r.v, dk=(nv.routeKm||0)-r.km0; closeModal();
      toast(e.name+' este acum pe '+F.vName(nv)+'.'+(r.ins?' Oprire nouă: '+l.name+(r.after?', după '+r.after:'')+'. Ruta are '+F.num(nv.routeKm,1)+' km pe sens'+(r.km0>0?' ('+(dk>=0?'+':'')+F.num(dk,1)+' km)':'')+'.'+(nv.routeSrc==='linie'?' Traseul este estimat în linie dreaptă, pentru că serviciul de trasee nu a răspuns.':''):r.has?' Ruta avea deja oprire în '+l.name+'.':' Nu are localitate, deci ruta a rămas la fel.')+(r.from.length?' A fost scos de pe '+r.from.join(', ')+'.':'')); render(); }
    catch(err){ fail(err); if($('#asList')) openAssign(e.id); } },
  async assignOff(t){ const e=empById(t.dataset.id), cur=e&&F.empCar(e.id); if(!e || !cur || !cur.v) return; if(!confirm('Scot pe '+e.name+' de pe '+cur.plate+'? Dacă oprirea lui rămâne fără pasageri, iese din rută și traseul se recalculează.')) return;
    $$('#asList button').forEach(b=>{ b.disabled=true; }); t.textContent='Se salvează…';
    try{ await assignEmp(e, null); closeModal(); toast(e.name+' a fost scos de pe '+cur.plate+'.'); render(); }catch(err){ fail(err); if($('#asList')) openAssign(e.id); } },
  editEmp(t){ openEmp(t.dataset.id); },
  eLocPick(t){ const r=ui.eAc[+t.dataset.i]; ui.emp.loc={name:r.name, county:r.county, lat:r.lat, lng:r.lng}; empLoc(); },
  eLocClear(){ ui.emp.loc=null; empLoc(); const q=$('#eLoc'); if(q) q.focus(); },
  saveEmpCar(t){ return act.saveEmp(t, true); },
  async saveEmp(t, next){ const e=ui.emp; e.name=$('#eName').value.trim(); e.project=$('#eProj').value; e.note=$('#eNote').value.trim(); { const pk=$('#ePk').value; e.program=pk==='__x'?F.progCanon($('#eProg').value, e.project):pk; }
    if(!e.name) return toast('Completează numele.',true); if(!e.project) return toast('Alege proiectul.',true);
    { const tw=S.emps.filter(x=>x.id!==e.id && x.project===e.project && F.norm(x.name)===F.norm(e.name)); if(tw.length && !confirm('Există deja '+tw[0].name+' în '+e.project+' ('+tw.map(x=>x.loc?x.loc.name:'fără localitate').join(', ')+').\n\nApasă OK doar dacă este o altă persoană cu același nume.')) return; }
    if(ui.empBase && !conflictOk()) return;
    if(!e.id) e.id=F.uid(); e.updatedAt=Date.now(); e.updatedBy=S.user.name; if(ui.empBase) ui.empBase.saving=true;
    try{ await DB.saveEmp(JSON.parse(JSON.stringify(e)), ui.empOld); closeModal();
      if(next===true){ const cp=JSON.parse(JSON.stringify(e)), ex=empById(e.id); if(ex) Object.assign(ex,cp); else S.emps.push(cp); render(); openAssign(e.id); return; }
      const oc=F.empCar(e.id); toast((oc&&oc.v)?'Angajat salvat. Dacă i-ai schimbat localitatea, ruta mașinii '+oc.plate+' apare „de actualizat” în Flotă.':'Angajat salvat.'); }catch(err){ if(ui.empBase) ui.empBase.saving=false; fail(err); } },
  async delEmp(){ const e=ui.emp, v=F.empCar(e.id); if(!confirm('Șterg angajatul '+e.name+'?'+(v?' Rămâne trecut ca '+v.role+' pe '+v.plate+', dar fără legătură cu lista de angajați.':''))) return;
    if(ui.empBase) ui.empBase.saving=true;
    try{ await DB.deleteEmp({id:e.id, project:ui.empOld}); closeModal(); toast('Angajat șters.'); }catch(err){ if(ui.empBase) ui.empBase.saving=false; fail(err); } },
  csvEmps(){ const rows=[['Nume','Proiect','Localitate','Județ','Program de lucru','Ore săpt. '+F.weekNo(wkDay()),'Mașină','Rol','Șoferul mașinii','Vine cu mașina personală','Observații','Responsabil proiect']];
    empRows().forEach(e=>{ const v=F.empCar(e.id); rows.push([e.name,e.project,e.loc?e.loc.name:'',e.loc?e.loc.county:'',e.program||'',F.progInfo(e.program,wkDay(),e.project).hours,v?v.plate:'',v?v.role:'',v?(v.driver||''):'',(v && v.v && v.v.pers && v.role==='șofer')?'da':'',e.note||'',F.projResp(e.project).name||'']); });
    download('angajati_'+F.today()+'.csv',rows); },
  reload(){ location.reload(); },
  jrReload(){ if(ui.jr){ ui.jr.rows=null; } render(); },
  async bkExport(t){ if(!F.isAdmin()) return; const lbl=t.textContent; t.disabled=true; t.textContent='Se pregătește…';
    try{ const b=await bkMake(), c=bkCount(b), wb=await bkWorkbook(b); saveBlob('dsv-fleet-copie-'+F.today()+'.xlsx', new Blob([await wb.xlsx.writeBuffer()],{type:XLSX_MIME}));
      toast('Copia de siguranță a fost descărcată: '+bkLine(c)+'.'); await DB.saveSettings(Object.assign({}, S.settings, {bk:{at:Date.now(), by:S.user.name, docs:c.docs+(b.users||[]).length}})); const bi=$('#bkInfo'); if(bi) bi.innerHTML=bkInfo(); }
    catch(e){ fail(e); } t.disabled=false; t.textContent=lbl; },
  async bkRestore(t){ const x=ui.bk; if(!x || !F.isAdmin()) return; t.disabled=true; t.textContent='Se restaurează…'; $$('[data-act=closeModal]',modalEl).forEach(b=>{ b.disabled=true; });
    const pg=$('#bkProg'); pg.innerHTML='<div class="prog"><i></i></div><div class="small" id="bkTxt">Se scriu datele…</div>';
    try{ const r=await DB.importAll(x.b, (a,n)=>{ const i=$('.prog i',pg); if(i) i.style.width=Math.round(a/n*100)+'%'; const tx=$('#bkTxt'); if(tx) tx.textContent='Se scriu datele: '+F.num(a)+' din '+F.num(n); });
      const res=F.num(r.set)+' documente scrise, '+F.num(r.del)+' șterse'+(r.same?', '+F.num(r.same)+' erau deja la fel':'');
      logChange({kind:'copie de siguranță', op:'import', ref:'', label:'Restaurare', what:'date restaurate din copia din '+(x.b.at?F.fmtDate(String(x.b.at).slice(0,10)):'fișier')+': '+res});
      ui.bk=null; ui.jr=null; ui.dirty=false; closeModal(); toast('Restaurare încheiată: '+res+'. Datele sunt cele din copie.'); render(); }
    catch(e){ $$('[data-act=closeModal]',modalEl).forEach(b=>{ b.disabled=false; }); t.disabled=false; t.textContent='Restaurează'; const tx=$('#bkTxt'); if(tx) tx.textContent='Restaurarea s-a oprit înainte de final. Datele sunt acum amestecate: o parte din fișier, o parte de dinainte. Pornește din nou restaurarea cu același fișier; continuă de unde a rămas.'; fail(e); } },
  csvJurnal(){ const rows=[['Data și ora','Utilizator','Fel','Operațiune','Element','Proiect','Modificare']]; jrRows().forEach(r=>rows.push([jtime(r.at), r.by||'', r.kind||'', r.op||'', r.label||'', jpj(r), r.what||''])); download('jurnal_'+F.today()+'.csv', rows); },
  kmOnly(){ ui.kmOnly=!ui.kmOnly; render(); },
  kmFromClear(){ ui.kmFrom=''; ui.dirty=false; render(); },
  chkOnly(){ ui.chkOnly=!ui.chkOnly; render(); },
  staleOnly(){ ui.staleOnly=!ui.staleOnly; render(); },
  carOnly(){ ui.carOnly=!ui.carOnly; render(); },
  overOnly(){ ui.overOnly=!ui.overOnly; render(); },
  todo(t){ const k=t.dataset.k; if(k==='dest') return retargetRoutes(); ui.proj=''; ui.q=''; ui.fprog=''; ui.chkOnly=ui.kmOnly=ui.staleOnly=ui.carOnly=ui.overOnly=false; ui.dirty=false;
    if(k==='itp' || k==='rent' || k==='ctr'){ ui.view='masini'; ui.qc=''; ui.carF=k; }
    else if(k==='emp'){ ui.view='angajati'; ui.qe=''; ui.eprog=''; ui.empFree=true; }
    else if(k==='tur'){ ui.view='angajati'; ui.qe=''; ui.eprog='T?'; ui.empFree=false; }
    else if(k==='close'){ ui.view='costuri'; ui.cm=F.prevMonth(F.today().slice(0,7)); }
    else if(k==='bk'){ ui.view='setari'; ui.toBk=true; }
    else { ui.view='flota'; ui[{chk:'chkOnly', km:'kmOnly', stale:'staleOnly', car:'carOnly', over:'overOnly'}[k]]=true; }
    render(); },
  edType(t){ const k=t.dataset.x, v=ed.v, cur=v.ext?'1':(v.pers?'2':'0'); if(ed.ro || cur===k) return;
    const n=F.seatsOf(v), keepDrv=(cur!=='1' && k!=='1'), drv=keepDrv?{driver:v.driver, driverEmpId:v.driverEmpId}:{driver:'', driverEmpId:''};
    delete v.ext; delete v.pers; delete v.carrierId; delete v.driverPhone; delete v.seats;
    if(k==='1'){ v.ext=true; v.seats=n?Math.max(1,n-(S.settings.driverSeat?1:0)):''; } else if(k==='2'){ v.pers=true; v.seats=4; }
    v.plate=''; Object.assign(v, drv); ed.autoDriver=false; ed.newPlate=false; edHead(); edPass(); edRoute(); edSummary(); },
  async newCarrier(t){ const name=prompt('Numele firmei de transport:',''); if(!name || !name.trim()){ t.value=ed.v.carrierId||''; return; }
    const c={id:F.uid(), name:name.trim(), contact:'', phone:''}, st=Object.assign({}, S.settings, {carriers:(S.settings.carriers||[]).concat([c])});
    try{ await DB.saveSettings(st); if(!F.carrier(c.id)) S.settings=st; ed.v.carrierId=c.id; edHead(); toast('Firma a fost adăugată. Contactul și telefonul se completează în Setări.'); }catch(e){ t.value=ed.v.carrierId||''; fail(e); } },
  addDestRow(){ ui.dirty=true; const x={id:F.uid(), name:'', lat:null, lng:null}; ui.dests.push(x); ui.destSel=x.id; destDraw(); const r=$('#sDest').lastElementChild; r.scrollIntoView({block:'nearest'}); r.querySelector('[data-k=dname]').focus(); },
  delDestRow(t){ const id=t.closest('[data-did]').dataset.did, x=ui.dests.find(q=>q.id===id), used=$$('#sResp [data-rp]').filter(r=>r.dataset.dest===id).length; ui.dirty=true; ui.dests=ui.dests.filter(q=>q.id!==id); if(ui.destSel===id) ui.destSel='main'; destDraw();
    if(used) toast((used===1?'Un proiect avea':used+' proiecte aveau')+' destinația „'+((x&&x.name)||'fără nume')+'”; '+(used===1?'trece':'trec')+' pe destinația principală.'); },
  addProjRow(){ ui.dirty=true; const q=$('#sProjQ'); if(q) q.value=''; $('#sResp').insertAdjacentHTML('beforeend', projRow('')); respSync(); const r=$('#sResp').lastElementChild; r.scrollIntoView({block:'nearest'}); r.querySelector('input').focus(); },
  addRespRow(){ ui.dirty=true; $('#sRespP').insertAdjacentHTML('beforeend', respRow({})); respSync(); const r=$('#sRespP').lastElementChild; r.scrollIntoView({block:'nearest'}); r.querySelector('input').focus(); },
  delRespRow(t){ ui.dirty=true; t.closest('[data-rid]').remove(); respSync(); },
  /* bifarea unui proiect la un responsabil; proiectul are un singur responsabil, deci se scoate de la ceilalti */
  delProjRow(t){ const r=t.closest('[data-rp]'), p=r.dataset.rp;
    if(p && (S.vehicles.some(v=>v.project===p) || S.emps.some(e=>e.project===p))) return toast('Proiectul '+p+' are mașini sau angajați. Mută-i întâi în alt proiect.',true);
    if($$('#sResp [data-rp]').length<=1) return toast('Trebuie cel puțin un proiect.',true);
    ui.dirty=true; const code=p || ((r.querySelector('[data-k=code]')||{}).value||'').trim(), gone=[]; r.remove();
    /* un responsabil care raspundea doar de proiectul sters iese si el din lista (ca inainte, cand responsabilul era scris pe randul proiectului) */
    if(code) $$('#sRespP [data-rid]').forEach(x=>{ const ps=x.dataset.ps?x.dataset.ps.split('|'):[]; if(ps.length===1 && ps[0]===code){ gone.push(x.querySelector('[data-k=name]').value.trim()); x.remove(); } });
    respSync(); if(gone.filter(Boolean).length) toast('Proiectul '+code+' a fost scos din listă, împreună cu responsabilul lui ('+gone.filter(Boolean).join(', ')+'), care nu mai răspundea de alt proiect.'); },
  addShiftRow(){ ui.dirty=true; $('#sShift').insertAdjacentHTML('beforeend', shiftRow({id:F.uid(), name:'', hours:'', rot:true}, null)); shiftTeams(); $('#sShift').lastElementChild.querySelector('input').focus(); },
  delShiftRow(t){ if($$('#sShift [data-sid]').length<=1) return toast('Trebuie cel puțin un schimb.',true); ui.dirty=true; t.closest('[data-sid]').remove(); shiftTeams(); },
  addCarrierRow(){ ui.dirty=true; $('#sCar').insertAdjacentHTML('beforeend', carrierRow({id:F.uid(), name:'', contact:'', phone:''})); const r=$('#sCar').lastElementChild; if(r) r.querySelector('input').focus(); },
  delCarrierRow(t){ const r=t.closest('[data-cid]'), n=S.vehicles.filter(v=>v.ext && v.carrierId===r.dataset.cid).length; if(n) return toast('Firma are '+n+(n===1?' rută':' rute')+' în Flotă. Mută-le întâi pe altă firmă sau șterge-le.',true); ui.dirty=true; r.remove(); },
  wk(t){ const d=+t.dataset.d; ui.wk=d?((ui.wk||0)+d):0; render(); },
  fuelDetail(t){ openFuel(t.dataset.id); },
  openOdo(t){ openOdo(t.dataset.id); },
  editOdoRead(t){ openOdo($('.mb',modalEl).dataset.cid, t.dataset.d||''); },
  async saveOdoRead(){ const mb=$('.mb',modalEl), id=mb.dataset.cid, old=mb.dataset.edit||'', c=S.cars.find(x=>x.id===id); if(!c) return;
    if(await odoSave(c, $('#oDate').value, $('#oTime').value||'', Number($('#oKm').value), old, undefined)){ toast(old?'Citirea a fost modificată.':'Citirea a fost salvată.'); openOdo(id); render(); } },
  async delOdoRead(t){ const id=$('.mb',modalEl).dataset.cid, c=S.cars.find(x=>x.id===id); if(!c || !confirm('Șterg citirea din '+F.fmtDate(t.dataset.d)+'?')) return;
    const log=(c.odoLog||[]).filter(x=>x.date!==t.dataset.d);
    try{ await DB.saveCarOdo(id, log); (S.cars.find(x=>x.id===id)||{}).odoLog=log; toast('Citirea a fost ștearsă.'); openOdo(id); render(); }catch(e){ fail(e); } },
  async saveOdo(t){ const id=t.dataset.id, ym=ui.cm, f=S.fuel.find(x=>x.carId===id && x.month===ym), ch=$$('input.odo',modalEl).filter(i=>i.value!==i.dataset.old);
    if(!ch.length) return toast('Nu ai schimbat niciun kilometraj.',true);
    if(ch.some(i=>i.value!=='' && !(Number(i.value)>0))) return toast('Kilometrajul trebuie să fie un număr mai mare ca zero.',true);
    const val=i=>i.value===''?null:Number(i.value); t.disabled=true;
    try{ if(f){ const d=JSON.parse(JSON.stringify(f)); ch.forEach(i=>{ const it=d.items[+i.dataset.oix]; if(!it) return; if(it.odo0===undefined) it.odo0=(it.odo==null?null:it.odo); it.odo=val(i); }); d.editAt=Date.now(); d.editBy=S.user.name; await DB.saveFuel([d]); const ix=S.fuel.findIndex(q=>q.id===d.id); if(ix>=0) S.fuel[ix]=d; }
      else for(const i of ch){ const l=S.logs.find(x=>x.id===i.dataset.olog); if(!l) continue; const n=Object.assign({}, l, {odo:val(i)}); if(n.odo0===undefined) n.odo0=(l.odo==null?null:l.odo); await DB.saveLog(n); const ix=S.logs.findIndex(q=>q.id===n.id); if(ix>=0) S.logs[ix]=n; }
      toast(ch.length===1?'Kilometrajul a fost corectat.':'Kilometrajele au fost corectate.'); openFuel(id); render(); }catch(e){ t.disabled=false; fail(e); } },
  async delFuel(){ const id=$('.mb',modalEl).dataset.fid; if(!confirm('Șterg alimentările încărcate pentru această mașină și lună?')) return; try{ await DB.deleteFuel(id); closeModal(); toast('Alimentările au fost șterse.'); }catch(e){ fail(e); } },
  csvCosts(){ const ym=ui.cm, rows=[['Luna','Nr auto','Șofer','Rată lunară lei','Km estimați','Consum l/100 km','Carburant estimat lei','Carburant real lei','Litri reali','Sursa','Diferență lei','Cost total estimat lei','Cost total real lei','Km reali pe lună','Diferență km %','Km de bord parcurși','De la','Până la','Zile lucrătoare între citiri','Consum real l/100 km','Preț real lei/l','Diferență din km lei','Diferență din consum lei','Diferență din preț lei','Diferență din rezervor lei','Oameni transportați','Cost pe om lei','Km luați din','Citiri de km ignorate','Închiriată','Parte din lună în care a mers %']];
    costRows(ym).forEach(x=>rows.push([ymTxt(ym),x.c.plate,x.drv||'',dec(x.rate,2),dec(x.km,0),dec(x.cons,1),dec(x.est,2),x.has?dec(x.r.cost,2):'',x.has?dec(x.r.liters,2):'',x.r.src,x.diff==null?'':dec(x.diff,2),dec(x.rate+x.est,2),x.has?dec(x.rate+x.r.cost,2):'',x.k.ok?dec(x.k.kmMonth,0):'',x.kd==null?'':dec(x.kd,1),x.k.ok?dec(x.k.km,0):'',x.k.ok?F.fmtDate(x.k.from):'',x.k.ok?F.fmtDate(x.k.to):'',x.k.ok?x.k.wd:'',(x.k.ok&&x.k.cons)?dec(x.k.cons,2):'',x.pR?dec(x.pR,2):'',x.sp?dec(x.sp.km,2):'',x.sp?dec(x.sp.cons,2):'',x.sp?dec(x.sp.price,2):'',x.sp?dec(x.sp.stock,2):'',x.ppl,(x.ppl>0&&x.tot>0)?dec(x.tot/x.ppl,2):'',x.k.ok?'bord':(x.byEst?'estimare (km de bord greșiți)':''),x.k.ign||'',x.rent?'da':'',dec(x.sh*100,0)]));
    const pr=persRows(ym); if(pr.length){ rows.push([]); rows.push(['Mașini personale ale angajaților']); rows.push(['Luna','Șofer','Nr auto','Proiect','Colegi luați','Card de carburant','Sumă card lei','Oameni transportați','Cost pe om lei']); pr.forEach(x=>rows.push([ymTxt(ym),x.v.driver||'',x.v.plate||'',x.v.project,(x.v.passengers||[]).length,x.card?'da':'nu',dec(x.sum,2),x.ppl,(x.ppl>0&&x.sum>0)?dec(x.sum/x.ppl,2):''])); }
    const xr=extRows(ym); if(xr.length){ rows.push([]); rows.push(['Transport extern']); rows.push(['Luna','Firmă','Rută','Proiect','Șofer','Tarif','Km estimați','Cost estimat lei','Facturat lei','Diferență lei','Pasageri','Cost pe om lei','Traseu','Km pe sens','Minute pe sens','Curse tur-retur pe zi']);
      xr.forEach(x=>{ rows.push([ymTxt(ym),x.c.name,'toate rutele','','','',dec(x.km,0),dec(x.est,2),x.inv==null?'':dec(x.inv,2),x.diff==null?'':dec(x.diff,2),x.vs.reduce((t,r)=>t+F.people(r.v),0),(q=>q.n>0&&q.c>0?dec(q.c/q.n,2):'')({n:x.vs.reduce((t,r)=>t+F.people(r.v),0), c:x.inv!=null?x.inv:x.est})]); x.vs.forEach(r=>rows.push([ymTxt(ym),x.c.name,extLabel(r.v),r.v.project,r.v.driver||'',tariffTxt(r.k),dec(r.km,0),r.est==null?'':dec(r.est,2),'','',F.people(r.v),(r.est&&F.people(r.v))?dec(r.est/F.people(r.v),2):'',(r.v.stops||[]).map(s=>s.name).join(' - '),dec(r.v.routeKm,1),r.v.routeMin?Math.round(r.v.routeMin):'',F.trips(r.v)])); }); }
    download('costuri_'+ym+'.csv',rows); },
  async closeMonth(t){ const ym=ui.cm; if(!F.isAdmin() || F.closedOf(ym) || !(ym<F.today().slice(0,7))) return;
    if(!confirm('Închid luna '+ymTxt(ym)+'?\n\nEstimarea ei rămâne cea de acum: zilele lucrătoare, ratele, km din rute, consumul, prețul carburantului și oamenii din mașini. Alimentările și km reali se pot completa și după.\nO poți redeschide oricând.')) return;
    t.disabled=true; try{ await DB.saveClose(ym, closeDoc(ym)); toast('Luna '+ymTxt(ym)+' a fost închisă.'); render(); }catch(e){ t.disabled=false; fail(e); } },
  async openMonth(t){ const ym=ui.cm; if(!F.isAdmin() || !F.closedOf(ym)) return; if(!confirm('Redeschid luna '+ymTxt(ym)+'?\n\nEstimarea păstrată la închidere se șterge și luna se calculează din nou din rutele, prețul și oamenii de azi.')) return;
    t.disabled=true; try{ await DB.deleteClose(ym); toast('Luna '+ymTxt(ym)+' a fost redeschisă.'); render(); }catch(e){ t.disabled=false; fail(e); } },
  async tpl(t){ try{ await makeTemplate(t.dataset.k); }catch(e){ fail(e); } },
  async doImport(t){ const im=ui.imp, good=i=>i.st==='new'||i.st==='upd'; if(im.items.some(i=>i.st==='ask')) return; let ok=im.items.filter(good).map(i=>i.obj);
    if(im.k==='emps'){ const by={}; ok.forEach(o=>{ by[o.id]=o; }); ok=Object.values(by); } t.disabled=true; t.textContent='Se importă…';
    try{ if(im.k==='fuel'){ const g=fuelGroups(im.items.filter(good)); g.forEach(x=>{ x.items.sort((p,q)=>p.date<q.date?-1:1); x.liters=x.items.reduce((s,i)=>s+i.liters,0); x.cost=x.items.reduce((s,i)=>s+i.cost,0); x.at=Date.now(); x.by=S.user.name;
          const old=S.fuel.find(f=>f.id===x.id); if(old) x.items.forEach(i=>{ const o=(old.items||[]).find(q=>q.odo0!==undefined && q.date===i.date && Math.abs((Number(q.liters)||0)-i.liters)<0.005 && Math.abs((Number(q.cost)||0)-i.cost)<0.005 && (q.odo0==null?i.odo==null:Number(q.odo0)===i.odo)); if(o){ i.odo0=o.odo0; i.odo=o.odo; } }); });
        await DB.saveFuel(g); ui.cm=g.map(x=>x.month).sort().pop(); }
      else if(im.k==='emps'){ /* angajatii la care fisierul nu schimba nimic nu se mai scriu inca o data */
        const sig=e=>JSON.stringify([e.project, e.name, e.loc?[e.loc.name, e.loc.county, e.loc.lat, e.loc.lng]:null, e.note||'', e.program||'']), chg=ok.filter(o=>{ const ex=empById(o.id); return !ex || sig(ex)!==sig(o); });
        if(chg.length) await DB.bulkEmps(chg); const pl=(im.routes!==false)?(im.plans||[]).filter(p=>!p.err):[]; if(pl.length){ const nr=await importRoutes(pl, ok, (i,n)=>{ t.textContent='Se calculează rutele… '+i+' din '+n; }); closeModal(); ui.chkOnly=false; toast('Import terminat: '+ok.length+(ok.length===1?' angajat':' angajați')+' și '+nr+(nr===1?' rută de verificat în Flotă.':' rute de verificat în Flotă.')); render(); return; } }
      else if(im.k==='projs'){ const chg=ok.filter(o=>!im.items.find(i=>i.obj===o).same), add=im.items.filter(i=>(i.st==='new') && i.obj).map(i=>i.obj.code);
        if(!chg.length && !ok.some(o=>o.name && o.phone && (S.settings.projects||[]).some(pp=>{ const r=F.projResp(pp); return r.name && F.norm(r.name)===F.norm(o.name) && String(r.phone||'').replace(/\D/g,'')!==String(o.phone).replace(/\D/g,''); }))){ closeModal(); toast('Nimic de schimbat: proiectele și responsabilii din fișier sunt deja în Setări.'); return; }
        const info=Object.assign({}, S.settings.projInfo||{}); chg.forEach(o=>{ if(o.name) info[o.code]={name:o.name, phone:o.phone||''}; else delete info[o.code]; });
        /* telefonul scris in fisier la un responsabil ajunge la toate proiectele lui, si la cele care nu sunt in fisier */
        const tk=t=>String(t||'').replace(/\D/g,''), ph={}; ok.forEach(o=>{ if(o.name && o.phone){ const k=F.norm(o.name); ph[k]=(ph[k]===undefined || tk(ph[k])===tk(o.phone))?o.phone:null; } });
        Object.keys(info).forEach(pp=>{ const r=info[pp], v=r&&r.name?ph[F.norm(r.name)]:null; if(v && tk(r.phone)!==tk(v)) info[pp]={name:r.name, phone:v}; });
        await DB.saveSettings(Object.assign({}, S.settings, {projects:(S.settings.projects||[]).concat(add), projInfo:info}));
        closeModal(); ui.dirty=false; toast('Import terminat: '+add.length+(add.length===1?' proiect nou':' proiecte noi')+', '+(chg.length-add.length)+' cu responsabil schimbat.'); render(); return; }
      else await DB.bulkCars(ok);
      closeModal(); toast('Import terminat: '+ok.length+(ok.length===1?' rând.':' rânduri.')); if(im.k==='fuel') render(); }
    catch(e){ t.disabled=false; t.textContent='Reîncearcă importul'; fail(e); } },
  newUser(){ openUser(null); },
  editUser(t){ openUser(t.dataset.id); },
  async saveUser(){
    const id=$('.mb',modalEl).dataset.uid||null, name=$('#uName').value.trim(), pin=$('#uPin').value.trim();
    if(!name) return toast('Completează numele.',true);
    if(pin ? !/^\d{4,6}$/.test(pin) : !id) return toast('PIN-ul are 4–6 cifre.',true);
    if(S.users.some(u=>u.id!==id && F.norm(u.name)===F.norm(name))) return toast('Există deja un utilizator cu acest nume.',true);
    const u={ id:id||(DB.newUserId?DB.newUserId():F.uid()), name, role:$('#uRole').value, projects:$$('.uProj',modalEl).filter(c=>c.checked).map(c=>c.value), active:$('#uActive').checked };
    try{ await DB.saveUser(u,pin||null); closeModal(); toast('Utilizator salvat.'); }catch(e){ fail(e); } },
  sAcPick(t){ const r=ui.sAc[+t.dataset.i]; setMap.setView([r.lat,r.lng],13,NA); $('#sAcl').classList.add('hidden'); $('#sLoc').value=r.name; },
  async saveSettings(){
    const prow=$$('#sResp [data-rp]').map(r=>({r, code:r.dataset.rp || r.querySelector('[data-k=code]').value.trim()})).filter(x=>x.code);
    const dupe=prow.find((x,i)=>prow.findIndex(y=>y.code.toLowerCase()===x.code.toLowerCase())!==i); if(dupe) return toast('Proiectul „'+dupe.code+'” apare de două ori.',true);
    const projects=prow.map(x=>x.code);
    if(!projects.length) return toast('Trebuie cel puțin un proiect.',true);
    const bad=projects.find(p=>!/^[A-Za-z0-9 _-]{1,20}$/.test(p)); if(bad) return toast('Cod de proiect nepermis: „'+bad+'”. Folosește doar litere, cifre, spațiu, - sau _.',true);
    const lost=S.settings.projects.filter(p=>!projects.includes(p) && (S.vehicles.some(v=>v.project===p) || S.emps.some(e=>e.project===p)));
    if(lost.length) return toast('Proiectul '+lost.join(', ')+' are mașini sau angajați. Mută-i întâi în alt proiect.',true);
    const gv=(r,k)=>r.querySelector('[data-k='+k+']').value.trim(), projInfo={};
    /* programele de lucru: cel implicit si cele proprii ale proiectelor, doar cele deschise in formular (celelalte raman neschimbate) */
    shRead(); const cfgs={}, renE=[], renV=[], ownAfter=p=>projects.includes(p) && (ui.shEd[p]?ui.shEd[p].own:!!F.ownShifts(p));
    for(const sc of Object.keys(ui.shEd)){ const st=ui.shEd[sc], lbl=sc?' (programul proiectului '+sc+')':''; if(sc && !projects.includes(sc)) continue; if(sc && !st.own){ cfgs[sc]=null; continue; }
      const srow=st.rows.map(x=>({id:x.id, name:String(x.name||'').trim(), hours:F.hrsKey(x.hours), rot:!!x.rot, team:Number(x.team)})).filter(x=>x.name||x.hours);
      if(!srow.length) return toast('Trebuie cel puțin un schimb'+lbl+'.',true);
      if(srow.some(x=>!x.name || x.hours.length!==11)) return toast('Fiecare schimb are nevoie de un nume și de ore scrise ca 06:00-14:30'+lbl+'.',true);
      if(srow.some((x,i)=>srow.findIndex(y=>F.norm(y.name)===F.norm(x.name))!==i)) return toast('Două schimburi au același nume'+lbl+'.',true);
      const mine=x=>sc?x.project===sc:!ownAfter(x.project), es=S.emps.filter(mine), vs=S.vehicles.filter(mine);
      const srot=srow.filter(x=>x.rot), old=F.shiftCfg(sc), people=es.concat(vs);
      if(new Set(srot.map(x=>x.team)).size!==srot.length) return toast('Două schimburi în rotație au aceeași tură săptămâna aceasta'+lbl+'. Fiecare tură lucrează într-un singur schimb.',true);
      for(let t=srot.length; t<26; t++){ const n=people.filter(x=>{ const m=F.progMatch(x.program, x.project); return m && m.team===t; }).length; if(n) return toast('Tura '+F.teamLetter(t)+' are încă '+n+(n===1?' angajat sau rută':' angajați sau rute')+lbl+'. Mută-i întâi pe altă tură.',true); }
      const ren={}; old.fix.forEach(f=>{ const nw=srow.find(x=>x.id===f.id && !x.rot); if(nw && nw.name!==f.name) ren[f.id]=nw.name; });
      const hit=x=>{ const m=F.progMatch(x.program, x.project); return (m && m.fix && ren[m.fix.id]) || null; };
      es.forEach(e=>{ const n=hit(e); if(n) renE.push(Object.assign({}, e, {program:n})); }); vs.forEach(v=>{ const n=hit(v); if(n) renV.push(Object.assign({}, v, {program:n})); });
      cfgs[sc]={list:srow.map(x=>x.rot?{id:x.id, name:x.name, hours:x.hours, rot:true, team:x.team}:{id:x.id, name:x.name, hours:x.hours, rot:false}), ref:F.monday(), dir:st.dir===-1?-1:1}; }
    const shifts=cfgs['']||S.settings.shifts||F.shiftCfg(''), projShifts={}; Object.keys(S.settings.projShifts||{}).forEach(k=>{ if(projects.includes(k) && F.ownShifts(k)) projShifts[k]=S.settings.projShifts[k]; });
    Object.keys(cfgs).forEach(k=>{ if(!k) return; if(cfgs[k]) projShifts[k]=cfgs[k]; else delete projShifts[k]; });
    const rrow=$$('#sRespP [data-rid]').map(r=>({name:gv(r,'name'), phone:gv(r,'phone'), ps:(r.dataset.ps?r.dataset.ps.split('|'):[]).filter(p=>projects.includes(p))})).filter(x=>x.name||x.phone||x.ps.length);
    if(rrow.some(x=>!x.name)) return toast('Un responsabil nu are nume. Scrie-i numele sau șterge rândul.',true);
    const noP=rrow.find(x=>!x.ps.length); if(noP) return toast('Responsabilul „'+noP.name+'” nu are niciun proiect. Alege-l la un proiect, în tabelul de proiecte, sau șterge rândul.',true);
    rrow.forEach(x=>x.ps.forEach(p=>{ projInfo[p]={name:x.name, phone:x.phone}; }));
    const carriers=$$('#sCar [data-cid]').map(r=>({id:r.dataset.cid, name:gv(r,'name'), contact:gv(r,'contact'), phone:gv(r,'phone')})).filter(c=>c.name);
    if(S.vehicles.some(v=>v.ext && v.carrierId && !carriers.some(c=>c.id===v.carrierId))) return toast('O firmă de transport folosită pe rute a rămas fără nume. Completează numele ei.',true);
    const dests=ui.dests.slice(1).map(x=>({id:x.id, name:(x.name||'').trim(), lat:x.lat, lng:x.lng})), dMain=ui.dests[0], dName=(dMain.name||'').trim()||'Depozit';
    const dBad=dests.find(x=>!x.name || x.lat==null); if(dBad) return toast(dBad.name?'Destinația „'+dBad.name+'” nu are poziție pe hartă. Alege rândul ei și dă click pe hartă, sau șterge rândul.':'O destinație nu are nume. Scrie-i numele sau șterge rândul.',true);
    const dDup=dests.find((x,i)=>F.norm(x.name)===F.norm(dName) || dests.findIndex(y=>F.norm(y.name)===F.norm(x.name))!==i); if(dDup) return toast('Două destinații au același nume („'+dDup.name+'”). Dă-le nume diferite.',true);
    const projDest={}; prow.forEach(x=>{ const id=x.r.dataset.dest; if(id && id!=='main' && dests.some(q=>q.id===id)) projDest[x.code]=id; });
    const s=Object.assign({}, S.settings, { title:$('#sTitle').value.trim()||'DSV Fleet', projects, projInfo, carriers, dests, projDest, shifts, projShifts, workDays:Number($('#sDays').value)||250, fuelPrice:Number($('#sPrice').value)||0, defCons:Number($('#sCons').value)||0, kmTol:Number($('#sKmTol').value)>0?Number($('#sKmTol').value):15, orsKey:$('#sOrs').value.trim(), driverSeat:$('#sDrv').checked,
      depot:{ name:dName, lat:dMain.lat!=null?dMain.lat:null, lng:dMain.lat!=null?dMain.lng:null } });
    try{ ui.dirty=false; await DB.saveSettings(s); if(renE.length) await DB.bulkEmps(renE); for(const v of renV) await DB.saveVehicle(JSON.parse(JSON.stringify(v)), v.project); toast('Setări salvate.');
      setTimeout(()=>{ const n=S.vehicles.filter(v=>F.canEdit(v.project) && F.destStale(v)).length; if(n) toast((n===1?'O rută merge':n+' rute merg')+' acum la o destinație schimbată. '+(n===1?'O recalculezi':'Le recalculezi')+' din „De făcut”, pe pagina Flotă.'); }, 400); }catch(e){ fail(e); } }
};
function onClick(e){ const t=e.target.closest('[data-act]'); if(!t || t.disabled || !t.dataset.act) return; const f=act[t.dataset.act]; if(f) f(t,e); }
app.addEventListener('click',onClick); modalEl.addEventListener('click',onClick);
modalEl.addEventListener('change',e=>{ const t=e.target; if(t.id==='impRt' && ui.imp){ ui.imp.routes=t.checked; return; } if(t.dataset && t.dataset.impsel!=null && ui.imp){ const sc=$('#impScroll'), y=sc?sc.scrollTop:0; impPick(ui.imp.items[+t.dataset.impsel], t.value); showImport(); const n=$('#impScroll'); if(n) n.scrollTop=y; } });
app.addEventListener('change',e=>{ const t=e.target; if(t.dataset && t.dataset.k==='rot' && t.closest('#sShift')){ ui.dirty=true; shiftTeams(); } });
app.addEventListener('change',e=>{ const t=e.target; if(t.id==='projSel'){ ui.proj=t.value; ui.dirty=false; render(); } });
app.addEventListener('change',e=>{ const t=e.target; if(t.dataset && t.dataset.imp){ const f=t.files[0]; t.value=''; importFile(t.dataset.imp,f); } });
/* anunt de versiune noua: compara version.json de pe server cu versiunea incarcata */
const updEl=$('#upd'); if(updEl) updEl.addEventListener('click',onClick);
function checkVersion(){
  if(!window.APP_VERSION || location.protocol==='file:' || document.hidden) return;
  fetch('version.json?t='+Date.now(),{cache:'no-store'}).then(r=>r.ok?r.json():null).then(j=>{
    if(!j || !j.v || j.v===window.APP_VERSION || !updEl) return;
    updEl.innerHTML='Este disponibilă o versiune nouă a aplicației ('+esc(j.v)+'). Salvează ce ai în lucru, apoi <button class="btn sm" data-act="reload">Actualizează acum</button>'; updEl.classList.remove('hidden');
  }).catch(()=>{});
}
setInterval(checkVersion, 5*60*1000); document.addEventListener('visibilitychange',()=>{ if(!document.hidden) checkVersion(); });
document.addEventListener('keydown',e=>{ if(e.key==='Escape' && modalEl.innerHTML && !(ed && !ed.ro)) closeModal(); });
boot();
})();
