// Run with Node 24 and the application's dependencies. No network or production data.
const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict')
const script=fs.readFileSync(process.argv[2]||'k8s/vigie/server.cjs','utf8').split('\npoll()')[0].replace("'/data/vigie.db'","':memory:'")
const push=require('web-push')
let msgs=[],alerts=[],fail=false
push.sendNotification=async(_,msg)=>{if(fail)throw Error();msgs.push(JSON.parse(msg))}
const poll=vm.runInNewContext(script+`
db.prepare('INSERT INTO devices VALUES(?,?)').run('fake','{}')
poll`,{require,console,AbortSignal,process:{env:{}},setTimeout:()=>{},fetch:async()=>({ok:true,json:async()=>alerts})})
;(async()=>{
 alerts=[{fingerprint:'abc',labels:{alertname:'Test'},startsAt:new Date().toISOString(),status:{state:'active'}}]
 fail=true;await poll();assert.equal(msgs.length,0)
 fail=false;await poll();await poll();assert.equal(msgs.length,1)
 alerts=[];await poll();await poll();assert.equal(msgs.length,2)
 console.log(msgs.map(m=>m.title))
 const key=require('node:crypto').createECDH('prime256v1')
 const req=push.generateRequestDetails({endpoint:'https://fcm.googleapis.com/fcm/send/test',keys:{auth:require('node:crypto').randomBytes(16).toString('base64url'),p256dh:key.generateKeys().toString('base64url')}},JSON.stringify(msgs[0]))
 assert.ok(req.body.length>0&&req.headers.Authorization)
 console.log('Web Push payload OK')
})()
