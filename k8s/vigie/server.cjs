const http = require('node:http'), https = require('node:https'), fs = require('node:fs')
const dns = require('node:dns').promises, push = require('web-push')
const {DatabaseSync} = require('node:sqlite')
const origin = 'https://grafana.ulyssetassidis.fr'
const graf = 'http://grafana:3000/api/'
const db = new DatabaseSync('/data/vigie.db')
db.exec(`CREATE TABLE IF NOT EXISTS config(id INTEGER PRIMARY KEY,keys TEXT);
CREATE TABLE IF NOT EXISTS devices(endpoint TEXT PRIMARY KEY,sub TEXT);
CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY,fp TEXT,title TEXT,start INTEGER,finish INTEGER);
CREATE TABLE IF NOT EXISTS queue(id INTEGER PRIMARY KEY,endpoint TEXT,msg TEXT,created INTEGER);`)
if (!db.prepare('SELECT id FROM config').get())
  db.prepare('INSERT INTO config VALUES(1,?)').run(JSON.stringify(push.generateVAPIDKeys()))
const keys = JSON.parse(db.prepare('SELECT keys FROM config').get().keys)
push.setVapidDetails(origin,keys.publicKey,keys.privateKey)
const devices = () => db.prepare('SELECT * FROM devices').all()
function forget(endpoint){
  db.prepare('DELETE FROM devices WHERE endpoint=?').run(endpoint)
  db.prepare('DELETE FROM queue WHERE endpoint=?').run(endpoint)
}
function notify(title,body,tag){
  for(const d of devices()) db.prepare('INSERT INTO queue(endpoint,msg,created) VALUES(?,?,?)').run(d.endpoint,JSON.stringify({title,body,tag}),Date.now())
}
async function send(sub,msg){
  try {await push.sendNotification(sub,msg,{TTL:900,timeout:6000}); return true}
  catch(e){if([404,410].includes(e.statusCode))forget(sub.endpoint); return false}
}
let synced=0
async function poll(){
  try{
    const r=await fetch(graf+'alertmanager/grafana/api/v2/alerts',{headers:{authorization:'Bearer '+process.env.GRAFANA_TOKEN},signal:AbortSignal.timeout(6000)})
    if(!r.ok)throw Error()
    const alerts=await r.json()
    if(!Array.isArray(alerts))throw Error()
    const active=db.prepare('SELECT * FROM events WHERE finish IS NULL').all()
    db.exec('BEGIN')
    for(const a of alerts){
      if(active.some(x=>x.fp===a.fingerprint))continue
      const title=a.labels.alertname
      db.prepare('INSERT INTO events(fp,title,start) VALUES(?,?,?)').run(a.fingerprint,title,Date.parse(a.startsAt))
      if(a.status.state==='active')notify('Alerte · Vigie',title,a.fingerprint)
    }
    for(const x of active)if(!alerts.some(a=>a.fingerprint===x.fp)){
      db.prepare('UPDATE events SET finish=? WHERE id=?').run(Date.now(),x.id)
      notify('Retour à la normale',x.title,x.fp)
    }
    db.prepare('DELETE FROM events WHERE finish < ?').run(Date.now()-90*86400000)
    db.exec('COMMIT')
    synced=Date.now()
  }catch{if(db.isTransaction)db.exec('ROLLBACK');console.warn('Alert sync failed')}
  db.prepare('DELETE FROM queue WHERE created < ?').run(Date.now()-900000)
  for(const x of db.prepare('SELECT q.id,q.msg,d.sub FROM queue q JOIN devices d USING(endpoint) ORDER BY q.id LIMIT 20').all()){
    if(await send(JSON.parse(x.sub),x.msg))db.prepare('DELETE FROM queue WHERE id=?').run(x.id)
  }
  setTimeout(poll,20000)
}
poll()
const last={}
let nodes=[]
async function measure(ip){
  const res=await fetch('http://'+ip+':9100/metrics',{signal:AbortSignal.timeout(4500)})
  if(!res.ok)throw Error()
  const lines=(await res.text()).split('\n').filter(l=>l.startsWith('node_'))
  const name=lines.find(l=>l.startsWith('node_uname_info{')).match(/nodename="([^"]+)"/)[1]
  const all=(k,pattern=/./)=>lines.filter(l=>l.startsWith('node_'+k+'{')||l.startsWith('node_'+k+' ')).filter(l=>pattern.test(l)).map(l=>Number(l.split(' ').pop()))
  const get=(...args)=>all(...args)[0], sum=(...args)=>all(...args).reduce((a,b)=>a+b,0)
  const net=/device="(eth|wl|en)/
  const t=Date.now(), raw={t,idle:sum('cpu_seconds_total',/mode="idle"/),rx:sum('network_receive_bytes_total',net),tx:sum('network_transmit_bytes_total',net)}
  const prev=last[name];last[name]=raw
  const rate=k=>prev?Math.max(0,(raw[k]-prev[k])*1000/(t-prev.t)):null
  const total=get('memory_MemTotal_bytes')
  const disks=['/','/mnt/hdd'].map(path=>{
    const re=new RegExp('mountpoint="'+path+'"')
    const size=get('filesystem_size_bytes',re)
    return {path,size,free:get('filesystem_avail_bytes',re)}
  }).filter(x=>x.size)
  return {name,t,temp:name==='pi5'?get('thermal_zone_temp',/cpu-thermal/):get('hwmon_temp_celsius',/coretemp.*sensor="temp1"/),
    fans:all('hwmon_fan_rpm'),level:get('cooling_device_cur_state',/pwm-fan/),total,used:total-get('memory_MemAvailable_bytes'),
    cpu:prev?Math.min(100,Math.max(0,100-100*rate('idle')/all('cpu_seconds_total',/mode="idle"/).length)):null,
    rx:rate('rx'),tx:rate('tx'),disks,uptime:t/1000-get('boot_time_seconds')}
}
async function sample(){
  try{
    const ips=await dns.resolve4('vigie-exporters.monitoring.svc.cluster.local')
    const results=await Promise.allSettled(ips.map(measure))
    nodes=results.filter(r=>r.status==='fulfilled').map(r=>r.value)
  }catch{nodes=[]}
  setTimeout(sample,15000)
}
sample()
const sa='/var/run/secrets/kubernetes.io/serviceaccount/'
const managed=['media','apartment-watch','sebastien-haikus']
const restartable=['media/addon','media/radarr','media/sonarr','media/subsync','apartment-watch/watch','apartment-watch/reader','apartment-watch/ai-reader','sebastien-haikus/haikus']
function kube(ns,path,body){
  return new Promise((resolve,reject)=>{
    const req=https.request({hostname:'kubernetes.default.svc',ca:fs.readFileSync(sa+'ca.crt'),path:'/api/v1/namespaces/'+ns+'/pods'+path,
      method:body?'POST':'GET',headers:{Authorization:'Bearer '+fs.readFileSync(sa+'token','utf8'),'Content-Type':'application/json'},timeout:6000},r=>{
        let out='';r.setEncoding('utf8');r.on('data',s=>out+=s)
        r.on('end',()=>r.statusCode<300?resolve(out):reject(Error('Kubernetes '+r.statusCode)))
      })
    req.on('timeout',()=>req.destroy(Error()));req.on('error',reject);req.end(body?JSON.stringify(body):undefined)
  })
}
async function pods(ns){
  return JSON.parse(await kube(ns,'')).items.filter(p=>p.metadata.ownerReferences?.some(o=>o.kind==='ReplicaSet')).map(p=>{
    const {name,uid}=p.metadata
    const app=name.replace(/-[a-z0-9]+-[a-z0-9]+$/,'')
    return {name,uid,app,ns,node:p.spec.nodeName,containers:p.spec.containers.map(c=>c.name),
      ready:!p.metadata.deletionTimestamp&&p.status.conditions?.some(c=>c.type==='Ready'&&c.status==='True'),
      restarts:p.status.containerStatuses?.reduce((a,c)=>a+c.restartCount,0)||0,restart:restartable.includes(ns+'/'+app)}
  })
}
const assets={'':'text/html','app.js':'text/javascript','sw.js':'text/javascript','style.css':'text/css','app.webmanifest':'application/manifest+json','192.png':'image/png','512.png':'image/png'}
http.createServer(async(req,res)=>{
  const reply=(status,data)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(data))}
  res.setHeader('Cache-Control','no-store')
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'")
  try{
    if(req.url==='/health')return reply(200,true)
    if(req.url==='/vigie'){res.writeHead(308,{Location:'/vigie/'});return res.end()}
    if(!req.url.startsWith('/vigie/'))return reply(404,false)
    const path=req.url.split('?')[0].slice(7)
    if(Object.hasOwn(assets,path)){
      res.writeHead(200,{'Content-Type':assets[path]});return res.end(path.endsWith('.png')?Buffer.from(fs.readFileSync('/src/'+path+'.txt','utf8'),'base64'):fs.readFileSync('/src/'+(path||'index.html')))
    }
    if(req.method!=='POST'||req.headers.origin!==origin||req.headers['content-type']!=='application/json')return reply(403,false)
    const cookie=req.headers.cookie?.split(';').map(x=>x.trim()).filter(x=>/^grafana_session(_expiry)?=/.test(x)).join('; ')
    if(!cookie)return reply(401,false)
    const auth=await fetch(graf+'user',{headers:{cookie},redirect:'error',signal:AbortSignal.timeout(5000)})
    if(auth.status===401)return reply(401,false)
    if(!auth.ok)throw Error()
    if(!(await auth.json()).isGrafanaAdmin)return reply(403,false)
    const rotated=auth.headers.getSetCookie()
    if(rotated.length)res.setHeader('Set-Cookie',rotated)
    let raw=''
    for await(const part of req){raw+=part;if(raw.length>10000)return reply(413,false)}
    const data=JSON.parse(raw)
    if(path==='state')return reply(200,{nodes,synced,key:keys.publicKey,events:db.prepare('SELECT * FROM events ORDER BY finish IS NULL DESC,start DESC LIMIT 100').all(),subscribed:devices().some(d=>d.endpoint===data.endpoint)})
    if(path==='services')return reply(200,(await Promise.all(managed.map(pods))).flat())
    if(path==='subscribe'){
      const sub=data.sub,url=new URL(sub.endpoint)
      if(url.protocol!=='https:'||url.port||url.username||url.password||! /^(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.apple\.com|updates\.push\.services\.mozilla\.com)$/.test(url.hostname))return reply(400,false)
      if(!await send(sub,JSON.stringify({title:'Vigie',body:'Notifications activées sur cet appareil.',tag:'test'})))return reply(502,false)
      db.prepare('INSERT OR REPLACE INTO devices VALUES(?,?)').run(sub.endpoint,JSON.stringify(sub))
      return reply(200,true)
    }
    if(path==='unsubscribe'){forget(data.endpoint);return reply(200,true)}
    if(!managed.includes(data.ns))return reply(400,false)
    const pod=(await pods(data.ns)).find(p=>p.uid===data.uid)
    if(!pod)return reply(409,false)
    if(path==='logs'&&pod.containers.includes(data.container))
      return reply(200,await kube(pod.ns,'/'+pod.name+'/log?tailLines=100&limitBytes=32000&container='+encodeURIComponent(data.container)))
    if(path==='restart'&&pod.restart){
      await kube(pod.ns,'/'+pod.name+'/eviction',{apiVersion:'policy/v1',kind:'Eviction',metadata:{name:pod.name,namespace:pod.ns},deleteOptions:{preconditions:{uid:pod.uid}}})
      return reply(200,true)
    }
    reply(403,false)
  }catch(e){console.warn('Request failed',e.name);reply(503,false)}
}).listen(8080)
