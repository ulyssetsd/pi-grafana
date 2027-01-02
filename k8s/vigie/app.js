const $=s=>document.querySelector(s)
const esc=x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const num=(n,d=0)=>n==null?'—':n.toLocaleString('fr-FR',{maximumFractionDigits:d})
const bytes=n=>n==null?'—':n>=1e9?num(n/1e9,1)+' Go':n>=1e6?num(n/1e6,1)+' Mo':num(n/1e3)+' ko'
const when=t=>new Date(t).toLocaleString('fr-FR',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})
const tabs={accueil:['Accueil','M3 10 12 3 21 10V21H15V14H9V21H3Z'],services:['Services','M3 4H21V10H3ZM3 14H21V20H3ZM7 7H8M7 17H8'],alertes:['Alertes','M4 17H20L18 14V9A6 6 0 0 0 6 9V14ZM10 20Q12 23 14 20'],infra:['Infra','M9 3H15V9H9ZM12 9V13M5 17V13H19V17M2 17H8V22H2ZM16 17H22V22H16Z']}
const pill=(s,w=false)=>`<span class="pill ${w?'warn':''}">${esc(s)}</span>`
const stat=(key,v)=>`<div><small>${key}</small><b>${v}</b></div>`
const bar=(key,n,label)=>`<div class="metric"><div class="row"><span>${key}</span><b>${label}</b></div><progress class="${n>85?'hot':''}" value="${n}" max="100"></progress></div>`
let state,reg,sub,services=[],generation=0,install
const page=()=>Object.hasOwn(tabs,location.hash.slice(1))?location.hash.slice(1):'accueil'
window.onbeforeinstallprompt=e=>{e.preventDefault();install=e;render()}
async function api(path,data={}){
  const r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
  if(r.status===401){$('#view').innerHTML='<h1>Bienvenue sur Vigie</h1><section><p>Connecte-toi avec ton compte administrateur Grafana, puis reviens ici.</p><a class="link" href="/login?redirectTo=%2Fvigie%2F">Ouvrir Grafana →</a></section>';throw Error('Session Grafana requise.')}
  if(!r.ok)throw Error(({403:'Accès réservé à l’administrateur Grafana.',409:'Cette instance a changé. Actualise la liste.',502:'Envoi du test impossible. Vérifie les permissions.'})[r.status]||'Opération impossible. Vérifie le réseau local ou WireGuard.')
  return r.json()
}
function machine(id,infra=false){
  const n=state.nodes.find(x=>x.name===id)
  const title=id==='pi5'?'Raspberry Pi 5':'Dell Inspiron'
  const head=`<div class="row"><h3>${title}</h3>${n?pill('En ligne'):pill('Sans mesure',true)}</div>`
  if(!n)return '<section>'+head+'</section>'
  const fans=n.fans.map(f=>num(f)).join(' / ')||'—'
  return `<section>${head}<small>${id} · ${id==='pi5'?'Contrôle':'Calcul'} · ${Math.floor(n.uptime/86400)} j ${Math.floor(n.uptime/3600)%24} h</small>
  ${infra?`<div class="stats">${stat('↓ Réception',bytes(n.rx)+'/s')}${stat('↑ Envoi',bytes(n.tx)+'/s')}</div>`+n.disks.map(d=>bar(d.path==='/'?'SSD système':'Disque USB',100-100*d.free/d.size,bytes(d.free)+' libres / '+bytes(d.size))).join(''):
  `<div class="stats">${stat('Température CPU',num(n.temp,1)+' °C')}${stat('Ventilation · tr/min',fans)}</div>`+bar('Processeur',n.cpu||0,num(n.cpu)+' %')+bar('Mémoire',100*n.used/n.total,bytes(n.used)+' / '+bytes(n.total))+
  (n.level!=null?`<small style="margin-top:14px">Ventilateur au palier ${n.level} sur 4</small>`:'')}</section>`
}
function render(){
  if(!state)return
  const p=page(), active=state.events.filter(x=>!x.finish), stale=Date.now()-state.synced>65000
  $('nav').innerHTML=Object.entries(tabs).map(([k,[name,d]])=>`<a href="#${k}" class="${p===k?'active':''}"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="${d}"/></svg>${name}${k==='alertes'&&active.length?' · '+active.length:''}</a>`).join('')
  const grid='<div class="grid">'+['pi5','dell'].map(n=>machine(n,p==='infra')).join('')+'</div>'
  const incident=x=>`<article class="${x.finish?'':'warn'}"><div><b>${esc(x.title)}</b><time>${when(x.start)}${x.finish?' → '+when(x.finish):''}</time></div>${pill(x.finish?'Résolue':'En cours',!x.finish)}</article>`
  let html=stale?'<article class="warn">Synchronisation des alertes interrompue. État à confirmer.</article>':''
  if(p==='accueil')html+=`<h1>Vue d’ensemble</h1><section class="hero"><small>MON HOMELAB</small><strong><span>${state.nodes.length}/2</span> machines en ligne</strong><div class="row"><b>${stale?'Alertes indisponibles':active.length?active.length+' alerte'+(active.length>1?'s actives':' active'):'Aucune alerte active'}</b><button data-do="alerts">Voir les alertes →</button></div></section>${active.slice(0,1).map(incident).join('')}<h2>Machines</h2>${grid}${install?'<button data-do="install">Installer Vigie</button>':''}`
  if(p==='infra')html+='<h1>Infrastructure</h1>'+grid+'<h2>Administration</h2><section><a class="link" href="/">Grafana ↗</a><a class="link" href="https://portainer.ulyssetassidis.fr/">Portainer ↗</a><a class="link" href="https://wg-easy.ulyssetassidis.fr/">WireGuard ↗</a></section>'
  if(p==='alertes')html+=`<h1>Alertes</h1><section><h3>Notifications sur cet appareil</h3><p>${state.subscribed?'Activées pour les alertes et les retours à la normale.':"Reçois les nouvelles alertes et leur résolution, même lorsque Vigie est fermée."}</p>${reg&&'PushManager'in window?'<button data-do="push">'+(state.subscribed?'Désactiver':'Activer et tester')+'</button>':'<small>Installe Vigie sur ton écran d’accueil et ouvre-la depuis son icône pour activer les notifications.</small>'}</section><h2>En cours · ${active.length}</h2>${active.map(incident).join('')}<a class="link" href="/alerting/list">Règles Grafana ↗</a><h2>Historique · 90 jours</h2>${state.events.filter(x=>x.finish).map(incident).join('')||'<p class="muted">Aucune alerte résolue enregistrée.</p>'}`
  if(p==='services'){
    const open=new Set([...document.querySelectorAll('details[open]')].map(e=>e.id))
    html+='<h1>Services</h1><p class="muted">'+services.filter(x=>x.ready).length+' / '+services.length+' instances prêtes · applications gérées</p>'
    for(const ns of new Set(services.map(x=>x.ns))){
      html+='<h2>'+esc(ns)+'</h2>'
      services.forEach((s,i)=>{if(s.ns===ns)html+=`<details id="p${s.uid}" ${open.has('p'+s.uid)?'open':''}><summary><div class="grow"><b>${esc(s.app)}</b><small>${esc(s.node||'En attente')} · ${s.restarts} redémarrage(s)</small></div>${pill(s.ready?'Prêt':'Indisponible',!s.ready)}</summary><div class="actions">${s.containers.map((c,j)=>`<button data-do="logs" data-i="${i}" data-j="${j}">Logs · ${esc(c)}</button>`).join('')}${s.restart?`<button class="danger" data-do="restart" data-i="${i}">Redémarrer</button>`:''}</div></details>`})
    }
  }
  $('#view').innerHTML=html
}
function error(e){$('#status').textContent=e.message;$('#stamp').textContent='À vérifier'}
async function refresh(){
  const g=++generation
  try{
    const [s,list]=await Promise.all([api('state',{endpoint:sub?.endpoint}),page()==='services'?api('services'):null])
    if(g!==generation)return
    state=s;if(list)services=list
    $('#stamp').textContent='Mis à jour à '+new Date().toLocaleTimeString('fr-FR')
    $('#status').textContent='';render()
  }catch(e){if(g===generation)error(e)}
}
const modal=$('dialog')
$('#close').onclick=()=>modal.close()
$('#view').onclick=async e=>{
  const btn=e.target.closest('button');if(!btn)return
  const {do:act,i,j}=btn.dataset,s=services[i]
  btn.disabled=true
  try{
    if(act==='alerts')location.hash='alertes'
    if(act==='install'){await install.prompt();install=null;render()}
    if(act==='push'){
      if(state.subscribed){await api('unsubscribe',{endpoint:sub.endpoint});await sub.unsubscribe();sub=null}
      else{
        if(await Notification.requestPermission()!=='granted')throw Error('Autorise les notifications dans les réglages du site.')
        sub=await reg.pushManager.getSubscription()||await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:state.key})
        await api('subscribe',{sub})
      }
      await refresh()
    }
    if(act==='logs'){
      const logs=await api('logs',{ns:s.ns,uid:s.uid,container:s.containers[j]})
      $('#detail').innerHTML='<h3>'+esc(s.app)+'</h3><pre></pre>'
      $('pre').textContent=logs||'Aucune ligne disponible.';modal.showModal();$('pre').scrollTop=$('pre').scrollHeight
    }
    if(act==='restart'&&confirm('Redémarrer '+s.ns+' / '+s.app+' sur '+s.node+' ? Une interruption est possible.')){
      await api('restart',{ns:s.ns,uid:s.uid});await refresh();$('#status').textContent='Redémarrage demandé pour '+s.app
    }
  }catch(err){error(err);scrollTo(0,0)}finally{btn.disabled=false}
}
$('#refresh').onclick=refresh
window.onhashchange=()=>{scrollTo(0,0);refresh()}
document.onvisibilitychange=()=>{if(!document.hidden)refresh()}
setInterval(()=>{if(!document.hidden&&!modal.open)refresh()},20000)
refresh()
if('serviceWorker'in navigator)navigator.serviceWorker.register('sw.js').then(()=>navigator.serviceWorker.ready).then(async r=>{
  reg=r;sub=await r.pushManager?.getSubscription();refresh()
}).catch(()=>error(Error('Notifications indisponibles dans ce navigateur.')))
