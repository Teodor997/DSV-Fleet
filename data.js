/* Flota – utilitare, calcul rute si stratul de date (Firebase sau demo local) */
(function(){
'use strict';
const F = window.F = {};
const S = F.state = { user:null, users:[], settings:null, vehicles:[], logs:[], cars:[], costs:[], emps:[], fuel:[], closed:{}, carsLoaded:false, peopleLoaded:false, fuelLoaded:false };
F.onData = function(){};
F.onKick = function(){};
F.LOG_DAYS = 120; // cate zile de citiri km se incarca la deschidere (tine consumul de citiri Firestore sub control)
F.FUEL_MONTHS = 4; // cate luni de fisiere de alimentari se incarca la deschidere: luna curenta si trei in urma (atat cer verificarile de km din Flota); cele mai vechi se incarca la cerere
/* acelasi continut = acelasi text, indiferent de ordinea campurilor (folosit la restaurare, ca sa nu rescrie ce e deja la fel) */
F.stable = o => JSON.stringify(o===undefined?null:o,(k,v)=>(v && typeof v==='object' && !Array.isArray(v))?Object.keys(v).sort().reduce((a,x)=>{ a[x]=v[x]; return a; },{}):v);
F.monthAdd = (ym,k) => { const p=ym.split('-').map(Number); return new Date(Date.UTC(p[0],p[1]-1+k,1)).toISOString().slice(0,7); };

/* ---------- utilitare ---------- */
F.esc = s => String(s==null?'':s).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
F.uid = () => Math.random().toString(36).slice(2,10)+Date.now().toString(36).slice(-5);
F.iso = d => d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
F.today = () => F.iso(new Date());
F.fmtDate = iso => iso ? String(iso).split('-').reverse().join('.') : '';
F.num = (n,d) => (n==null||n===''||isNaN(n)) ? '—' : Number(n).toLocaleString('ro-RO',{minimumFractionDigits:d||0,maximumFractionDigits:d||0});
F.norm = s => String(s||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[-.,]/g,' ').replace(/\s+/g,' ').trim();
F.daysTo = iso => { if(!iso) return null; const a=new Date(iso+'T00:00:00'), b=new Date(F.today()+'T00:00:00'); return Math.round((a-b)/86400000); };
F.hav = (a,b) => { const R=6371, r=Math.PI/180, dLat=(b.lat-a.lat)*r, dLng=(b.lng-a.lng)*r;
  const h=Math.sin(dLat/2)**2+Math.cos(a.lat*r)*Math.cos(b.lat*r)*Math.sin(dLng/2)**2; return 2*R*Math.asin(Math.sqrt(h)); };

F.sha256 = function(str){
  const isPrime=n=>{ for(let i=2;i*i<=n;i++) if(n%i===0) return false; return true; };
  const frac=x=>Math.floor((x-Math.floor(x))*4294967296)>>>0;
  const K=[], H=[];
  for(let n=2,i=0;i<64;n++) if(isPrime(n)){ if(i<8) H[i]=frac(Math.sqrt(n)); K[i++]=frac(Math.cbrt(n)); }
  const bytes=Array.from(new TextEncoder().encode(str)), bits=bytes.length*8;
  bytes.push(0x80); while(bytes.length%64!==56) bytes.push(0);
  bytes.push(0,0,0,0,(bits>>>24)&255,(bits>>>16)&255,(bits>>>8)&255,bits&255);
  const rotr=(x,n)=>(x>>>n)|(x<<(32-n)), w=new Array(64);
  for(let o=0;o<bytes.length;o+=64){
    for(let i=0;i<16;i++) w[i]=((bytes[o+i*4]<<24)|(bytes[o+i*4+1]<<16)|(bytes[o+i*4+2]<<8)|bytes[o+i*4+3])>>>0;
    for(let i=16;i<64;i++){ const a=w[i-15], b=w[i-2];
      w[i]=(w[i-16]+(rotr(a,7)^rotr(a,18)^(a>>>3))+w[i-7]+(rotr(b,17)^rotr(b,19)^(b>>>10)))>>>0; }
    let a=H[0],b=H[1],c=H[2],d=H[3],e=H[4],f=H[5],g=H[6],h=H[7];
    for(let i=0;i<64;i++){
      const t1=(h+(rotr(e,6)^rotr(e,11)^rotr(e,25))+((e&f)^(~e&g))+K[i]+w[i])>>>0;
      const t2=((rotr(a,2)^rotr(a,13)^rotr(a,22))+((a&b)^(a&c)^(b&c)))>>>0;
      h=g; g=f; f=e; e=(d+t1)>>>0; d=c; c=b; b=a; a=(t1+t2)>>>0;
    }
    H[0]=(H[0]+a)>>>0; H[1]=(H[1]+b)>>>0; H[2]=(H[2]+c)>>>0; H[3]=(H[3]+d)>>>0;
    H[4]=(H[4]+e)>>>0; H[5]=(H[5]+f)>>>0; H[6]=(H[6]+g)>>>0; H[7]=(H[7]+h)>>>0;
  }
  return H.map(x=>('00000000'+x.toString(16)).slice(-8)).join('');
};
F.pinHash = (userId,pin) => F.sha256('flota|'+userId+'|'+pin);

/* polilinie codata (precizie 5) – geometria rutei se pastreaza ca text */
F.encodePoly = function(pts){
  let out='', pl=0, pg=0;
  const enc=v=>{ v=v<0?~(v<<1):(v<<1); let s=''; while(v>=0x20){ s+=String.fromCharCode((0x20|(v&0x1f))+63); v>>=5; } return s+String.fromCharCode(v+63); };
  for(const p of pts){ const la=Math.round(p[0]*1e5), ln=Math.round(p[1]*1e5); out+=enc(la-pl)+enc(ln-pg); pl=la; pg=ln; }
  return out;
};
/* cel mai apropiat punct de pe o linie [[lat,lng],…] fata de p {lat,lng}; d in km (proiectie plana, buna la distante de zeci de km) */
F.nearLine = function(p, pts){ if(!pts || !pts.length) return null; const kx=111.32*Math.cos(p.lat*Math.PI/180), ky=110.57, X=q=>[(q[1]-p.lng)*kx, (q[0]-p.lat)*ky];
  let best={d:Infinity, lat:pts[0][0], lng:pts[0][1]};
  for(let i=0;i<pts.length;i++){ const a=X(pts[i]), b=i+1<pts.length?X(pts[i+1]):a, dx=b[0]-a[0], dy=b[1]-a[1], l2=dx*dx+dy*dy; let t=l2?-(a[0]*dx+a[1]*dy)/l2:0; t=Math.max(0,Math.min(1,t));
    const x=a[0]+t*dx, y=a[1]+t*dy, d=Math.sqrt(x*x+y*y); if(d<best.d) best={d, lat:p.lat+y/ky, lng:p.lng+x/kx}; }
  return best; };
F.decodePoly = function(str){
  const pts=[]; let i=0, la=0, ln=0;
  const next=()=>{ let r=0, s=0, b; do{ b=str.charCodeAt(i++)-63; r|=(b&0x1f)<<s; s+=5; }while(b>=0x20); return (r&1)?~(r>>1):(r>>1); };
  while(i<(str||'').length){ la+=next(); ln+=next(); pts.push([la/1e5, ln/1e5]); }
  return pts;
};
F.simplify = function(pts, tol){
  if(pts.length<3) return pts;
  const keep=new Uint8Array(pts.length); keep[0]=keep[pts.length-1]=1;
  const stack=[[0,pts.length-1]];
  while(stack.length){
    const [a,b]=stack.pop(); let md=0, mi=-1;
    const ax=pts[a][1], ay=pts[a][0], bx=pts[b][1], by=pts[b][0], dx=bx-ax, dy=by-ay, len=dx*dx+dy*dy;
    for(let i=a+1;i<b;i++){
      const px=pts[i][1], py=pts[i][0]; let t=len?((px-ax)*dx+(py-ay)*dy)/len:0; t=Math.max(0,Math.min(1,t));
      const ex=px-(ax+t*dx), ey=py-(ay+t*dy), d=ex*ex+ey*ey; if(d>md){ md=d; mi=i; }
    }
    if(mi>0 && md>tol*tol){ keep[mi]=1; stack.push([a,mi],[mi,b]); }
  }
  return pts.filter((p,i)=>keep[i]);
};

F.defSettings = () => ({ title:'DSV Fleet', projects:['ADR','LCW','TC'], depot:{name:'DBS',lat:null,lng:null}, workDays:250, driverSeat:true, orsKey:'', fuelPrice:7.5, defCons:9, monthDays:{} });

/* ---------- localitati ---------- */
let LOCN=null;
F.searchLoc = function(q, near){
  q=F.norm(q); if(q.length<2) return [];
  const L=window.LOCALITATI||[]; if(!LOCN) LOCN=L.map(l=>F.norm(l[0]));
  const res=[];
  for(let i=0;i<L.length;i++){
    const n=LOCN[i]; let rank=-1;
    if(n===q) rank=0; else if(n.startsWith(q)) rank=1; else if(n.indexOf(' '+q)>=0) rank=2; else if(q.length>=3 && n.indexOf(q)>=0) rank=3;
    if(rank<0) continue;
    const l=L[i]; res.push({name:l[0], county:l[1], lat:l[2], lng:l[3], rank, dist: near?F.hav(near,{lat:l[2],lng:l[3]}):0});
  }
  const cl=r=>r.rank<=1?0:1;
  res.sort((a,b)=> (cl(a)-cl(b)) || (near ? a.dist-b.dist : 0) || a.rank-b.rank || a.name.localeCompare(b.name,'ro'));
  return res.slice(0,8);
};

/* potrivirea unei localitati scrise intr-un fisier importat (nume exact, optional judet ca indicativ auto sau denumire) */
F.COUNTY={alba:'AB',arad:'AR',arges:'AG',bacau:'BC',bihor:'BH','bistrita nasaud':'BN',botosani:'BT',brasov:'BV',braila:'BR',buzau:'BZ','caras severin':'CS',calarasi:'CL',cluj:'CJ',constanta:'CT',covasna:'CV',dambovita:'DB',dolj:'DJ',galati:'GL',giurgiu:'GR',gorj:'GJ',harghita:'HR',hunedoara:'HD',ialomita:'IL',iasi:'IS',ilfov:'IF',maramures:'MM',mehedinti:'MH',mures:'MS',neamt:'NT',olt:'OT',prahova:'PH','satu mare':'SM',salaj:'SJ',sibiu:'SB',suceava:'SV',teleorman:'TR',timis:'TM',tulcea:'TL',vaslui:'VS',valcea:'VL',vrancea:'VN',bucuresti:'B'};
F.findLoc = function(name, county, near){
  const n=F.norm(name); if(!n) return {loc:null, note:''};
  const L=window.LOCALITATI||[]; if(!LOCN) LOCN=L.map(l=>F.norm(l[0]));
  const c=String(county||'').trim(), codes=Object.values(F.COUNTY); let code='';
  if(c){ const up=c.toUpperCase(); code=codes.includes(up)?up:(F.COUNTY[F.norm(c)]||'?'); }
  let m=[]; for(let i=0;i<L.length;i++) if(LOCN[i]===n) m.push(L[i]);
  if(!m.length) return {loc:null, note:'localitatea „'+name+'” nu a fost găsită'};
  if(code){ const f=m.filter(l=>l[1]===code); if(!f.length) return {loc:null, note:code==='?'?'județul „'+c+'” nu a fost recunoscut':'„'+name+'” nu există în județul '+code}; m=f; }
  const amb=m.length>1; if(amb && near) m.sort((a,b)=>F.hav(near,{lat:a[2],lng:a[3]})-F.hav(near,{lat:b[2],lng:b[3]}));
  const l=m[0]; return {loc:{name:l[0],county:l[1],lat:l[2],lng:l[3]}, note:amb?'mai multe localități „'+l[0]+'”; am ales județul '+l[1]+(near?', cel mai aproape de depozit':''):''};
};
F.loadExcel = function(){
  if(window.ExcelJS) return Promise.resolve();
  if(!F._xl) F._xl=new Promise((res,rej)=>{ const sc=document.createElement('script'); sc.src='exceljs.min.js'+(window.APP_VERSION?'?v='+encodeURIComponent(window.APP_VERSION):'');
    sc.onload=()=>res(); sc.onerror=()=>{ F._xl=null; rej(new Error('Nu am putut încărca biblioteca Excel (exceljs.min.js lipsește din repo?).')); }; document.body.appendChild(sc); });
  return F._xl;
};

/* ---------- rute ---------- */
F.route = async function(pts, key){
  F.routeError='';
  const finish=(coords, meters, secs, src)=>({ km:(meters||0)/1000, min:(secs||0)/60, geom:F.encodePoly(F.simplify(coords.map(c=>[c[1],c[0]]),0.00012)), src });
  if(key){
    try{
      const r=await fetch('https://api.heigit.org/openrouteservice/v2/directions/driving-car/geojson',{ method:'POST',
        headers:{'Authorization':key,'Content-Type':'application/json'},
        body:JSON.stringify({coordinates:pts.map(p=>[p.lng,p.lat]), radiuses:pts.map(()=>-1), instructions:false}) });
      if(!r.ok) throw new Error('openrouteservice a răspuns cu eroarea '+r.status);
      const f=(await r.json()).features[0], sm=f.properties.summary||{};
      F.routeError=''; return finish(f.geometry.coordinates, sm.distance, sm.duration, 'ors');
    }catch(e){ F.routeError=String(e.message||e); }
  }
  try{
    const r=await fetch('https://routing.openstreetmap.de/routed-car/route/v1/driving/'+pts.map(p=>p.lng.toFixed(5)+','+p.lat.toFixed(5)).join(';')+'?overview=full&geometries=geojson');
    if(!r.ok) throw new Error('OSRM '+r.status);
    const j=await r.json(); if(j.code!=='Ok') throw new Error('OSRM '+j.code);
    return finish(j.routes[0].geometry.coordinates, j.routes[0].distance, j.routes[0].duration, 'osrm');
  }catch(e){
    let km=0; for(let i=1;i<pts.length;i++) km+=F.hav(pts[i-1],pts[i]); km*=1.3;
    return { km, min:km/45*60, geom:F.encodePoly(pts.map(p=>[p.lat,p.lng])), src:'linie' };
  }
};
/* ordinea cea mai scurta a opririlor; daca ultima oprire este depozitul, ramane la capat */
F.bestOrder = function(stops){
  if(stops.length<3) return stops.slice();
  const first = stops[0].start ? stops[0] : null, last = stops[stops.length-1].depot ? stops[stops.length-1] : null;
  const mov = stops.filter(s=>s!==first && s!==last);
  if(mov.length<2) return stops.slice();
  const len = arr => { let s=0; for(let i=1;i<arr.length;i++) s+=F.hav(arr[i-1],arr[i]); return s; };
  const wrap = arr => (first?[first]:[]).concat(arr, last?[last]:[]);
  const greedy = (from,pool) => { const left=pool.slice(), path=[]; let cur=from;
    while(left.length){ let bi=0, bd=Infinity; left.forEach((x,i)=>{ const d=F.hav(cur,x); if(d<bd){ bd=d; bi=i; } }); cur=left.splice(bi,1)[0]; path.push(cur); } return path; };
  let best=null, bl=Infinity;
  if(mov.length<=8){
    const perm=(arr,k)=>{ if(k===arr.length){ const c=wrap(arr), l=len(c); if(l<bl){ bl=l; best=c; } return; }
      for(let i=k;i<arr.length;i++){ [arr[k],arr[i]]=[arr[i],arr[k]]; perm(arr,k+1); [arr[k],arr[i]]=[arr[i],arr[k]]; } };
    perm(mov.slice(),0);
  }
  else if(first) best=wrap(greedy(first,mov));
  else if(last) best=wrap(greedy(last,mov).reverse());
  else for(const st of mov){ const p=[st].concat(greedy(st,mov.filter(x=>x!==st))), l=len(p); if(l<bl){ bl=l; best=p; } }
  return best;
};

/* ---------- drepturi ---------- */
F.visibleProjects = function(){
  const all=(S.settings&&S.settings.projects)||[], u=S.user; if(!u) return [];
  if(u.role==='admin' || !u.projects || !u.projects.length) return all.slice();
  return all.filter(p=>u.projects.includes(p));
};
F.canEdit = project => !!S.user && (S.user.role==='admin' || (S.user.role==='operator' && F.visibleProjects().includes(project)));
F.canEditAny = () => !!S.user && (S.user.role==='admin' || (S.user.role==='operator' && F.visibleProjects().length>0));
F.isAdmin = () => !!S.user && S.user.role==='admin';

/* ---------- calcule pe masina ---------- */
/* registrul de masini: legatura cu flota se face prin numarul auto */
F.plateId = p => String(p||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
F.plateFmt = p => String(p||'').toUpperCase().replace(/\s+/g,' ').trim();
/* ---------- transport extern (firma de transport, sofer care nu e angajat) + responsabili de proiect ---------- */
F.isExt = v => !!(v && v.ext);
/* masina personala a unui angajat care ia si colegi: nu e in registru, fara ITP si fara km; doar cardul de carburant */
F.isPers = v => !!(v && v.pers);
F.noReg = v => !!(v && (v.ext || v.pers));
F.persCost = v => F.costOf('pers_'+v.id);
/* cati oameni transporta ruta: pasagerii si soferul angajat (la firmele externe, doar pasagerii) */
F.people = v => (v.passengers||[]).length + ((!v.ext && (v.driverEmpId || v.driver))?1:0);
F.carrier = id => (S.settings.carriers||[]).find(c=>c.id===id) || null;
F.vName = v => v.plate || (F.isExt(v) ? ((F.carrier(v.carrierId)||{}).name || 'Transport extern') : (F.isPers(v) ? 'Mașina lui '+(v.driver||'…') : ''));
F.projResp = p => (S.settings.projInfo||{})[p] || {};
/* Destinatii: cea principala (settings.depot, id „main”) si cele adaugate (settings.dests=[{id,name,lat,lng}]).
   Proiectul are destinatia lui (settings.projDest[proiect]=id; lipsa = cea principala); ruta o poate schimba (v.destId; gol = a proiectului). */
F.dests = () => { const st=S.settings||{}, d=st.depot||{}; return [{id:'main', name:d.name||'Depozit', lat:d.lat, lng:d.lng, main:true}].concat((st.dests||[]).map(x=>({id:x.id, name:x.name||'Destinație', lat:x.lat, lng:x.lng}))); };
F.destById = id => F.dests().find(d=>d.id===id) || null;
F.projDest = p => F.destById(((S.settings||{}).projDest||{})[p]) || F.dests()[0];
F.destOf = v => (v && v.destId && F.destById(v.destId)) || F.projDest(v?v.project:'');
/* ruta are ca ultima oprire o destinatie care intre timp s-a mutat, s-a redenumit sau a fost inlocuita in Setari */
F.destStale = v => { const s=(v.stops||[]).find(x=>x.depot), d=F.destOf(v); return !!(s && d.lat!=null && (Math.abs(s.lat-d.lat)>1e-5 || Math.abs(s.lng-d.lng)>1e-5 || s.name!==d.name)); };
F.TARIFF = { km:'lei / km', cursa:'lei / cursă tur-retur', zi:'lei / zi', luna:'lei / lună (fix)' };
F.extCost = v => F.costOf('ext_'+v.id);
F.extKmMonth = (v,ym) => (Number(v.routeKm)||0)*2*F.trips(v)*F.monthDays(ym);
F.extEst = (v,ym) => { const c=F.extCost(v), t=c?Number(c.tVal)||0:0; if(!t) return null; const d=F.monthDays(ym);
  return c.tType==='km' ? t*F.extKmMonth(v,ym) : c.tType==='cursa' ? t*F.trips(v)*d : c.tType==='zi' ? t*d : t; };
F.extInv = (cid,ym) => { const c=F.costOf('extinv_'+cid), x=c&&c.inv?c.inv[ym]:null; return (x==null||x==='')?null:Number(x); };
F.carOf = v => { if(F.noReg(v)) return null; const id=F.plateId(v.plate); return id ? S.cars.find(c=>c.id===id) : null; };
F.seatsOf = v => { const c=F.carOf(v), r=c?F.replacedNow(c):null; return Number((r||c)?(r||c).seats:v.seats)||0; };
F.itpOf = v => { const c=F.carOf(v); return (c?c.itp:v.itp)||''; };
F.costOf = id => S.costs.find(c=>c.id===id) || null;
F.canEditCars = () => !!S.user && (S.user.role==='admin' || S.user.role==='operator');
F.carVehicles = car => S.vehicles.filter(v=>!F.noReg(v) && F.plateId(v.plate)===car.id);
/* proiectele unei masini: cel scris pe masina, apoi cele ale rutelor pe care merge (fara dubluri) */
F.carProjects = car => { const out=[]; if(car.project) out.push(car.project); F.carRoutes(car,true).forEach(v=>{ if(v.project && out.indexOf(v.project)<0) out.push(v.project); }); return out; };
F.kmContractYear = c => { if(!c || !(Number(c.kmContract)>0)) return null; if(c.kmUnit!=='total') return Number(c.kmContract);
  if(!c.from || !c.to) return null; const days=(new Date(c.to)-new Date(c.from))/86400000; return days>0 ? Number(c.kmContract)/(days/365.25) : null; };
/* costuri: carburant estimat din ruta si zilele lucratoare ale lunii, carburant real din fisierul lunar de alimentari */
/* ---------- program de lucru: ture care alterneaza de la o saptamana la alta ---------- */
F.SHIFT_DEF = { s1:'06:00-14:30', s2:'14:30-23:00', mid:'08:30-17:00', ref:'2026-12-07', refA:1 };
/* lista de schimburi: cele "in rotatie" trec saptamanal de la o tura la alta (Tura A, B, C...); cele fixe au mereu aceleasi ore */
/* un proiect poate avea programul lui (settings.projShifts[proiect], aceeasi forma ca settings.shifts); altfel foloseste programul implicit */
F.ownShifts = p => { const x=p?((S.settings||{}).projShifts||{})[p]:null; return (x && Array.isArray(x.list))?x:null; };
F.shiftCfg = (proj) => { const own=F.ownShifts(proj), s=own||S.settings.shifts||{}; let list, ref=s.ref||F.SHIFT_DEF.ref; const dir=Number(s.dir)===-1?-1:1;
  if(Array.isArray(s.list)) list=s.list.map(x=>Object.assign({}, x));
  else { const o=Object.assign({}, F.SHIFT_DEF, s), a=Number(o.refA)===2?1:0; ref=o.ref;
    list=[{id:'s1',name:'Schimbul 1',hours:o.s1,rot:true,team:a},{id:'s2',name:'Schimbul 2',hours:o.s2,rot:true,team:1-a},{id:'mid',name:'Intermediar',hours:o.mid,rot:false}]; }
  const rot=list.filter(x=>x.rot), fix=list.filter(x=>!x.rot), used={};
  rot.forEach(x=>{ const t=(x.team===''||x.team==null)?-1:Number(x.team); if(Number.isInteger(t) && t>=0 && t<rot.length && !used[t]){ used[t]=1; x.team=t; } else x.team=null; });
  rot.forEach(x=>{ if(x.team==null){ let t=0; while(used[t]) t++; used[t]=1; x.team=t; } });
  return {list, rot, fix, ref, dir, own:!!own}; };
F.teamLetter = i => String.fromCharCode(65+i);
F.progNames = (proj) => { const c=F.shiftCfg(proj); return c.rot.map((x,i)=>'Tura '+F.teamLetter(i)).concat(c.fix.map(x=>x.name)); };
/* toate programele, din programul implicit si din cele ale proiectelor (pentru liste si filtre) */
F.shiftScopes = () => [''].concat(((S.settings||{}).projects||[]).filter(p=>F.ownShifts(p)));
F.progNamesAll = () => { const out=[]; let n=0; F.shiftScopes().forEach(p=>{ const c=F.shiftCfg(p); n=Math.max(n,c.rot.length); c.fix.forEach(x=>{ if(!out.some(y=>F.norm(y)===F.norm(x.name))) out.push(x.name); }); }); return Array.from({length:n},(q,i)=>'Tura '+F.teamLetter(i)).concat(n?['Ture']:[], out); };
F.ANY='Ture';   /* in ture, dar inca nu se stie in care (A, B...) */
F.addDays = (iso,n) => { const p=iso.split('-').map(Number); return new Date(Date.UTC(p[0],p[1]-1,p[2]+n)).toISOString().slice(0,10); };
F.monday = iso => { iso=iso||F.today(); const p=iso.split('-').map(Number), w=(new Date(Date.UTC(p[0],p[1]-1,p[2])).getUTCDay()+6)%7; return F.addDays(iso,-w); };
F.weekNo = iso => { const m=F.monday(iso), y=+F.addDays(m,3).slice(0,4), j4=F.monday(y+'-01-04'); return Math.round((Date.parse(m)-Date.parse(j4))/604800000)+1; };
F.hrsKey = s => (String(s||'').match(/\d{1,2}[:.]\d{2}/g)||[]).map(t=>{ const x=t.split(/[:.]/); return x[0].padStart(2,'0')+':'+x[1]; }).join('-');
F.hrs = s => { const k=F.hrsKey(s); return k?k.replace('-','–'):String(s||'').trim(); };
F.progMatch = (p, proj) => { const n=F.norm(p).replace(/\s/g,''); if(!n) return null; const c=F.shiftCfg(proj);
  const m=n.match(/^(?:tura|ture|schimb|schimbul|grupa|echipa)?([a-z])$/); if(m){ const t=m[1].charCodeAt(0)-97; if(t<c.rot.length) return {team:t}; }
  if(c.rot.length && /^(ture|tura|inture|schimburi|inschimburi|rotatie|\d+schimburi|\d+ture)$/.test(n)) return {any:true};
  let f=c.fix.find(x=>F.norm(x.name).replace(/\s/g,'')===n); if(f) return {fix:f};
  if(/^interm/.test(n)){ f=c.fix.find(x=>/^interm/.test(F.norm(x.name))); if(f) return {fix:f}; }
  const k=F.hrsKey(p); if(k.length===11 && !c.rot.some(x=>F.hrsKey(x.hours)===k)){ const fs=c.fix.filter(x=>F.hrsKey(x.hours)===k); if(fs.length===1) return {fix:fs[0]}; }
  return null; };
F.progKind = (p, proj) => { const m=F.progMatch(p, proj); return !m?'':(m.any?'?':(m.fix?'F':F.teamLetter(m.team))); };
F.progCanon = (p, proj) => { const m=F.progMatch(p, proj); return !m?String(p||'').trim():(m.any?F.ANY:(m.fix?m.fix.name:'Tura '+F.teamLetter(m.team))); };
/* pozitia (0..N-1) in lista schimburilor in rotatie pe care lucreaza o tura in saptamana datei date */
F.shiftPos = (team, day, proj) => { const c=F.shiftCfg(proj), n=c.rot.length; if(!n) return -1; let pos=c.rot.findIndex(x=>x.team===team); if(pos<0) pos=team%n;
  const d=Math.round((Date.parse(F.monday(day||F.today()))-Date.parse(F.monday(c.ref)))/604800000); return (((pos+c.dir*d)%n)+n)%n; };
F.shiftIdx = (kind, day, proj) => F.shiftPos(String(kind).charCodeAt(0)-65, day, proj)+1;
F.fixKey = name => 'F:'+F.norm(name);   /* programele fixe se recunosc dupa nume, ca sa fie aceleasi in filtre indiferent de proiect */
F.progInfo = (p, day, proj) => { const m=F.progMatch(p, proj), c=F.shiftCfg(proj);
  if(m && m.fix) return {kind:'F', key:F.fixKey(m.fix.name), name:m.fix.name, hours:F.hrs(m.fix.hours)};
  if(m && m.any) return {kind:'?', key:'T?', name:F.ANY, any:true, shift:0, shiftName:'tura nu este aleasă încă', hours:c.rot.map(x=>F.hrs(x.hours)).join(' / ')};
  if(m){ const i=F.shiftPos(m.team, day, proj), sh=c.rot[i], L=F.teamLetter(m.team); return {kind:L, key:L, name:'Tura '+L, shift:i+1, shiftName:sh.name, hours:F.hrs(sh.hours)}; }
  const t=String(p||'').trim(), k=F.hrsKey(t); /* ore de tura scrise fix: semnalate, in afara de cazul in care scrie „fix” langa ele (omul lucreaza mereu la orele acelea) */
  return {kind:'', key:F.norm(t), name:t, hours:'', fixed:k.length===11 && c.rot.some(x=>F.hrsKey(x.hours)===k) && !/(^|[^a-z])fix/.test(F.norm(t))}; };
F.progTxt = (p, day, proj) => { const i=F.progInfo(p,day,proj); return i.name+(i.hours?' '+i.hours:''); };
F.vehPeople = v => { const out=[], add=(id,role)=>{ const e=id&&S.emps.find(x=>x.id===id); if(e) out.push({e,role}); }; add(v.driverEmpId,'șofer'); (v.passengers||[]).forEach(p=>add(p.empId,'pasager')); return out; };
/* programul masinii: cel scris pe ruta sau, daca lipseste, cel al majoritatii oamenilor din masina (la egalitate, al soferului) */
F.vehProg = (v, day) => { const ppl=F.vehPeople(v).filter(x=>x.e.program), own=String(v.program||'').trim(); let base=own;
  let bp=v.project;   /* proiectul dupa care se citesc orele: al rutei, daca programul e scris pe ea, altfel al omului dupa care s-a ales */
  if(!base){ const cnt={}; ppl.forEach(x=>{ x.k=F.progInfo(x.e.program, day, x.e.project).key; cnt[x.k]=(cnt[x.k]||0)+1; }); let best=null; ppl.forEach(x=>{ if(!best||cnt[x.k]>cnt[best.k]) best=x; }); base=best?best.e.program:''; if(best) bp=best.e.project; }
  const info=F.progInfo(base, day, bp); info.auto=!own&&!!base; info.diff=base?ppl.filter(x=>F.progInfo(x.e.program, day, x.e.project).key!==info.key).map(x=>x.e.name+' – '+F.progCanon(x.e.program, x.e.project)):[]; return info; };
F.fmtMin = m => { m=Math.round(Number(m)||0); if(!m) return '—'; return m<60 ? m+' min' : Math.floor(m/60)+' h '+String(m%60).padStart(2,'0')+' min'; };
F.weekdays = ym => { const p=ym.split('-').map(Number); let n=0; for(let dd=1;dd<=31;dd++){ const t=new Date(Date.UTC(p[0],p[1]-1,dd)); if(t.getUTCMonth()!==p[1]-1) break; const w=t.getUTCDay(); if(w>0&&w<6) n++; } return n; };
F.monthDays = ym => { const m=(S.settings.monthDays||{})[ym]; return (m!=null&&m!=='')?Number(m):F.weekdays(ym); };
F.carCons = car => Number(car.cons)||Number(S.settings.defCons)||0;
/* ---------- masini inchiriate pe termen scurt ----------
   Pe masina (cars): rent, rentFrom, rentTo, rentFirm, replaces (id-ul masinii din flota pe care o inlocuieste cat e in service), rentKmDay.
   Chiria si km inclusi stau in carCosts (doar administratorii). Rutele nu se schimba la o inlocuire: legatura „replaces” spune cine merge. */
F.RENT_WARN = 14;
F.isRent = c => !!(c && c.rent);
F.rentState = c => !F.isRent(c) ? '' : ((c.rentTo && c.rentTo<F.today()) ? 'predat' : ((c.rentFrom && c.rentFrom>F.today()) ? 'viitor' : 'activ'));
/* cat din luna ym (0..1) cade in perioada de inchiriere */
F.rentShare = (c,ym) => { if(!F.isRent(c)) return 1; if(!c.rentFrom || !c.rentTo) return 0; const p=ym.split('-').map(Number), n=new Date(Date.UTC(p[0],p[1],0)).getUTCDate(), a=ym+'-01', b=ym+'-'+String(n).padStart(2,'0'), st=c.rentFrom>a?c.rentFrom:a, en=c.rentTo<b?c.rentTo:b;
  return st>en ? 0 : (Math.round((Date.parse(en)-Date.parse(st))/86400000)+1)/n; };
F.rentDays = (c,ym) => { const p=ym.split('-').map(Number), n=new Date(Date.UTC(p[0],p[1],0)).getUTCDate(); return Math.round(F.rentShare(c,ym)*n); };
F.replacers = c => S.cars.filter(r=>F.isRent(r) && r.replaces===c.id);
F.replacedNow = c => (c && !F.isRent(c)) ? (F.replacers(c).find(r=>F.rentState(r)==='activ')||null) : null;
F.rentFor = r => (F.isRent(r) && r.replaces) ? (S.cars.find(c=>c.id===r.replaces && !F.isRent(c))||null) : null;
/* rutele pe care merge masina: ale ei si, daca e o inchiriata care inlocuieste o masina, ale aceleia. now=true: doar cat inchirierea e in curs */
F.carRoutes = (c,now) => { const own=F.carVehicles(c), t=(!now || F.rentState(c)==='activ') ? F.rentFor(c) : null; return t ? own.concat(F.carVehicles(t).filter(v=>own.indexOf(v)<0)) : own; };
/* partea din luna ym (0..1) care cade intre doua date; o data lipsa inseamna fara capat in partea aceea */
F.spanShare = (a,b,ym) => { const p=ym.split('-').map(Number), n=new Date(Date.UTC(p[0],p[1],0)).getUTCDate(), m0=ym+'-01', m1=ym+'-'+String(n).padStart(2,'0'), st=(a && a>m0)?a:m0, en=(b && b<m1)?b:m1;
  return st>en ? 0 : (Math.round((Date.parse(en)-Date.parse(st))/86400000)+1)/n; };
/* ---------- masina scoasa din flota: car.out = ultima ei zi in flota (ramane in registru, pentru istoric) ---------- */
F.isOut = (c,day) => !!(c && c.out && c.out<(day||F.today()));
F.outShare = (c,ym) => (c && c.out) ? F.spanShare('', c.out, ym) : 1;
/* masina poate fi pusa pe rute: nu e o inchiriata predata si nu e scoasa din flota */
F.carActive = c => !!c && F.rentState(c)!=='predat' && !F.isOut(c);
/* partea din luna in care masina a mers: inchiriata = zilele de inchiriere; masina din flota = zilele pana la iesirea din flota, fara cele cat a fost inlocuita */
F.carShare = (c,ym) => F.isRent(c) ? F.rentShare(c,ym) : Math.max(0, F.outShare(c,ym)-F.replacers(c).reduce((t,r)=>t+F.rentShare(r,ym),0));
F.kmDayOf = vs => vs.reduce((t,v)=>t+(Number(v.routeKm)||0)*2*F.trips(v),0);
/* km estimati pe luna, la ritm de luna intreaga (pentru comparatia cu km de bord) */
F.carKmMonth = (car,ym) => { let d=F.kmDayOf(F.carRoutes(car)); if(!d && F.isRent(car)) d=Number(car.rentKmDay)||0; return d*F.monthDays(ym); };
/* km estimati pentru costul lunii: doar partea de luna in care masina a mers */
F.carKmCost = (car,ym) => F.carKmMonth(car,ym)*F.carShare(car,ym);
F.fuelEst = (car,ym) => F.carKmCost(car,ym)*F.carCons(car)/100*(Number(S.settings.fuelPrice)||0);
/* cat din rata lunara intra in luna ym: inchiriata = zilele de inchiriere; masina din flota = zilele din perioada contractului (si pana la iesirea din flota).
   Fara date de contract, rata intra intreaga. */
F.rateShare = (car,ym) => { if(F.isRent(car)) return F.rentShare(car,ym); const k=F.costOf(car.id)||{}, b=(car.out && (!k.to || car.out<k.to))?car.out:(k.to||''); return F.spanShare(k.from||'', b, ym); };
F.carRate = (car,ym) => { const k=F.costOf(car.id)||{}; return (Number(k.costMonth)||0)*F.rateShare(car,ym); };
/* luna inchisa in Costuri: estimarea pastrata asa cum era la inchidere (doar administratorii o au in memorie) */
F.closedOf = ym => (S.closed||{})[ym] || null;
/* km facuti de o inchiriata, din citirile de bord dintre preluare si predare */
F.rentKmUsed = c => { if(!F.isRent(c) || !c.rentFrom) return null; const a=F.odoAll(c).filter(x=>!x.ign && x.date>=c.rentFrom && (!c.rentTo || x.date<=c.rentTo)); return a.length>1 ? a[a.length-1].odo-a[0].odo : null; };
/* citirile si alimentarile scrise in „Km si alimentari”: cele noi tin minte masina (carId); cele vechi merg dupa ruta */
F.logIs = car => { const ids=F.carVehicles(car).map(v=>v.id); return l=>l.carId ? l.carId===car.id : ids.includes(l.vehicleId); };
F.fuelReal = (car,ym) => { const f=S.fuel.find(x=>x.carId===car.id && x.month===ym); if(f) return {cost:Number(f.cost)||0, liters:Number(f.liters)||0, n:(f.items||[]).length, src:'fișier', doc:f};
  const mine=F.logIs(car), ls=S.logs.filter(l=>mine(l) && String(l.date).slice(0,7)===ym && (Number(l.cost)||Number(l.liters)));
  return ls.length?{cost:ls.reduce((s,l)=>s+(Number(l.cost)||0),0), liters:ls.reduce((s,l)=>s+(Number(l.liters)||0),0), n:ls.length, src:'manual'}:{cost:0, liters:0, n:0, src:''}; };
/* ---------- km reali, din kilometrajul de bord declarat la alimentari ----------
   Perioada: de la ultima alimentare din luna dinainte (daca o avem) sau prima din luna, pana la ultima alimentare din luna.
   Litrii pusi dupa citirea de inceput acopera exact km dintre cele doua citiri (alimentari la plin), deci consumul nu depinde de luna calendaristica. */
/* un consum pe plin sub 2,5 sau peste 35 l/100 km inseamna aproape sigur km de bord scrisi gresit */
F.odoBad = c => c!=null && (c<2.5 || c>35);
F.wdBetween = (a,b) => { let n=0, d=a; while(d<b){ d=F.addDays(d,1); const w=new Date(d+'T00:00:00Z').getUTCDay(); if(w>0&&w<6) n++; } return n; };
F.prevMonth = ym => { const p=ym.split('-').map(Number), t=new Date(Date.UTC(p[0],p[1]-2,1)); return t.toISOString().slice(0,7); };
F.fuelFills = (car, ym) => { const f=S.fuel.find(x=>x.carId===car.id && x.month===ym); let out;
  if(f) out=(f.items||[]).map((i,ix)=>({date:i.date, odo:(i.odo==null||i.odo==='')?null:Number(i.odo), liters:Number(i.liters)||0, cost:Number(i.cost)||0, note:i.note||'', ix, odo0:i.odo0}));
  else { const mine=F.logIs(car); out=S.logs.filter(l=>mine(l) && String(l.date).slice(0,7)===ym).map(l=>({date:String(l.date).slice(0,10), odo:(l.odo==null||l.odo==='')?null:Number(l.odo), liters:Number(l.liters)||0, cost:Number(l.cost)||0, note:l.note||'', logId:l.id, odo0:l.odo0})); }
  return out.sort((x,y)=>x.date<y.date?-1:x.date>y.date?1:(x.odo||0)-(y.odo||0)); };
/* ---------- citiri de kilometraj ("km la zi") ----------
   Trei surse, puse pe aceeasi axa a timpului: citirile introduse pe masina (car.odoLog), alimentarile din fisierul lunar si cele din "Km si alimentari". */
/* o masina salvata din formular sau din import nu are voie sa piarda citirile de km deja introduse */
F.KEEP = ['odoLog','rent','rentFrom','rentTo','rentFirm','replaces','rentKmDay','out','outNote'];
F.keepOdo = car => { if(car){ const ex=S.cars.find(c=>c.id===car.id); if(ex) F.KEEP.forEach(f=>{ if(car[f]===undefined && ex[f]!==undefined) car[f]=ex[f]; }); } return car; };
F.odoSort = a => a.sort((x,y)=>x.date<y.date?-1:x.date>y.date?1:x.odo-y.odo);
F.odoManual = car => (car.odoLog||[]).filter(x=>x && x.date && Number(x.odo)>0).map(x=>({date:x.date, time:x.time||'', odo:Number(x.odo), src:'citire', by:x.by||'', note:x.note||''}));
F.odoAll = car => { const out=F.odoManual(car), mine=F.logIs(car);
  S.fuel.filter(f=>f.carId===car.id).forEach(f=>(f.items||[]).forEach((i,ix)=>{ if(Number(i.odo)>0) out.push({date:i.date, odo:Number(i.odo), src:'alimentare', key:f.month+'#'+ix}); }));
  S.logs.filter(l=>mine(l) && Number(l.odo)>0).forEach(l=>out.push({date:String(l.date).slice(0,10), odo:Number(l.odo), src:'jurnal', key:'L'+l.id}));
  const bad=F.odoMarks(car).bad; out.forEach(x=>{ if(x.key && bad.has(x.key)) x.ign=true; });
  return F.odoSort(out); };
/* ultima citire buna (cele ignorate ca gresite nu conteaza) */
F.odoLast = car => { const a=F.odoAll(car).filter(x=>!x.ign); return a.length?a[a.length-1]:null; };
/* citirile unei luni care nu sunt alimentari ale ei: cele de pe masina si, daca luna are fisier, cele din "Km si alimentari" */
F.odoExtra = (car, ym) => { const out=F.odoManual(car).filter(x=>x.date.slice(0,7)===ym);
  if(S.fuel.some(f=>f.carId===car.id && f.month===ym)){ const mine=F.logIs(car); S.logs.filter(l=>mine(l) && String(l.date).slice(0,7)===ym && Number(l.odo)>0).forEach(l=>out.push({date:String(l.date).slice(0,10), odo:Number(l.odo), src:'jurnal', key:'L'+l.id})); }
  return F.odoSort(out); };
/* ---------- km de bord scrisi gresit la alimentari ----------
   Citirile introduse de mana pe masina (odoLog) sunt de incredere. Dintre citirile de la alimentari se pastreaza cel mai lung sir care
   creste, nu depaseste F.KM_DAY_MAX km pe zi si da un consum posibil intre doua alimentari; restul sunt ignorate pana le corecteaza cineva. */
F.KM_DAY_MAX = 1000;
F.fillKey = (ym, x) => x.logId ? 'L'+x.logId : ym+'#'+x.ix;
F._om = {};
F.odoMarks = car => { const man=F.odoSort(F.odoManual(car).map(x=>({date:x.date, odo:x.odo}))), mine=F.logIs(car), months={};
  S.fuel.forEach(f=>{ if(f.carId===car.id) months[f.month]=1; }); S.logs.forEach(l=>{ if(mine(l)) months[String(l.date).slice(0,7)]=1; });
  const all=[], extra=[]; Object.keys(months).sort().forEach(ym=>{ F.fuelFills(car,ym).forEach(x=>all.push(Object.assign({key:F.fillKey(ym,x)}, x)));
    if(S.fuel.some(f=>f.carId===car.id && f.month===ym)) S.logs.forEach(l=>{ if(mine(l) && String(l.date).slice(0,7)===ym && Number(l.odo)>0) extra.push({date:String(l.date).slice(0,10), odo:Number(l.odo), key:'L'+l.id}); }); });
  const sig=JSON.stringify([man, all.map(x=>[x.key,x.date,x.odo,x.liters]), extra, (F.DB && F.DB.gen)||0]), c=F._om[car.id]; if(c && c.sig===sig) return c.res;
  const res={bad:new Set(), conflict:false}; F._om[car.id]={sig, res};
  for(let i=1;i<man.length;i++) if(man[i].odo<man[i-1].odo) res.conflict=true;
  if(res.conflict) return res;                                   /* citirile de mana se contrazic intre ele: nu mai ghicim nimic */
  const inMan=x=>{ let lo=-Infinity, hi=Infinity; man.forEach(m=>{ if(m.date<x.date && m.odo>lo) lo=m.odo; if(m.date>x.date && m.odo<hi) hi=m.odo; }); return x.odo>=lo && x.odo<=hi; };
  const pre=[]; let acc=0; all.forEach((x,i)=>{ acc+=x.liters||0; pre[i]=acc; x.i=i; });
  const nodes=all.filter(x=>x.odo>0); nodes.forEach(x=>{ if(!inMan(x)){ res.bad.add(x.key); x.out=true; } });
  const nd=nodes.filter(x=>!x.out), day=d=>Date.parse(d+'T00:00:00Z')/86400000;
  /* lunile vechi se incarca la cerere, deci intre doua citiri pot fi luni care nu sunt in memorie: litrii lor lipsesc si consumul nu poate fi judecat peste gol */
  const sp={}, full=(a,b)=>{ if(!(F.DB && F.DB.span)) return true; const k=a.date+'|'+b.date; return sp[k]!==undefined?sp[k]:(sp[k]=!!F.DB.span(a.date,b.date)); };
  const okStep=(a,b)=>{ const d=b.odo-a.odo; if(d<0) return false; if(d>F.KM_DAY_MAX*(day(b.date)-day(a.date)+1)) return false; if(!full(a,b)) return true;
    const lit=pre[b.i]-pre[a.i]; return !(d>0 && b.liters>0 && lit>0 && F.odoBad(lit/d*100)); };
  /* la acelasi numar de citiri pastrate castiga sirul care acopera mai multe zile, apoi cel cu mai putini km */
  const best=nd.map(x=>({len:1, d0:day(x.date), start:x.odo, prev:-1}));
  nd.forEach((b,i)=>{ for(let j=0;j<i;j++){ if(!okStep(nd[j],b)) continue; const c2=best[j], q=best[i]; if(c2.len+1>q.len || (c2.len+1===q.len && (c2.d0<q.d0 || (c2.d0===q.d0 && c2.start>q.start)))) best[i]={len:c2.len+1, d0:c2.d0, start:c2.start, prev:j}; } });
  let e=-1; nd.forEach((b,i)=>{ if(e<0){ e=i; return; } const p=best[e], q=best[i], cp=day(nd[e].date)-p.d0, cq=day(b.date)-q.d0; if(q.len>p.len || (q.len===p.len && (cq>cp || (cq===cp && (b.odo-q.start)<=(nd[e].odo-p.start))))) e=i; });
  const keep=new Set(), solo=e>=0 && best[e].len===1 && nd.length>1;      /* nicio citire nu se potriveste cu alta: nu avem pe care s-o credem */
  while(e>=0 && !solo){ keep.add(nd[e].key); e=best[e].prev; }
  nd.forEach(x=>{ if(!keep.has(x.key)) res.bad.add(x.key); });
  /* citirile din „Km si alimentari” ale unei luni cu fisier: raman doar daca se asaza intre citirile bune */
  const good=F.odoSort(man.concat(nd.filter(x=>keep.has(x.key)).map(x=>({date:x.date, odo:x.odo}))));
  extra.forEach(x=>{ let lo=-Infinity, hi=Infinity; good.forEach(g=>{ if(g.date<x.date && g.odo>lo) lo=g.odo; if(g.date>x.date && g.odo<hi) hi=g.odo; }); if(x.odo<lo || x.odo>hi) res.bad.add(x.key); });
  return res; };
/* Km reali: intre prima si ultima citire buna a lunii, de orice fel (sau de la ultima citire din luna dinainte), adusi la zilele lucratoare ale lunii.
   Consumul: doar intre alimentari, de la plin la plin, ca litrii sa acopere exact kilometrii.
   Raspuns fara km (ok:false) cu bad:true = exista citiri, dar sunt gresite: cine cheama foloseste estimarea din ruta. */
F.fuelKm = (car, ym) => { const mk=F.odoMarks(car), pm=F.prevMonth(ym), cur=F.fuelFills(car,ym), prevAll=F.fuelFills(car,pm), isBad=(m,x)=>mk.bad.has(F.fillKey(m,x));
  const rdAll=cur.filter(x=>x.odo>0), rd=rdAll.filter(x=>!isBad(ym,x)), prevF=prevAll.filter(x=>x.odo>0 && !isBad(pm,x));
  const exAll=F.odoExtra(car,ym), ex=exAll.filter(x=>!(x.key && mk.bad.has(x.key))), exP=F.odoExtra(car,pm).filter(x=>!(x.key && mk.bad.has(x.key)));
  const ign=(rdAll.length-rd.length)+(exAll.length-ex.length), no=why=>({ok:false, why:(ign||mk.conflict)?'km de bord greșiți':why, bad:!!(ign||mk.conflict), ign});
  const pt=x=>({date:x.date, odo:x.odo}), all=F.odoSort(rd.map(pt).concat(ex.map(pt))), prevPts=F.odoSort(prevF.map(pt).concat(exP.map(pt)));
  if(!all.length) return no(cur.length?'alimentările nu au km de bord':'');
  const end=all[all.length-1]; let start=prevPts.length?prevPts[prevPts.length-1]:null, fromPrev=!!start;
  if(!start || !(start.odo<end.odo)){ start=all[0]; fromPrev=false; }
  if(all.length<2 && !fromPrev) return no('o singură citire de km în lună');
  const km=end.odo-start.odo, wd=F.wdBetween(start.date,end.date); if(!(km>0) || !wd) return no('km de bord neclari');
  let desc=false; const chain=(fromPrev?[start]:[]).concat(all); for(let i=1;i<chain.length;i++) if(chain[i].odo<chain[i-1].odo) desc=true;
  const md=F.monthDays(ym), perDay=km/wd; if(desc || perDay>900) return {ok:false, why:'km de bord greșiți', bad:true, ign};
  /* consumul: de la ultima alimentare buna din luna dinainte (sau prima buna din luna) pana la ultima buna din luna; litrii alimentarilor cu km gresiti raman in calcul */
  const comb=prevAll.concat(cur), ce=rd.length?rd[rd.length-1]:null; let cs=prevF.length?prevF[prevF.length-1]:null, liters=0, consKm=0, cons=null;
  if(ce && (!cs || !(cs.odo<ce.odo))) cs=rd[0];
  if(ce && cs && ce.odo>cs.odo){ consKm=ce.odo-cs.odo; liters=comb.slice(comb.indexOf(cs)+1, comb.indexOf(ce)+1).reduce((t,x)=>t+x.liters,0); cons=liters>0?liters/consKm*100:null; if(F.odoBad(cons)) cons=null; }
  return {ok:true, km, from:start.date, to:end.date, fromPrev, wd, perDay, kmMonth:perDay*md, liters, consKm, cons, desc:false, sus:false, ign, extra:ex.length}; };
/* Toate citirile si alimentarile unei masini de la data „from”, pe aceeasi axa a timpului (pagina „Km si alimentari”).
   diff = km de la citirea buna dinainte; cons = litrii pusi de la alimentarea buna dinainte ÷ km dintre cele doua; ign = citire ignorata ca gresita */
F.odoFeed = (car, from) => { const bad=F.odoMarks(car).bad, now=F.today().slice(0,7), rows=[]; let ym=F.prevMonth(String(from).slice(0,7));
  for(let g=0; g<36 && ym<=now; g++){
    F.fuelFills(car,ym).forEach(x=>{ const l=x.logId?S.logs.find(z=>z.id===x.logId):null; rows.push({date:x.date, time:'', odo:x.odo>0?x.odo:null, liters:x.liters||0, cost:x.cost||0, note:x.note||'', by:l?(l.by||''):'', fill:x.liters>0, src:x.logId?'jurnal':'alimentare', logId:x.logId||'', project:l?l.project:'', key:F.fillKey(ym,x)}); });
    F.odoExtra(car,ym).forEach(e=>{ const l=e.src==='jurnal'?S.logs.find(z=>'L'+z.id===e.key):null; rows.push({date:e.date, time:e.time||'', odo:e.odo, liters:l?Number(l.liters)||0:0, cost:l?Number(l.cost)||0:0, note:l?(l.note||''):(e.note||''), by:e.by||(l?l.by:'')||'', fill:false, src:e.src, logId:l?l.id:'', project:l?l.project:'', key:e.key||''}); });
    const p=ym.split('-').map(Number); ym=new Date(Date.UTC(p[0],p[1],1)).toISOString().slice(0,7); }
  rows.sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:(a.odo||0)-(b.odo||0));
  let last=null, lastF=null, acc=0;
  rows.forEach(r=>{ r.ign=!!(r.key && bad.has(r.key)); r.diff=null; r.cons=null; if(r.fill) acc+=r.liters;
    if(r.odo>0 && !r.ign){ if(last!=null) r.diff=r.odo-last; last=r.odo;
      if(r.fill){ if(lastF!=null && r.odo>lastF && acc>0){ const c=acc/(r.odo-lastF)*100; r.cons=F.odoBad(c)?null:c; } lastF=r.odo; acc=0; } } });
  return rows.filter(r=>r.date>=from); };
/* luna cea mai recenta (din ultimele trei) in care masina are km de bord: pentru rezumatul din „Km si alimentari” */
F.kmNow = car => { const now=F.today().slice(0,7), m1=F.prevMonth(now), m2=F.prevMonth(m1); for(const ym of [now,m1,m2]){ const k=F.fuelKm(car,ym); if(k.ok || k.bad) return {ym, k}; } return {ym:now, k:F.fuelKm(car,now)}; };
/* km reali fata de ruta, pentru marcajul din Flota: cea mai recenta luna (din ultimele 3) in care masina are km de bord */
F.kmTol = () => { const t=Number(S.settings.kmTol); return t>0?t:15; };
F.kmCheck = v => { const car=F.carOf(v); if(!car) return null; const now=F.today().slice(0,7), m1=F.prevMonth(now), m2=F.prevMonth(m1), tol=F.kmTol();
  for(const ym of [now,m1,m2]){ const k=F.fuelKm(car,ym); if(!k.ok){ if(k.bad) return {ym, k, kmE:F.carKmMonth(car,ym), pct:0, tol, over:false, under:false, sus:true, flag:true}; continue; } const kmE=F.carKmMonth(car,ym); if(!(kmE>0)) return null;
    const pct=(k.kmMonth-kmE)/kmE*100; return {ym, k, kmE, pct, tol, over:pct>tol, under:pct<-tol, sus:false, flag:Math.abs(pct)>tol}; }
  return null; };
/* din ce se compune diferenta real - estimat (lei): km in plus, consum, pret, carburant ramas in rezervor de la o luna la alta */
F.fuelSplit = (kmE, cE, pE, cost, litersM, k) => { if(!(kmE>0) || !k || !k.ok || !k.cons || !(litersM>0) || !(cost>0)) return null; const pR=cost/litersM, kmR=k.kmMonth, cR=k.cons;
  return {km:(kmR-kmE)*cE/100*pE, cons:kmR*(cR-cE)/100*pE, price:kmR*cR/100*(pR-pE), stock:cost-kmR*cR/100*pR, pR, used:kmR*cR/100*pR}; };
F.fuelThisMonth = car => F.fuelReal(car, F.today().slice(0,7)).cost;
F.empVehicle = id => S.vehicles.find(v=>v.driverEmpId===id || (v.passengers||[]).some(p=>p.empId===id)) || null;
// masina unui angajat: sofer pe o ruta, pasager pe o ruta sau sofer implicit al unei masini din registru
F.empCar = id => { const v=F.empVehicle(id); if(v) return {plate:F.vName(v), driver:v.driver, role:v.driverEmpId===id?'șofer':'pasager', v};
  const c=S.cars.find(x=>x.driverEmpId===id); return c?{plate:c.plate, driver:c.driver, role:'șofer', v:null}:null; };
F.driverLoc = car => { if(!car) return null; const e=car.driverEmpId && S.emps.find(x=>x.id===car.driverEmpId); const l=(e&&e.loc)||car.driverLoc; return (l&&l.lat!=null)?l:null; };
F.occupied = v => (v.passengers||[]).length + ((S.settings.driverSeat && !F.noReg(v))?1:0);
F.freeSeats = v => { const n=F.seatsOf(v); return n>0 ? n - F.occupied(v) : 0; };   /* fara numar de locuri completat: nu se stie, deci nu se numara nici libere, nici depasite */
// o cursa = tur-retur: traseul parcurs dus si intors
F.trips = v => (v.roundTrips==null || v.roundTrips==='') ? 1 : (Number(v.roundTrips)||0);
F.kmYear = v => (Number(v.routeKm)||0) * 2 * F.trips(v) * (Number(S.settings.workDays)||0);
F.itpBadge = iso => { const d=F.daysTo(iso); if(d==null) return {cls:'b-bad', txt:'lipsă'}; return {cls: d<7?'b-bad':(d<=30?'b-warn':'b-ok'), txt:F.fmtDate(iso), days:d}; };
F.itpStatus = v => (F.noReg(v) || F.isRent(F.carOf(v))) ? {ext:true, cls:'b-ok', txt:'—'} : F.itpBadge(F.itpOf(v));
F.vehicleStats = function(v){
  const ls=S.logs.filter(l=>l.vehicleId===v.id).sort((a,b)=> a.date<b.date?-1:a.date>b.date?1:(a.odo-b.odo));
  const r={ n:ls.length, lastOdo:null, lastDate:null, kmMonth:null, cons:null, cost:0, estMonth:F.kmYear(v)/12 };
  if(!ls.length) return r;
  const first=ls[0], last=ls[ls.length-1]; r.lastOdo=last.odo; r.lastDate=last.date;
  ls.forEach(l=>{ r.cost+=Number(l.cost)||0; });
  const km=last.odo-first.odo, days=(new Date(last.date)-new Date(first.date))/86400000;
  if(km>0 && days>=7) r.kmMonth=km/days*30.44;
  const lit=ls.slice(1).reduce((s,l)=>s+(Number(l.liters)||0),0);
  if(km>0 && lit>0) r.cons=lit/km*100;
  return r;
};

/* ---------- strat de date: DEMO (localStorage) ---------- */
const pub = u => ({ id:u.id, name:u.name, role:u.role, projects:u.projects||[], active:u.active!==false });
const KEY='dsv-fleet-demo-v5';
const Local = {
  d:null,
  save(){ try{ localStorage.setItem(KEY, JSON.stringify(this.d)); }catch(e){} },
  async start(){ try{ this.d=JSON.parse(localStorage.getItem(KEY)); }catch(e){ this.d=null; } if(!this.d){ this.d=seedDemo(); this.save(); } },
  async isSetUp(){ return true; },
  async listUsers(){ return this.d.users.map(pub); },
  async bootstrap(){},
  async login(id,pin){ const u=this.d.users.find(x=>x.id===id); if(!u || u.active===false || u.pinHash!==F.pinHash(id,pin)) throw new Error('PIN greșit sau utilizator inactiv.'); this.d.session=id; this.save(); return pub(u); },
  async resume(){ const u=this.d.users.find(x=>x.id===this.d.session); return u && u.active!==false ? pub(u) : null; },
  async logout(){ this.d.session=null; this.save(); },
  watch(){ this.push(); },
  stop(){},
  push(){ S.settings=Object.assign(F.defSettings(), this.d.settings); S.users=this.d.users.map(pub);
    const me=S.users.find(u=>S.user && u.id===S.user.id); if(me) S.user=me;
    const vis=F.visibleProjects(); S.vehicles=this.d.vehicles.filter(v=>vis.includes(v.project)); S.logs=this.d.logs.filter(l=>vis.includes(l.project));
    S.cars=(this.d.cars||[]).slice(); S.costs=F.isAdmin()?(this.d.costs||[]).slice():[]; S.fuel=F.isAdmin()?(this.d.fuel||[]).slice():[]; S.closed=F.isAdmin()?Object.assign({}, this.d.closed||{}):{}; S.emps=(this.d.emps||[]).filter(e=>vis.includes(e.project)); S.carsLoaded=true; S.peopleLoaded=true; S.fuelLoaded=true; F.onData(); },
  async saveCarOdo(id,odoLog){ const c=(this.d.cars||[]).find(x=>x.id===id); if(c){ c.odoLog=odoLog; this.save(); this.push(); } },
  async saveCar(car,cost){ F.keepOdo(car); const up=(arr,x)=>{ const i=arr.findIndex(y=>y.id===x.id); if(i>=0) arr[i]=x; else arr.push(x); };
    this.d.cars=this.d.cars||[]; this.d.costs=this.d.costs||[]; up(this.d.cars,car); if(cost) up(this.d.costs,Object.assign({id:car.id},cost)); this.save(); this.push(); },
  async saveCost(id,o){ this.d.costs=(this.d.costs||[]).filter(x=>x.id!==id); this.d.costs.push(Object.assign({}, o, {id})); this.save(); this.push(); },
  async deleteCost(id){ this.d.costs=(this.d.costs||[]).filter(x=>x.id!==id); this.save(); this.push(); },
  async deleteCar(id){ this.d.cars=(this.d.cars||[]).filter(x=>x.id!==id); this.d.costs=(this.d.costs||[]).filter(x=>x.id!==id); this.save(); this.push(); },
  async saveEmp(e){ this.d.emps=this.d.emps||[]; const i=this.d.emps.findIndex(x=>x.id===e.id); if(i>=0) this.d.emps[i]=e; else this.d.emps.push(e); this.save(); this.push(); },
  async deleteEmp(e){ this.d.emps=(this.d.emps||[]).filter(x=>x.id!==e.id); this.save(); this.push(); },
  async saveFuel(docs){ this.d.fuel=this.d.fuel||[]; docs.forEach(x=>{ const i=this.d.fuel.findIndex(y=>y.id===x.id); if(i>=0) this.d.fuel[i]=x; else this.d.fuel.push(x); }); this.save(); this.push(); },
  async deleteFuel(id){ this.d.fuel=(this.d.fuel||[]).filter(x=>x.id!==id); this.save(); this.push(); },
  async bulkEmps(list){ this.d.emps=this.d.emps||[]; list.forEach(e=>{ const i=this.d.emps.findIndex(x=>x.id===e.id); if(i>=0) this.d.emps[i]=e; else this.d.emps.push(e); }); this.save(); this.push(); },
  async bulkCars(list){ list.forEach(x=>F.keepOdo(x.car)); const up=(arr,x)=>{ const i=arr.findIndex(y=>y.id===x.id); if(i>=0) arr[i]=x; else arr.push(x); }; this.d.cars=this.d.cars||[]; this.d.costs=this.d.costs||[];
    list.forEach(x=>{ up(this.d.cars,x.car); if(x.cost) up(this.d.costs,Object.assign({id:x.car.id},x.cost)); }); this.save(); this.push(); },
  async saveSettings(s){ this.d.settings=s; this.save(); this.push(); },
  async saveVehicle(v){ const i=this.d.vehicles.findIndex(x=>x.id===v.id); if(i>=0) this.d.vehicles[i]=v; else this.d.vehicles.push(v); this.save(); this.push(); },
  async deleteVehicle(v){ this.d.vehicles=this.d.vehicles.filter(x=>x.id!==v.id); this.save(); this.push(); },
  async saveLog(l){ const i=this.d.logs.findIndex(x=>x.id===l.id); if(i>=0) this.d.logs[i]=l; else this.d.logs.push(l); this.save(); this.push(); },
  async deleteLog(l){ this.d.logs=this.d.logs.filter(x=>x.id!==l.id); this.save(); this.push(); },
  async saveUser(u,pin){ let x=this.d.users.find(y=>y.id===u.id); if(!x){ x={id:u.id}; this.d.users.push(x); } Object.assign(x, pub(u)); if(pin) x.pinHash=F.pinHash(u.id,pin); this.save(); this.push(); },
  /* luni vechi: in demo totul este deja in memorie */
  hasMonth(){ return true; },
  span(){ return true; },
  async loadMonths(){ return 0; },
  async saveClose(ym,doc){ this.d.closed=this.d.closed||{}; this.d.closed[ym]=Object.assign({}, doc, {month:ym}); this.save(); this.push(); },
  async deleteClose(ym){ if(this.d.closed) delete this.d.closed[ym]; this.save(); this.push(); },
  /* jurnal de modificari */
  async addChange(r){ this.d.changes=this.d.changes||[]; this.d.changes.push(Object.assign({id:F.uid()}, r)); if(this.d.changes.length>3000) this.d.changes=this.d.changes.slice(-3000); this.save(); },
  async listChanges(since){ const vis=F.visibleProjects(); return (this.d.changes||[]).filter(r=>r.at>=since && (F.isAdmin() || vis.includes(r.project))).map(r=>Object.assign({}, r)).sort((a,b)=>b.at-a.at); },
  /* numarul auto corectat: masina primeste alt id, iar contractul, alimentarile, rutele si citirile o urmeaza */
  async renameCar(oldId, car, cost){ const d=this.d, nid=car.id; d.cars=(d.cars||[]).filter(c=>c.id!==oldId && c.id!==nid); d.cars.push(car); d.cars.forEach(c=>{ if(c.replaces===oldId) c.replaces=nid; });
    const oc=(d.costs||[]).find(c=>c.id===oldId), cc=cost||oc; d.costs=(d.costs||[]).filter(c=>c.id!==oldId && c.id!==nid); if(cc) d.costs.push(Object.assign({}, cc, {id:nid}));
    (d.fuel||[]).forEach(f=>{ if(f.carId===oldId){ f.carId=nid; f.id=nid+'_'+f.month; } }); d.vehicles.forEach(v=>{ if(!F.noReg(v) && F.plateId(v.plate)===oldId) v.plate=car.plate; }); d.logs.forEach(l=>{ if(l.carId===oldId) l.carId=nid; });
    Object.keys(d.closed||{}).forEach(ym=>{ const cs=d.closed[ym].cars||{}; if(cs[oldId]){ cs[nid]=Object.assign({}, cs[oldId], {plate:car.plate}); delete cs[oldId]; } }); this.save(); this.push(); },
  /* copie de siguranta: aceeasi forma ca in Firebase (lunile inchise stau langa alimentari, jurnalul langa citirile de km) */
  async exportAll(){ const d=JSON.parse(JSON.stringify(this.d)), projects={};
    const pr=p=>(projects[p]=projects[p]||{vehicles:[], logs:[], employees:[]}); (d.settings.projects||[]).forEach(pr);
    d.vehicles.forEach(v=>pr(v.project).vehicles.push(v)); d.logs.forEach(l=>pr(l.project).logs.push(l)); (d.emps||[]).forEach(e=>pr(e.project).employees.push(e));
    (d.changes||[]).forEach(r=>{ if(r.project) pr(r.project).logs.push(Object.assign({}, r, {chg:r.at})); });
    const fuel=(d.fuel||[]).concat(Object.keys(d.closed||{}).map(ym=>Object.assign({}, d.closed[ym], {id:'_close_'+ym, carId:'_close', month:ym, close:true})));
    return {settings:d.settings, users:d.users.map(pub), cars:d.cars||[], costs:d.costs||[], fuel, projects}; },
  async importAll(b, onStep){ const d=this.d, all=k=>[].concat.apply([], Object.keys(b.projects||{}).map(p=>((b.projects[p]||{})[k]||[]).map(x=>Object.assign({}, x, {project:p}))));
    const lg=all('logs'), closed={}; (b.fuel||[]).filter(f=>f.close).forEach(f=>{ const x=Object.assign({}, f); delete x.id; delete x.carId; delete x.close; closed[f.month]=x; });
    const next={cars:(b.cars||[]).slice(), costs:(b.costs||[]).slice(), fuel:(b.fuel||[]).filter(f=>!f.close), vehicles:all('vehicles'), emps:all('employees'), logs:lg.filter(l=>l.chg==null)};
    let set=0, del=0, same=0; const cmp=(o,n)=>{ const m={}; (o||[]).forEach(x=>{ m[x.id]=F.stable(x); }); const seen={}; (n||[]).forEach(x=>{ seen[x.id]=1; if(m[x.id]===undefined || m[x.id]!==F.stable(x)) set++; else same++; }); Object.keys(m).forEach(id=>{ if(!seen[id]) del++; }); };
    Object.keys(next).forEach(k=>cmp(d[k],next[k])); cmp(Object.keys(d.closed||{}).map(ym=>Object.assign({id:ym}, d.closed[ym])), Object.keys(closed).map(ym=>Object.assign({id:ym}, closed[ym])));
    /* jurnalul nu se sterge la restaurare: randurile din fisier + cele scrise dupa copie */
    const fj=lg.filter(l=>l.chg!=null).map(l=>Object.assign({}, l, {at:l.chg})), have={}; fj.forEach(r=>{ have[r.id]=1; }); const stay=(b.settings && b.settings.projects)||[], keepJ=(d.changes||[]).filter(r=>!have[r.id]).map(r=>stay.indexOf(r.project)>=0?r:Object.assign({}, r, {project:stay[0]||''})).filter(r=>r.project); set+=fj.length-(d.changes||[]).filter(r=>have[r.id]).length;
    const st=Object.assign({}, b.settings), bk=F.bkBest(d.settings, b); if(bk) st.bk=bk; else delete st.bk; if(F.stable(st)!==F.stable(d.settings)) set++;
    Object.assign(d, next, {settings:st, closed, changes:fj.concat(keepJ).sort((x,y)=>x.at-y.at)});
    if(onStep) onStep(1,1); this.save(); this.push(); return {set, del, same}; }
};
/* data ultimei copii de siguranta este despre ce a facut utilizatorul, nu despre date: dupa restaurare ramane cea mai noua dintre cea de acum si data fisierului */
F.bkBest = (cur, b) => { const t=b && b.at?Date.parse(b.at):NaN, list=[(cur||{}).bk, isNaN(t)?null:{at:t, by:b.by||''}].filter(x=>x && x.at); return list.sort((x,y)=>y.at-x.at)[0]||null; };
function seedDemo(){
  const loc=(name,county)=>{ const l=(window.LOCALITATI||[]).find(x=>x[0]===name && x[1]===county); return l?{name:l[0],county:l[1],lat:l[2],lng:l[3]}:null; };
  const dep={name:'DBS',county:'',lat:44.4584,lng:25.9733,depot:true}, emps=[], cars=[];
  const mk=(project,plate,driver,program,itp,names)=>{
    const stops=names.map(n=>loc(n[0],n[1])).filter(Boolean).concat([Object.assign({},dep)]);
    const passengers=[]; stops.slice(0,-1).forEach((s,i)=>{ const e={id:F.uid(), project, name:'Angajat '+plate.slice(2,5)+'-'+(i+1), loc:{name:s.name,county:s.county,lat:s.lat,lng:s.lng}, note:''};
      emps.push(e); passengers.push({name:e.name, empId:e.id, stop:s.name+'|'+s.county}); });
    cars.push({id:F.plateId(plate), plate, model:'Microbuz demo', seats:7, itp, note:''});
    let km=0; for(let i=1;i<stops.length;i++) km+=F.hav(stops[i-1],stops[i]); km*=1.3;
    if(stops.length>1) stops[0].start=true;
    return { id:F.uid(), project, plate, driver, program, roundTrips:1, passengers, stops, routeKm:km, routeMin:km/45*60,
      routeGeom:F.encodePoly(stops.map(s=>[s.lat,s.lng])), routeSrc:'demo', note:'' };
  };
  const plus=n=>{ const d=new Date(); d.setDate(d.getDate()+n); return F.iso(d); };
  const users=[{id:'demo-admin',name:'Administrator (demo)',role:'admin',projects:[],active:true,pin:'1234'},
    {id:'demo-op',name:'Operator LCW (demo)',role:'operator',projects:['LCW'],active:true,pin:'1111'},
    {id:'demo-viz',name:'Vizualizare (demo)',role:'viewer',projects:[],active:true,pin:'2222'}];
  users.forEach(u=>{ u.pinHash=F.pinHash(u.id,u.pin); delete u.pin; });
  const s=F.defSettings(); s.depot={name:'DBS',lat:dep.lat,lng:dep.lng};
  const vehicles=[
    mk('ADR','B 001 DEM','Șofer Demo 1','',plus(400),[['Poroinica','DB'],['Ionești','DB'],['Potlogeni-Deal','DB'],['Palanca','GR']]),
    mk('LCW','B 002 DEM','Șofer Demo 2','',plus(20),[['Zidurile','DB'],['Drăgăneasca','GR']]),
    mk('LCW','B 003 DEM','Șofer Demo 3','','',[['Trestieni','GR']])
  ];
  const v0=vehicles[1], logs=[
    {id:F.uid(),vehicleId:v0.id,project:v0.project,date:plus(-30),odo:120000,liters:null,cost:null,note:'citire inițială',by:'demo'},
    {id:F.uid(),vehicleId:v0.id,project:v0.project,date:plus(-15),odo:121650,liters:140,cost:1050,note:'',by:'demo'},
    {id:F.uid(),vehicleId:v0.id,project:v0.project,date:plus(-1),odo:123240,liters:132,cost:990,note:'',by:'demo'}];
  [['LCW','Angajat fără mașină 1','Tărtășești','DB'],['LCW','Angajat fără mașină 2','Joița','GR'],['ADR','Angajat fără mașină 3','Ghimpați','DB']].forEach(a=>{ const l=loc(a[2],a[3]); emps.push({id:F.uid(), project:a[0], name:a[1], loc:l, note:''}); });
  cars.push({id:'B004DEM', plate:'B 004 DEM', model:'Microbuz demo', seats:9, itp:plus(200), note:'fără rută'});
  const costs=[{id:'B001DEM', kmContract:120000, kmUnit:'total', from:plus(-365), to:plus(730), costMonth:3200, cardLimit:2500},
               {id:'B002DEM', kmContract:20000, kmUnit:'an', from:plus(-700), to:plus(60), costMonth:2900, cardLimit:1800}];
  const pm=(()=>{ const t=new Date(); t.setDate(1); t.setMonth(t.getMonth()-1); return F.iso(t).slice(0,7); })();
  const fuel=[{id:'B001DEM_'+pm, carId:'B001DEM', month:pm, liters:455, cost:3410, items:[{date:pm+'-04',liters:150,cost:1125,odo:118200,note:''},{date:pm+'-14',liters:152,cost:1140,odo:119050,note:''},{date:pm+'-25',liters:153,cost:1145,odo:119900,note:''}]},
              {id:'B002DEM_'+pm, carId:'B002DEM', month:pm, liters:118, cost:890, items:[{date:pm+'-09',liters:60,cost:452,odo:null,note:''},{date:pm+'-22',liters:58,cost:438,odo:null,note:''}]}];
  emps.forEach(e=>{ const m=e.name.match(/Angajat (\d+)-/); e.program=m?(m[1]==='001'?'Intermediar':m[1]==='002'?'Tura A':'Tura B'):''; });
  emps.filter(e=>!e.program).forEach((e,i)=>{ e.program=['Tura A','Tura B','Intermediar'][i%3]; });
  return { users, settings:s, vehicles, logs, cars, costs, emps, fuel, session:null };
}

/* ---------- strat de date: FIREBASE ---------- */
const Fb = {
  un:[], pun:[], pkey:null, pv:{}, pl:{}, xf:{}, xl:{}, xc:{}, lm:{}, sf:[], sc:{}, fuelFrom:'', logCut:'', gen:0,
  async start(){
    firebase.initializeApp(window.FLOTA_CONFIG.firebase);
    this.auth=firebase.auth(); this.fs=firebase.firestore(); this.fs.settings({ignoreUndefinedProperties:true});
    await new Promise((res,rej)=>{ const un=this.auth.onAuthStateChanged(u=>{ un(); if(u) res(); else this.auth.signInAnonymously().then(res,rej); }, rej); });
  },
  me(){ return this.auth.currentUser.uid; },
  async isSetUp(){ return (await this.fs.doc('meta/setup').get()).exists; },
  async listUsers(){ const q=await this.fs.collection('users').get(); return q.docs.map(d=>pub(Object.assign({id:d.id}, d.data()))); },
  async bootstrap(name,pin){
    const id=this.fs.collection('users').doc().id, b=this.fs.batch();
    b.set(this.fs.doc('users/'+id), {name, role:'admin', projects:[], active:true});
    b.set(this.fs.doc('userSecrets/'+id), {pinHash:F.pinHash(id,pin)});
    b.set(this.fs.doc('meta/settings'), F.defSettings());
    b.set(this.fs.doc('meta/setup'), {at:Date.now()});
    await b.commit(); return id;
  },
  async login(id,pin){
    try{ await this.fs.doc('sessions/'+this.me()).set({userId:id, pinHash:F.pinHash(id,pin), at:Date.now()}); }
    catch(e){ if(e && e.code==='permission-denied') throw new Error('PIN greșit sau utilizator inactiv.'); throw e; }
    return (await this.listUsers()).find(u=>u.id===id);
  },
  async resume(){
    const s=await this.fs.doc('sessions/'+this.me()).get(); if(!s.exists) return null;
    const u=(await this.listUsers()).find(x=>x.id===s.data().userId); return u && u.active ? u : null;
  },
  async logout(){ this.stop(); try{ await this.fs.doc('sessions/'+this.me()).delete(); }catch(e){} },
  stop(){ this.un.concat(this.pun).forEach(f=>f()); if(this.cun) this.cun(); this.cun=null; this.ckey=null; this.un=[]; this.pun=[]; this.pkey=null; this.pv={}; this.pl={}; this.pe={}; this.xf={}; this.xl={}; this.xc={}; this.lm={}; this.gen++; this.sf=[]; this.sc={}; S.cars=[]; S.costs=[]; S.emps=[]; S.fuel=[]; S.closed={}; S.carsLoaded=false; S.peopleLoaded=false; },
  watch(){
    this.stop();
    const err=e=>{ console.error(e); F.onError && F.onError(e); };
    this.un.push(this.fs.doc('meta/settings').onSnapshot(s=>{ S.settings=Object.assign(F.defSettings(), s.data()||{}); this.sub(); F.onData(); }, err));
    this.un.push(this.fs.collection('users').onSnapshot(q=>{
      S.users=q.docs.map(d=>pub(Object.assign({id:d.id}, d.data())));
      const me=S.users.find(u=>S.user && u.id===S.user.id); if(!me || !me.active){ F.onKick(); return; }
      S.user=me; if(S.settings) this.sub(); this.subCosts(); F.onData();
    }, err));
    this.un.push(this.fs.collection('cars').onSnapshot(q=>{ S.cars=q.docs.map(d=>Object.assign({}, d.data(), {id:d.id})); S.carsLoaded=true; F.onData(); }, err));
  },
  // datele de contract se citesc doar de administratori
  subCosts(){
    const key=F.isAdmin()?'a':''; if(key===this.ckey) return; this.ckey=key; if(this.cun){ this.cun(); this.cun=null; } S.costs=[]; S.fuel=[]; S.closed={}; S.fuelLoaded=false; this.sf=[]; this.sc={}; this.xf={}; this.xc={};
    const from=this.fuelFrom=F.monthAdd(F.today().slice(0,7), 1-F.FUEL_MONTHS);
    if(!key) return; const err=e=>{ console.error(e); F.onError && F.onError(e); };
    const u1=this.fs.collection('carCosts').onSnapshot(q=>{ S.costs=q.docs.map(d=>Object.assign({}, d.data(), {id:d.id})); F.onData(); }, err);
    const u2=this.fs.collection('carFuel').where('month','>=',from).onSnapshot(q=>{ const all=q.docs.map(d=>Object.assign({}, d.data(), {id:d.id})); this.sf=all.filter(x=>!x.close); this.sc={}; all.filter(x=>x.close).forEach(x=>{ this.sc[x.month]=x; }); S.fuelLoaded=true; this.mixFuel(); F.onData(); }, err);
    this.cun=()=>{ u1(); u2(); };
  },
  /* ce vine prin ascultare (lunile recente) + ce a fost incarcat la cerere (luni vechi) */
  mixFuel(){ const ids={}; this.sf.forEach(x=>{ ids[x.id]=1; }); S.fuel=this.sf.concat(Object.keys(this.xf).filter(id=>!ids[id]).map(id=>this.xf[id])); S.closed=Object.assign({}, this.xc, this.sc); },
  mixLogs(){ const vis=F.visibleProjects(), live=[].concat.apply([],Object.values(this.pl)), ids={}; live.forEach(x=>{ ids[x.id]=1; }); S.logs=live.concat(Object.keys(this.xl).filter(id=>!ids[id] && vis.includes(this.xl[id].project)).map(id=>this.xl[id])); },
  /* luna este in memorie? (in fereastra incarcata la deschidere sau adusa la cerere) */
  hasMonth(ym){ return !!this.lm[ym] || ((!F.isAdmin() || ym>=this.fuelFrom) && ym+'-01'>=this.logCut); },
  /* tot ce s-a alimentat intre doua date este in memorie? De la „liveFrom” incoace ascultarile aduc tot; mai vechi, doar lunile aduse la cerere */
  span(d1,d2){ const f0=this.fuelFrom+'-01', liveFrom=(F.isAdmin() && f0>this.logCut)?f0:this.logCut; if(d1>=liveFrom) return true;
    for(let m=d1.slice(0,7), e=d2.slice(0,7), g=0; m<=e && g<600; m=F.monthAdd(m,1), g++){ if(!this.lm[m] && m+'-01'<liveFrom) return false; } return true; },
  async loadMonths(yms){ let n=0; const vis=F.visibleProjects();
    for(const ym of yms){ if(this.hasMonth(ym)) continue;
      if(F.isAdmin() && ym<this.fuelFrom){ const q=await this.fs.collection('carFuel').where('month','==',ym).get(); q.docs.forEach(d=>{ const x=Object.assign({}, d.data(), {id:d.id}); if(x.close) this.xc[ym]=x; else this.xf[x.id]=x; }); n+=Math.max(1,q.docs.length); }
      if(ym+'-01'<this.logCut) for(const p of vis){ const q=await this.fs.collection('projects/'+p+'/logs').where('date','>=',ym+'-01').where('date','<=',ym+'-31~').get(); q.docs.forEach(d=>{ this.xl[d.id]=Object.assign({}, d.data(), {id:d.id, project:p}); }); n+=Math.max(1,q.docs.length); }
      this.lm[ym]=1; this.gen++; }
    if(n){ this.mixFuel(); this.mixLogs(); F.onData(); } return n; },
  sub(){
    const vis=F.visibleProjects(), key=vis.join('|'); if(key===this.pkey) return;
    this.pkey=key; this.pun.forEach(f=>f()); this.pun=[]; this.pv={}; this.pl={}; this.pe={};
    const err=e=>{ console.error(e); F.onError && F.onError(e); };
    const c=new Date(); c.setDate(c.getDate()-F.LOG_DAYS); const cutoff=this.logCut=F.iso(c);
    const merge=()=>{ S.vehicles=[].concat.apply([],Object.values(this.pv)); this.mixLogs(); S.emps=[].concat.apply([],Object.values(this.pe)); S.peopleLoaded=vis.every(p=>this.pv[p] && this.pe[p]); F.onData(); };
    vis.forEach(p=>{
      this.pun.push(this.fs.collection('projects/'+p+'/vehicles').onSnapshot(q=>{ this.pv[p]=q.docs.map(d=>Object.assign({}, d.data(), {id:d.id, project:p})); merge(); }, err));
      this.pun.push(this.fs.collection('projects/'+p+'/logs').where('date','>=',cutoff).onSnapshot(q=>{ this.pl[p]=q.docs.map(d=>Object.assign({}, d.data(), {id:d.id, project:p})); merge(); }, err));
      this.pun.push(this.fs.collection('projects/'+p+'/employees').onSnapshot(q=>{ this.pe[p]=q.docs.map(d=>Object.assign({}, d.data(), {id:d.id, project:p})); merge(); }, err));
    });
    if(!vis.length) merge();
  },
  async saveSettings(s){ await this.fs.doc('meta/settings').set(s); },
  async saveVehicle(v, oldProject){
    const data=Object.assign({}, v); delete data.id;
    const ref=this.fs.doc('projects/'+v.project+'/vehicles/'+v.id);
    if(oldProject && oldProject!==v.project){ const b=this.fs.batch(); b.delete(this.fs.doc('projects/'+oldProject+'/vehicles/'+v.id)); b.set(ref,data); await b.commit(); }
    else await ref.set(data);
  },
  async deleteVehicle(v){ await this.fs.doc('projects/'+v.project+'/vehicles/'+v.id).delete(); },
  /* o citire sau o alimentare mai veche decat fereastra ascultata nu mai vine singura inapoi: o tinem in memorie, ca sa apara pe ecran */
  async saveLog(l){ const data=Object.assign({}, l); delete data.id; await this.fs.doc('projects/'+l.project+'/logs/'+l.id).set(data); if(String(l.date).slice(0,10)<this.logCut){ this.xl[l.id]=Object.assign({}, l); this.mixLogs(); F.onData(); } },
  async deleteLog(l){ await this.fs.doc('projects/'+l.project+'/logs/'+l.id).delete(); if(this.xl[l.id]){ delete this.xl[l.id]; this.mixLogs(); F.onData(); } },
  async saveCarOdo(id,odoLog){ const c=S.cars.find(x=>x.id===id); if(!c) return; const data=Object.assign({}, c, {odoLog}); delete data.id; await this.fs.doc('cars/'+id).set(data); },
  async saveCar(car,cost){ F.keepOdo(car);
    const data=Object.assign({}, car); delete data.id; const b=this.fs.batch();
    b.set(this.fs.doc('cars/'+car.id), data); if(cost) b.set(this.fs.doc('carCosts/'+car.id), cost); await b.commit();
  },
  async saveCost(id,o){ const d=Object.assign({}, o); delete d.id; await this.fs.doc('carCosts/'+id).set(d); },
  async deleteCost(id){ await this.fs.doc('carCosts/'+id).delete(); },
  async deleteCar(id){ const b=this.fs.batch(); b.delete(this.fs.doc('cars/'+id)); b.delete(this.fs.doc('carCosts/'+id)); await b.commit(); },
  async bulkDel(paths){ for(let i=0;i<paths.length;i+=200){ const part=paths.slice(i,i+200);
      try{ const b=this.fs.batch(); part.forEach(x=>b.delete(this.fs.doc(x))); await b.commit(); }catch(e){ for(const x of part) await this.fs.doc(x).delete(); } } },
  /* numarul auto corectat (doar administratorul): masina primeste alt id; contractul, alimentarile din toate lunile, lunile inchise, rutele si citirile o urmeaza */
  async renameCar(oldId, car, cost){ const nid=car.id, ops=[], del=[], d=Object.assign({}, car); delete d.id; ops.push(['cars/'+nid, d]);
    const oc=S.costs.find(c=>c.id===oldId), cc=cost||oc; if(cc){ const x=Object.assign({}, cc); delete x.id; ops.push(['carCosts/'+nid, x]); } if(oc) del.push('carCosts/'+oldId);
    (await this.fs.collection('carFuel').where('carId','==',oldId).get()).docs.forEach(s=>{ const x=s.data(); x.carId=nid; ops.push(['carFuel/'+nid+'_'+x.month, x]); del.push('carFuel/'+s.id); });
    (await this.fs.collection('carFuel').where('carId','==','_close').get()).docs.forEach(s=>{ const x=s.data(); if(x.cars && x.cars[oldId]){ x.cars[nid]=Object.assign({}, x.cars[oldId], {plate:car.plate}); delete x.cars[oldId]; ops.push(['carFuel/'+s.id, x]); } });
    S.cars.filter(c=>c.replaces===oldId && c.id!==oldId).forEach(c=>{ const x=Object.assign({}, c, {replaces:nid}); delete x.id; ops.push(['cars/'+c.id, x]); });
    S.vehicles.filter(v=>!F.noReg(v) && F.plateId(v.plate)===oldId).forEach(v=>{ const x=Object.assign({}, v, {plate:car.plate}); delete x.id; ops.push(['projects/'+v.project+'/vehicles/'+v.id, x]); });
    for(const p of (S.settings.projects||[])){ (await this.fs.collection('projects/'+p+'/logs').where('carId','==',oldId).get()).docs.forEach(s=>{ const x=s.data(); x.carId=nid; ops.push(['projects/'+p+'/logs/'+s.id, x]); }); }
    await this.bulk(ops); del.push('cars/'+oldId); await this.bulkDel(del);
    Object.keys(this.xf).forEach(id=>{ if(this.xf[id].carId===oldId) delete this.xf[id]; }); Object.keys(this.xl).forEach(id=>{ if(this.xl[id].carId===oldId) this.xl[id].carId=nid; }); this.lm={}; this.gen++; this.xc={}; this.mixFuel(); this.mixLogs(); },
  async saveEmp(e, oldProject){
    const data=Object.assign({}, e); delete data.id; const ref=this.fs.doc('projects/'+e.project+'/employees/'+e.id);
    if(oldProject && oldProject!==e.project){ const b=this.fs.batch(); b.delete(this.fs.doc('projects/'+oldProject+'/employees/'+e.id)); b.set(ref,data); await b.commit(); }
    else await ref.set(data);
  },
  async deleteEmp(e){ await this.fs.doc('projects/'+e.project+'/employees/'+e.id).delete(); },
  // scriere in bloc; daca un lot este refuzat, se reia document cu document
  async bulk(ops){
    for(let i=0;i<ops.length;i+=200){ const part=ops.slice(i,i+200);
      try{ const b=this.fs.batch(); part.forEach(o=>b.set(this.fs.doc(o[0]),o[1])); await b.commit(); }
      catch(e){ for(const o of part) await this.fs.doc(o[0]).set(o[1]); } }
  },
  async saveFuel(docs){ await this.bulk(docs.map(x=>{ const o=Object.assign({}, x); delete o.id; return ['carFuel/'+x.id, o]; })); let old=0; docs.forEach(x=>{ if(x.month<this.fuelFrom){ this.xf[x.id]=Object.assign({}, x); old++; } }); if(old){ this.mixFuel(); F.onData(); } },
  async deleteFuel(id){ await this.fs.doc('carFuel/'+id).delete(); if(this.xf[id]){ delete this.xf[id]; this.mixFuel(); F.onData(); } },
  /* luna inchisa in Costuri: un singur document pe luna, langa alimentari (colectie doar pentru administratori) */
  async saveClose(ym,doc){ const o=Object.assign({}, doc, {carId:'_close', month:ym, close:true}); delete o.id; await this.fs.doc('carFuel/_close_'+ym).set(o); if(ym<this.fuelFrom){ this.xc[ym]=Object.assign({id:'_close_'+ym}, o); this.mixFuel(); F.onData(); } },
  async deleteClose(ym){ await this.fs.doc('carFuel/_close_'+ym).delete(); if(this.xc[ym]){ delete this.xc[ym]; this.mixFuel(); F.onData(); } },
  /* jurnal de modificari: stau langa citirile de km ale proiectului, fara campul „date”, deci nu se incarca la deschidere; se citesc doar cand deschizi Jurnalul */
  async addChange(r){ if(!r.project) return; const o={chg:r.at, by:r.by||'', kind:r.kind||'', op:r.op||'', ref:r.ref||'', label:r.label||'', what:r.what||'', pj:r.pj||''}; await this.fs.collection('projects/'+r.project+'/logs').doc().set(o); },
  async listChanges(since){ const out=[]; for(const p of F.visibleProjects()){ (await this.fs.collection('projects/'+p+'/logs').where('chg','>=',since).get()).docs.forEach(d=>{ const x=d.data(); out.push(Object.assign({}, x, {id:d.id, project:p, at:x.chg})); }); } return out.sort((a,b)=>b.at-a.at); },
  /* copie de siguranta (doar administratorul): toate colectiile, cu tot istoricul */
  async exportAll(){ const get=async c=>(await this.fs.collection(c).get()).docs.map(d=>Object.assign({}, d.data(), {id:d.id})), projects={};
    const out={settings:JSON.parse(JSON.stringify(S.settings)), users:await get('users'), cars:await get('cars'), costs:await get('carCosts'), fuel:await get('carFuel'), projects};
    for(const p of (S.settings.projects||[])) projects[p]={vehicles:await get('projects/'+p+'/vehicles'), logs:await get('projects/'+p+'/logs'), employees:await get('projects/'+p+'/employees')};
    return out; },
  /* restaurare: baza devine identica cu fisierul (in afara de utilizatori si PIN-uri, care raman cum sunt) */
  async importAll(b, onStep){ const ops=[], keep={}, del=[], cur={}, jr={}; let same=0;
    const projs=Array.from(new Set((S.settings.projects||[]).concat((b.settings&&b.settings.projects)||[], Object.keys(b.projects||{}))));
    /* 1. ce este acum in baza (se citeste oricum, ca sa stim ce trebuie sters); un document identic cu cel din fisier nu se mai scrie */
    const scan=async c=>{ (await this.fs.collection(c).get()).docs.forEach(d=>{ const x=d.data(); cur[c+'/'+d.id]=F.stable(x); if(x && x.chg!=null) jr[c+'/'+d.id]=x; }); };
    for(const c of ['cars','carCosts','carFuel']) await scan(c);
    for(const p of projs) for(const k of ['vehicles','logs','employees']) await scan('projects/'+p+'/'+k);
    const put=(path,x)=>{ const o=Object.assign({}, x); delete o.id; keep[path]=1; if(cur[path]!==undefined && cur[path]===F.stable(o)) same++; else ops.push([path,o]); };
    (b.cars||[]).forEach(x=>put('cars/'+x.id,x)); (b.costs||[]).forEach(x=>put('carCosts/'+x.id,x)); (b.fuel||[]).forEach(x=>put('carFuel/'+x.id,x));
    Object.keys(b.projects||{}).forEach(p=>['vehicles','logs','employees'].forEach(k=>((b.projects[p]||{})[k]||[]).forEach(x=>put('projects/'+p+'/'+k+'/'+x.id,x))));
    /* 2. se sterge ce nu este in fisier; randurile de jurnal raman (nu se pierde urma a ce s-a facut dupa copie) */
    Object.keys(cur).forEach(path=>{ if(!keep[path] && !jr[path]) del.push(path); });
    /* randurile de jurnal scrise intr-un proiect care nu mai exista dupa restaurare se muta in primul proiect ramas, ca sa se mai vada in Jurnal */
    const stay=(b.settings && b.settings.projects)||[];
    Object.keys(jr).forEach(path=>{ const seg=path.split('/'); if(keep[path] || stay.indexOf(seg[1])>=0) return; if(stay.length) ops.push(['projects/'+stay[0]+'/logs/'+seg[3], jr[path]]); del.push(path); });
    const st=Object.assign({}, b.settings), bk=F.bkBest(S.settings, b); if(bk) st.bk=bk; else delete st.bk; const setCh=F.stable(st)!==F.stable(S.settings);
    const tot=ops.length+del.length+1; let done=0; if(onStep) onStep(0,tot);
    for(let i=0;i<ops.length;i+=200){ await this.bulk(ops.slice(i,i+200)); done=Math.min(ops.length,i+200); if(onStep) onStep(done,tot); }
    for(let i=0;i<del.length;i+=200){ await this.bulkDel(del.slice(i,i+200)); done=ops.length+Math.min(del.length,i+200); if(onStep) onStep(done,tot); }
    if(setCh) await this.fs.doc('meta/settings').set(st); if(onStep) onStep(tot,tot);
    this.xf={}; this.xl={}; this.xc={}; this.lm={}; this.gen++; this.mixFuel(); this.mixLogs(); return {set:ops.length+(setCh?1:0), del:del.length, same}; },
  async bulkEmps(list){ await this.bulk(list.map(e=>{ const d=Object.assign({}, e); delete d.id; return ['projects/'+e.project+'/employees/'+e.id, d]; })); },
  async bulkCars(list){ const ops=[]; list.forEach(x=>{ F.keepOdo(x.car); const d=Object.assign({}, x.car); delete d.id; ops.push(['cars/'+x.car.id, d]); if(x.cost) ops.push(['carCosts/'+x.car.id, x.cost]); }); await this.bulk(ops); },
  async saveUser(u,pin){
    const b=this.fs.batch();
    b.set(this.fs.doc('users/'+u.id), {name:u.name, role:u.role, projects:u.projects||[], active:u.active!==false});
    if(pin) b.set(this.fs.doc('userSecrets/'+u.id), {pinHash:F.pinHash(u.id,pin)});
    await b.commit();
  },
  newUserId(){ return this.fs.collection('users').doc().id; }
};

const cfg=(window.FLOTA_CONFIG&&window.FLOTA_CONFIG.firebase)||{};
F.mode = cfg.apiKey ? 'firebase' : 'demo';
F.DB = F.mode==='firebase' ? Fb : Local;
})();
