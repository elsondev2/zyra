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
const exe=path.join(process.env.LOCALAPPDATA,'Programs','Zyra','Zyra.exe')
const fixture=Buffer.from('<!doctype html><title>Only this tab</title><style>body{font:24px system-ui;background:#eee}</style>New Tab search opened the local page.')
let navigations=0
const result=path.join(process.env.RUNNER_TEMP,'evidence')
const server=createServer((req,res)=>{
    if(req.url!=='/submitted.html') {res.writeHead(404);res.end();return}
    navigations++
    res.writeHead(200,{'content-type':'text/html','cache-control':'no-store'})
    res.end(fixture)
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const local='http://127.0.0.1:'+server.address().port+'/submitted.html'
const app=spawn(exe,['--zyra-accessory=browser','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0'],{windowsHide:true,stdio:['ignore','ignore','pipe']})
let debug=''
app.stderr.setEncoding('utf8')
app.stderr.on('data',text=>{if(!debug.includes('DevTools listening'))debug=(debug+text).slice(-8192)})
async function until(test,title,ms=41000){
    const end=Date.now()+ms
    let exception=''
    while(Date.now()<end && app.exitCode==null){
        try{const r=await test();if(r)return r}catch(e){exception=e.name}
        await delay(175)
    }
    throw Error(title+' '+exception)
}
const addr=await until(()=>debug.match(/DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[0-9a-f-]+)/i)?.[1],'Missing private test endpoint')
const port=new URL(addr).port
const targets=async()=>{
    const get=async p=>(await fetch('http://127.0.0.1:'+port+'/json/'+p,{redirect:'error',signal:AbortSignal.timeout(4000)})).json()
    assert.equal((await get('version')).webSocketDebuggerUrl,addr)
    return (await get('list')).filter(t=>t.url.startsWith('file:')||t.url===local)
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
            const timer=setTimeout(()=>err(Error('Local page test timeout')),4500)
            w.onmessage=ev=>{
                const data=JSON.parse(ev.data)
                if(data.id===batch){clearTimeout(timer);data.error?err(Error('Page method failed: '+method)):ok(data.result)}
            }
        })
        w.send(JSON.stringify({id:batch,method,params}))
        return result
    }
    const read=async expression=>(await cmd('Runtime.evaluate',{expression,returnByValue:true})).result?.value
    const click=async expr=>{
        const point=await read('(()=>{const el='+expr+';if(!el)return null;const b=el.getBoundingClientRect();return {x:b.x+b.width/2,y:b.y+b.height/2}})()')
        assert.ok(point)
        for(const type of ['mouseMoved','mousePressed','mouseReleased'])await cmd('Input.dispatchMouseEvent',{type,...point,button:type==='mouseMoved'?'none':'left',clickCount:1})
    }
    const key=async(ch,keyCode,code=ch)=>{
        for(const type of ['keyDown','keyUp'])await cmd('Input.dispatchKeyEvent',{key:ch,code,type,windowsVirtualKeyCode:keyCode,nativeVirtualKeyCode:keyCode,...(type==='keyDown'?{text:ch==='Enter'?'\r':ch,unmodifiedText:ch==='Enter'?'\r':ch}:{})})
    }
    const image=async name=>fs.writeFileSync(path.join(result,name+'.png'),Buffer.from((await cmd('Page.captureScreenshot',{format:'png'})).data,'base64'))
    return {close:()=>w.close(),cmd,read,click,key,image}
}
const find=(match,title)=>until(async()=>{
    for(const t of await targets()){
        const tab=await connect(t)
        try { if(await tab.read(match))return tab } catch{}
        tab.close()
    }
},title)
const choose="document.querySelector('.browser-profile-row button.profile-open')"
const address="document.querySelector('input[aria-label=\"Browser address\"]')"
let frame
try{
const chooser=await find('!!'+choose,'Missing profile chooser')
console.log('Matched profile action',await chooser.read(choose+'.className'))
assert.match(await chooser.read(choose+'.innerText'),/Local/i)
await chooser.image('chooser')
await chooser.click(choose)
await delay(180)
chooser.close()
frame=await find('!!'+address,'Missing new tab')
await delay(800)
await frame.cmd('Page.bringToFront')
await frame.image('newtab')
const search='document.querySelector(\'input[aria-label="New tab search"]\')'
const plus='document.querySelector(\'button[aria-label="New Browser tab"]\')'
const buttons='[...document.querySelectorAll(\'[data-accessory-browser-tab-id] [role="tab"]\')].filter(x=>x.offsetWidth&&x.getBoundingClientRect().right>0)'
const active=buttons+'.findIndex(b=>b.getAttribute("aria-selected")==="true")'
const ready=()=>frame.read('!!'+search+'?.offsetWidth && !!'+address+'?.offsetWidth')
const texts=()=>frame.read('['+address+'?.value,'+search+'?.value]')
const enter=async(expr,text)=>{
    await frame.click(expr)
    await until(()=>frame.read('document.activeElement==='+expr),'Expected focus on '+expr,3200)
    await delay(100)
    await frame.cmd('Input.insertText',{text})
    await until(()=>frame.read(expr+'.value==='+JSON.stringify(text)),'Input did not get edits',2200)
    await delay(90)
}
const switchTo=async(index,expected)=>{
    await frame.click(buttons+'['+index+']')
    await until(()=>frame.read(active+'==='+index),'Expected active tab '+index,4000)
    await until(ready,'Missing input fields',4000)
    await delay(250)
    assert.deepEqual(await texts(),expected)
}
await until(ready,'Initial tab')
const init=await frame.read(buttons+'.length')
console.log('Initial visible tabs',init)
assert.equal(init,1)
const a=['weekend train times','tickets for tomorrow']
const b=['unsubmitted address',local]
await enter(address,a[0])
await enter(search,a[1])
assert.deepEqual(await texts(),a)
await frame.image('first-edit')
await frame.click(plus)
await until(()=>frame.read(buttons+'.length===2 && '+active+'===1'),'Two tabs',5000)
await until(ready,'Second tab',4000)
await delay(200)
assert.deepEqual(await texts(),['',''])
await enter(address,b[0])
await enter(search,b[1])
assert.deepEqual(await texts(),b)
for(let i=0;i<3;i++){
    await switchTo(0,a)
    if(i===2)await frame.image('first-restored')
    await switchTo(1,b)
}
assert.equal(navigations,0,'Tab switching submitted an edit')
await frame.image('second-restored')
await frame.click(search)
await until(()=>frame.read('document.activeElement==='+search),'Focus restored New Tab field')
await frame.key('Enter',13)
await until(()=>frame.read(address+'.value==='+JSON.stringify(local)),'Stale address remained after submission',8000)
await until(()=>navigations===1,'No document request',6000)
const guest=await find('location.href==='+JSON.stringify(local)+' && document.title==="Only this tab"','Incorrect page')
guest.close()
await delay(450)
await frame.image('second-submitted')
await switchTo(0,a)
await frame.image('first-after-submit')
assert.equal(navigations,1)
await frame.click(search)
await frame.cmd('Input.dispatchKeyEvent',{type:'keyDown',key:'End',code:'End',windowsVirtualKeyCode:35})
await frame.cmd('Input.dispatchKeyEvent',{type:'keyUp',key:'End',code:'End',windowsVirtualKeyCode:35})
await frame.cmd('Input.insertText',{text:' morning'})
await delay(280)
assert.deepEqual(await texts(),[a[0],a[1]+' morning'])
for (const [width,height] of [[760,630],[1280,820]]) {
    await frame.cmd('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false})
    await until(()=>frame.read('innerWidth==='+width+'&&innerHeight==='+height),'Expected browser viewport '+width)
    await delay(450)
    await until(ready,'Both draft fields remain available at '+width)
    const rects=await frame.read('['+address+','+search+'].map(n=>{const b=n.getBoundingClientRect();return [b.left,b.top,b.right,b.bottom,b.width,b.height]})')
    await frame.image('draft-width-'+width)
    assert.ok(rects.every(([l,t,r,b,w,h])=>l>=0&&t>=0&&r<=width+1&&b<=height+1&&w>58&&h>=16))
    assert.deepEqual(await texts(),[a[0],a[1]+' morning'])
    assert.equal(navigations,1)
    console.log('PASS retained both drafts at viewport',width,height,JSON.stringify(rects))
}
await frame.cmd('Emulation.clearDeviceMetricsOverride')
console.log('PASS #132: packaged Browser, two real tabs, four different edits, six returns, no unrequested submission, one navigation and a still editable first tab')
} catch(error) {
    if(frame){
        await frame.image('test-failure').catch(()=>{})
        console.log('Window and fields',await frame.read('({width:innerWidth,height:innerHeight,buttons:[...document.querySelectorAll("[role=tab]")].map(b=>[b.offsetWidth,b.getAttribute("aria-selected")]),fields:[...document.querySelectorAll("input")].map(el=>[el.getAttribute("aria-label"),el.value.length])})').catch(()=>null))
    }
    throw error
} finally {
    if(frame)frame.close()
    server.close()
    app.stderr.destroy()
    app.unref()
}
