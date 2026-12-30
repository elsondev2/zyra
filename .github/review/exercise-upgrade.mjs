import { strict as assert } from 'node:assert'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import fs from 'node:fs'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
assert.equal(process.platform,'win32')
assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted')
assert.equal(process.env.GITHUB_REF,'refs/heads/checks/zyra-087-dec30')
assert.equal(process.env.GITHUB_REPOSITORY,'elsondev2/zyra')
import {createHash, randomUUID} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { dialogExpression, consentTargets } from '../../desktop/scripts/release/preview-install-consent.mjs'
const {UPGRADE_CASE:scenario,UPGRADE_EXE:payload,UPGRADE_VERSION:version,UPGRADE_FROM:old,Z_TEST_ROOT:root}=process.env
const exe=path.join(root,'Zyra.exe')
const profile=path.join(process.env.APPDATA,'Zyra')
const flags=path.join(profile,'updates')
const state=path.join(profile,'assistant','agent-server')
const shared=path.join(process.env.ProgramData,'Zyra','updates','installer-requests')
const handoff=path.join(state,'install-handoff-desktop.json')
const proof=path.join(state,'install-success-'+version+'.flag')
const readJSON=f=>JSON.parse(fs.readFileSync(f,'utf8'))
const pending=path.join(flags,'installer-pending-'+version+'.flag'), ready=path.join(flags,'installer-ready-'+version+'.flag')
const keep=path.join(profile,'profile-check.txt')
fs.writeFileSync(keep,'isolated upgrade proof',{flag:'wx'})
assert(['0.8.7','0.8.6'].includes(version))
assert.equal(path.basename(payload),'Zyra-Desktop-'+version+'-Windows-x64.exe')
const data=fs.readFileSync(payload)
const bytes=data.length
const sha512=createHash('sha512').update(data).digest('base64')
const file=path.basename(payload)
const manifest=JSON.stringify({version,files:[{url:file,sha512,size:bytes}],path:file,sha512,releaseDate:new Date().toISOString()})
let feeds=0,downloads=0
const server=createServer((req,res)=>{
    const pathname=new URL(req.url,'http://127.0.0.1/').pathname
    if(pathname==='/latest.yml'){feeds++;return res.end(manifest)}
    if(pathname==='/'+file) {
        downloads++
        res.writeHead(200,{'content-length':bytes,'content-type':'application/octet-stream'})
        return res.end(data)
    }
    res.writeHead(404);res.end()
})
server.listen(0,'127.0.0.1');await once(server,'listening')
process.env.ZYRA_UPDATE_FEED_URL='http://127.0.0.1:'+server.address().port+'/'
const verify=async (test,ms,label)=>{
    const end=Date.now()+ms
    while(Date.now()<end){
        try{if(await test())return}catch{}
        await delay(300)
    }
    throw Error('Timed out: '+label)
}
async function freshAgent(previous,version) {
    const runtime=path.join(root,'resources','zyra-runtime')
    assert.equal(readJSON(path.join(runtime,'package.json')).version,version)
    const at=name=>import(pathToFileURL(path.join(runtime,'src/agent-server',name+'.mjs')).href)
    const {ZyraAgentServerClient}=await at('client')
    const {getAgentServerPaths}=await at('paths')
    const {readRuntimeRevision}=await at('runtime-revision')
    const revision=await readRuntimeRevision(runtime)
    assert.match(revision,/^[0-9a-f]{64}$/)
    const options={root:runtime,stateDirectory:state,channel:'desktop',autoStart:false,verifyRuntimeRevision:false,requiredMethods:['server.status'],heartbeat:false,surface:'runtime-inspection',authorities:[],authorityProof:''}
    const namespace=getAgentServerPaths(options).namespaceId
    let identity,lastReason=''
    await verify(async()=>{
        const client=new ZyraAgentServerClient(options)
        try {
            const s=await client.request('server.status',{identityOnly:true},{timeoutMs:3800})
            identity=s.instance
            const check=JSON.stringify({match:s.runtimeRevision===revision,channel:identity?.channel,scope:identity?.namespaceId===namespace,changed:identity?.instanceId!==previous,pending:!!s.updatePending})
            if(check!==lastReason){console.log('Identity at launch',check);lastReason=check}
            return s.runtimeRevision===revision && identity?.namespaceId===namespace && identity?.channel==='desktop' && !!identity?.instanceId && identity.instanceId!==previous && !s.updatePending
        } catch(e){
            const code=e.code??e.name
            if(code!==lastReason){console.log('Waiting for agent',code);lastReason=code}
            return false
        } finally {client.close()}
    },65000,'fresh connected runtime, exact channel and namespace')
    assert.equal(fs.existsSync(handoff),false)
    console.log('PASS reconnected via packaged agent, matching revision and fresh identity',revision)
    return identity.instanceId
}
let app
async function launch(){
app=spawn(exe,['--remote-debugging-address=127.0.0.1','--remote-debugging-port=0'],{windowsHide:true,stdio:['ignore','ignore','pipe']})
let debug=''
app.stderr.setEncoding('utf8')
app.stderr.on('data',text=>{debug=(debug+text).slice(-2048)})
const addr=await until(()=>debug.match(/DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[0-9a-f-]+)/i)?.[1],'Missing private test endpoint')
const port=new URL(addr).port
const targets=async(all=false)=>{
    const get=async p=>(await fetch('http://127.0.0.1:'+port+'/json/'+p,{redirect:'error',signal:AbortSignal.timeout(4000)})).json()
    assert.equal((await get('version')).webSocketDebuggerUrl,addr)
    const list=consentTargets(await get('list'))
    return all ? list : list.filter(t=>t.url.startsWith('file:')&&t.url.includes('/renderer/'))
}
const connect=async t=>{
    const url=new URL(t.webSocketDebuggerUrl)
    assert.equal(url.protocol,'ws:')
    assert.equal(url.hostname,'127.0.0.1')
    assert.equal(url.port,port)
    assert.match(url.pathname,/^\/devtools\/page\/[\w-]+$/)
    const w=new WebSocket(url)
    await once(w,'open',{signal:AbortSignal.timeout(3000)})
    let id=0
    const cmd=async(method,params={})=>{
        const batch=++id
        const result=new Promise((ok,err)=>{
            const timer=setTimeout(()=>err(Error('Local page test timeout')),125000)
            w.onmessage=ev=>{
                const data=JSON.parse(ev.data)
                if(data.id===batch){clearTimeout(timer);data.error?err(Error('Page method failed: '+method)):ok(data.result)}
            }
        })
        w.send(JSON.stringify({id:batch,method,params}))
        return result
    }
    const read=async expression=>(await cmd('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true})).result?.value

    return {read,close:()=>w.close()}
}
    const page=await until(async()=>{
        for(const t of await targets()){
            const tab=await connect(t)
            if(await tab.read('!!window.devscope?.updates?.preflightInstall'))return tab
            tab.close()
        }
    },'production app renderer')
    const updates=cmd=>page.read('window.devscope.updates.'+cmd)
    // Desktop adopts a separate WebContents for overlays. Enumerate only
    // this exact synthetic VM app's targets and recheck the live button.
    async function overlay(expression) {
        let waiting
        for(const target of await targets(true)){
            const t=await connect(target)
            try{
                const state=await t.read(expression)
                if(state && state.decision!=='waiting')return state
                if(state)waiting=state
            }finally{t.close()}
        }
        return waiting
    }
    return {page, updates, overlay}
}
async function until(test,title,ms=55000){
    const end=Date.now()+ms
    let exception=''
    while(Date.now()<end && app.exitCode==null){
        try{const r=await test();if(r)return r}catch(e){exception=e.name}
        await delay(175)
    }
    throw Error(title+' '+exception)
}

try {
    const {page,updates,overlay}=await launch()
    const s=await updates('getState()')
    console.log('Old app',old,'expected',version,'before',s?.status,s?.currentVersion)
    assert.equal(s.currentVersion,old)
    const isExternal=['external','reinstall','timeout','repair'].includes(scenario)
    const scope=process.env.TEST_SCOPE
    let oldGuard=null,requestId=null
    const observe=()=>{
        if(fs.existsSync(handoff)) try { oldGuard=readJSON(handoff) } catch {}
    }
    const timer=setInterval(observe,60)
    if (isExternal) {
        await until(()=>fs.readdirSync(state).some(n=>/^agent-server-v\d+-desktop\.json$/.test(n)),'live user agent')
        await until(()=>page.read('document.readyState==="complete" && document.querySelectorAll("button").length>3'),'settled UI')
        await delay(4200)
        if (scenario==='timeout'||scenario==='repair'){
            // Real idle desktop preflight. Simulate a launcher that disappeared
            // after asking the app to prepare. No file swap has taken place.
            const dir=path.join(flags,'installer-requests')
            fs.mkdirSync(dir,{recursive:true})
            const id='{'+randomUUID().toUpperCase()+'}'
            fs.writeFileSync(path.join(dir,id+'.request'),version,{flag:'wx'})
            spawn(exe,['--zyra-prepare-update='+id],{windowsHide:true,stdio:'ignore'})
        } else {
            const installer=spawn(payload,['/S',scope==='machine'?'/allusers':'/currentuser','--force-run'],{windowsHide:true,stdio:'ignore'})
            installer.on('exit',code=>console.log('External installer exit',code))
        }
        const proposed=await until(async()=>{
            const x=await updates('getState()')
            return x.externalInstaller
        },'manual install reached original user profile')
        assert.equal(proposed.version,version)
        assert.equal(proposed.agentServerUpdate,true)
        requestId=proposed.id
        assert.match(requestId,/^\{[a-f0-9-]{36}\}$/i)
        let last=''
        const result=await until(async()=>{
            const dialog=await overlay(dialogExpression(version))
            const status=JSON.stringify(dialog)
            if(status!==last){console.log('Confirmation observation:',status?.slice(0,500));last=status}
            if(dialog?.decision==='confirm')return dialog
            if(dialog?.decision==='reject')throw Error('Stopped on unexpected dialog')
        },'one idle user confirmation')
        assert.equal(result.snapshot.readyText,'No blocking work.')
        const phase=await updates('getState()')
        assert.equal(phase.externalInstaller.id,requestId)
        const applied=await overlay(dialogExpression(version,true))
        assert.equal(applied?.clicked,true)
        console.log('PASS external installer received one idle confirmation')
    } else {
    await until(()=>fs.readdirSync(state).some(n=>/^agent-server-v\d+-desktop\.json$/.test(n)),'live user agent')
    await until(()=>page.read('document.readyState==="complete" && document.querySelectorAll("button").length>3'),'settled UI')
    await delay(7800)
    const check=await updates('checkForUpdates()')
    const found=await until(async()=>{
        const info=await updates('getState()')
        if(info.status==='available')return info
        if(info.status==='error')console.log('Check failed',info.errorContext)
    },'exact local update feed',18000)
    assert.equal(found.availableVersion,version)
    const dl=await updates('downloadUpdate()')
    assert.equal(dl?.state?.downloadedVersion,version,dl?.state?.message||'Downloaded version')
    assert.equal(dl.state.status,'downloaded')
    const plan=await until(async()=>{
        const reply=await updates('preflightInstall()')
        return reply?.state==='ready'&&reply
    },'idle installer preflight',40000)
    assert.equal(plan.version,version)
    assert(Object.values(plan.activity).every(x=>x===0))
    console.log('Verified downloaded version and real idle preparation',plan.version)
    const install=updates('installUpdate('+JSON.stringify({planId:plan.id,stopBlockers:false})+')').then(x=>console.log('Confirmed',x?.accepted,x?.completed,x?.state?.status,x?.message||x?.state?.message)).catch(()=>{})
    }
    await verify(()=>app.exitCode!==null,90000,'original app to close')
    page.close()
    console.log('App exited',app.exitCode)
    assert.equal(app.exitCode,0)
    observe()
    if(scenario==='timeout'||scenario==='repair'){
        assert.equal(oldGuard.receiptNonce,requestId)
        assert.equal(oldGuard.targetVersion,version)
        assert.equal(fs.readFileSync(path.join(flags,'installer-requests',requestId+'.ready'),'utf8'),version)
        assert(!fs.existsSync(proof))
        console.log('PASS real preflight stopped original agent; simulated launcher loss verified')
    }
    if(scenario==='repair'){
        const priorAttempt=oldGuard.receiptNonce
        const next=await launch()
        await until(()=>next.page.read('document.readyState==="complete" && document.querySelectorAll("button").length>3'),'reopened original UI')
        await delay(2200)
        const setup=spawn(payload,['/S','/allusers','--force-run'],{windowsHide:true,stdio:'ignore'})
        setup.on('exit',code=>console.log('Repair installer exit',code))
        const proposed=await until(async()=> (await next.updates('getState()'))?.externalInstaller,'repair offered')
        requestId=proposed.id
        assert.notEqual(requestId,priorAttempt)
        assert.equal(proposed.version,version)
        const prompt=click=>dialogExpression(version,click).replace('Install update?','Repair installation?').replace('No blocking work.','Agent stopped. Ready to repair.').replace('Restart and install','Repair and restart')
        let last=''
        await until(async()=>{
            const diag=await next.overlay(prompt(false))
            const status=JSON.stringify(diag)
            if(status!==last){console.log('Repair:',status?.slice(0,500));last=status}
            return diag?.decision==='confirm'
        },'one repair confirmation')
        assert.equal((await next.overlay(prompt(true)))?.clicked,true)
        await verify(()=>app.exitCode!==null,90000,'repair close')
        next.page.close()
        assert.equal(app.exitCode,0)
        observe()
        assert.equal(oldGuard.receiptNonce,requestId)
        console.log('PASS repair obtained new consent and a different attempt nonce')
    }
    if(scenario==='timeout'){
        clearInterval(timer)
        fs.writeFileSync(pending,oldGuard.receiptNonce,{flag:'wx'})
        assert(!fs.existsSync(ready))
        const start=Date.now()
        const stuck=spawn(payload,['/S','/allusers','--updated','--force-run'],{windowsHide:true,stdio:'ignore'})
        await delay(5800)
        assert.equal(stuck.exitCode,null)
        const next=await launch()
        await until(async()=> (await next.updates('getState()'))?.installationRecovery==='waiting','wait for an active installer')
        assert.equal(await next.page.read('document.body.innerText.includes("Resume agent")'),false)
        console.log('PASS no resume offered while installer is live')
        await verify(()=>stuck.exitCode!==null,365000,'real installer timeout')
        console.log('Setup exit',stuck.exitCode,'elapsed',Date.now()-start)
        assert.notEqual(stuck.exitCode,0)
        assert(Date.now()-start>=299000)
        assert.equal(readJSON(handoff).receiptNonce,oldGuard.receiptNonce)
        assert(!fs.existsSync(proof))
        await until(async()=> (await next.updates('getState()'))?.installationRecovery==='available','automatic recovery after timeout')
        const button='[...document.querySelectorAll("button")].find(b=>b.innerText.trim()==="Resume agent" && !b.disabled && b.getBoundingClientRect().width>0)'
        await until(()=>next.overlay('Boolean('+button+')'),'visible Resume agent')
        assert.equal(downloads,0)
        await next.overlay('(()=>{const b='+button+';if(!b)return false;b.click();return true})()')
        await until(async()=>!(await next.updates('getState()'))?.installationRecovery && !fs.existsSync(handoff),'verified resume')
        assert(!fs.existsSync(pending)&&!fs.existsSync(ready))
        await freshAgent(oldGuard.instanceId,version)
        console.log('PASS explicit recovery restored the unchanged agent after the actual timeout')
    }
    if(scenario==='reproduce') {
        await verify(()=>fs.existsSync(ready)&&fs.existsSync(handoff)&&fs.readdirSync(shared).some(n=>n.endsWith('.request')),45000,'unconsumed user handshake and shared request')
        const guard=readJSON(handoff)
        assert.equal(guard.root,path.join(root,'resources','zyra-runtime').toLowerCase())
        assert.equal(guard.receiptNonce,fs.readFileSync(pending,'utf8'))
        assert.equal(guard.receiptNonce,fs.readFileSync(ready,'utf8'))
        assert.equal(guard.targetVersion,version)
        assert.equal(fs.existsSync(proof),false)
        console.log('Reproduced #131. User flags remain, common request appeared, old runtime guarded, no matching receipt.')
    }
    else if(scenario!=='timeout') {
        const started=Date.now()
        let marker=''
        await verify(()=>{
            const receipt=fs.existsSync(proof)&&fs.readFileSync(proof,'utf8')
            const next=JSON.stringify({observedGuard:!!oldGuard,guard:fs.existsSync(handoff),receipt:!!receipt,matched:!!oldGuard&&oldGuard.receiptNonce===receipt,manual:requestId!==null&&requestId===receipt,bootstrap:receipt==='bootstrap-complete'})
            if(next!==marker){marker=next;console.log('Installer timeline',Date.now()-started,next)}
            return oldGuard&&receipt&&receipt===oldGuard.receiptNonce
        },265000,'exact per-attempt installation receipt')
        clearInterval(timer)
        assert.equal(oldGuard.root,path.join(root,'resources','zyra-runtime').toLowerCase())
        assert.equal(oldGuard.targetVersion,version)
        if(requestId)assert.equal(oldGuard.receiptNonce,requestId)
        assert(!fs.existsSync(ready)&&!fs.existsSync(pending))
        assert(!fs.existsSync(shared))
        assert(!fs.existsSync(path.join(process.env.ProgramData,'Zyra','assistant','agent-server','install-success-'+version+'.flag')))
        console.log('PASS correct per-user receipt, no shared flags or fallback')
        const id=await freshAgent(oldGuard.instanceId,version)
        const count=downloads
        await delay(19000)
        assert.equal(downloads,count)
        assert.equal(count,isExternal?0:1)
        assert(!fs.existsSync(handoff))
        assert.equal(readJSON(path.join(profile,'setup','onboarding.json')).status,'completed')
        assert.equal(readJSON(path.join(profile,'setup','device-preferences.json')).shared.appearanceDarkTheme,'vercel')
        console.log('PASS no repeat downloads after relaunch; feed requests',feeds,'downloads',count)
    }
    assert.equal(fs.readFileSync(keep,'utf8'),'isolated upgrade proof')
    console.log('Test profile marker retained')
    process.exit(0)
} catch(e) {
    try {
        const live=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command', "Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -like 'Zyra*' -or $_.ProcessName -like 'ns*' } | Select-Object -First 8 ProcessName,MainWindowTitle | ConvertTo-Json -Compress"],{encoding:'utf8',timeout:7000,windowsHide:true})
        console.log('Install processes on isolated VM',live.slice(0,480))
    }catch{}
    console.error(e.message?.split('?')[0].slice(0,175),e.stack?.split('\n')[1]?.slice(0,128))
    console.log('user handoff, pending, ready, receipt, shared directory', [handoff,pending,ready,proof,shared].map(f=>fs.existsSync(f)))
    process.exit(1)
}
