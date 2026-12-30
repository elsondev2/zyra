// Run on the temporary checkout only. Production components, synthetic renderer inputs.
import { strict as assert } from 'node:assert'
import { readFileSync,writeFileSync,mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import postcss from 'postcss'
import tailwind from 'tailwindcss'
import config from '../tailwind.config.js'
assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted')
assert.equal(process.env.GITHUB_REF,'refs/heads/checks/zyra-087-dec30')
assert.equal(process.env.GITHUB_REPOSITORY,'elsondev2/zyra')
const output=join(process.env.RUNNER_TEMP,'zyra-screens')
mkdirSync(output,{recursive:true})
const source=name=>readFileSync(name,'utf8').replaceAll('\r\n','\n')
const cssRoot='src/renderer/src/'
const styles=source(cssRoot+'styles/theme-tokens.css')+source(cssRoot+'index.css').replace(/^@import[^\n]+\n/gm,'')+source(cssRoot+'components/updates/update-install-confirmation.css')
const css=(await postcss([tailwind({...config,content:[cssRoot+'**/*.{tsx,ts}']})]).process(styles,{from:undefined})).css
writeFileSync(join(output,'../review.css'),css)
const html='<meta charset="utf-8"><link rel="stylesheet" href="review.css"><script>window.snapshot=name=>new Promise(done=>{window.resumeSnapshot=done;console.log("QA_SCREEN_"+name)})</script>'
const capture=()=>{
 win.webContents.on('console-message',async e=>{
  if(!e.message.startsWith('QA_SCREEN_')) return
  const name=e.message.slice(10)
  if(!/^[a-z-]+$/.test(name)) return
  try {
   for(const width of [1140,590]){
    win.setContentSize(width,765)
    await win.webContents.executeJavaScript('document.fonts.ready.then(()=>true)')
    await new Promise(resolve=>setTimeout(resolve,510))
    const extents=await win.webContents.executeJavaScript('({width:innerWidth,documentSize:document.documentElement.scrollWidth,clip:[...document.querySelectorAll("input,[role=dialog],dialog[open]")].map(el=>el.getBoundingClientRect()).filter(r=>r.width>0&&(r.left<0||r.right>innerWidth)).length})')
    console.log('layout',name,JSON.stringify(extents))
    if(extents.clip || extents.documentSize>extents.width)throw Error('UI overflow at '+width)
    const page=await win.webContents.capturePage()
    if(page.isEmpty()) throw Error('Empty screen')
    require('node:fs').writeFileSync(require('node:path').join(process.env.RUNNER_TEMP,'zyra-screens',name+'-'+width+'.png'),page.toPNG())
   }
   await win.webContents.executeJavaScript('window.resumeSnapshot()')
  }catch(e){console.error(e);app.exit(1)}
 })
}
const installer=source('scripts/test-update-install-failure.mjs')
const browser=source('scripts/test-browser-drafts.mjs')
const sidebar=source('scripts/test-assistant-sidebar-continuity.mjs')
const fixture=source('scripts/fixtures/browser-drafts.tsx')
const apply=(s,a,b)=>{const n=s.replace(a,()=>b);assert.notEqual(s,n,a);return n}
function run(name,code,args=[]){
 const script='scripts/review-'+name+'.mjs'
 writeFileSync(script,code,{flag:'wx'})
 const r=spawnSync(process.execPath,[script,...args],{stdio:'inherit',windowsHide:true,timeout:120000})
 if(r.status!==0)process.exitCode=1
}
const link=s=>apply(apply(apply(s,'try {','try {\n    await writeFile(join(directory,"review.css"),(await import("node:fs")).readFileSync((await import("node:path")).join(process.env.RUNNER_TEMP,"review.css")))'),'<div id="root">',html+'<div id="root">'),'await win.loadFile','('+capture.toString()+')();await win.loadFile')
let b=apply(fixture,"            check('weekend train times', 'weekend train times')","            check('weekend train times', 'weekend train times')\n            if (repeat===0) await (window as any).snapshot(chat?'chat-restored':'browser-restored')")
b=apply(b,"            check('https://example.test/routing', 'tickets for tomorrow')","            check('https://example.test/routing', 'tickets for tomorrow')\n            if (repeat===0&&!chat) await (window as any).snapshot('browser-second')")
writeFileSync('scripts/fixtures/review-browser.tsx',b,{flag:'wx'})
run('drafts',link(browser).replace('browser-drafts.tsx','review-browser.tsx').replace('20000);','65000);'))
const up=apply(link(installer),'        const recovery =','        await window.snapshot("resume")\n        const recovery =').replace('15000);','65000);')
run('recovery',up)
const tl=source('scripts/fixtures/assistant-sidebar-continuity.tsx')
const body=apply(tl,"        if (activities.length) check(", "        if(stage==='reopened') await (window as any).snapshot('direct-peer')\n        if (activities.length) check(")
writeFileSync('scripts/fixtures/review-peers.tsx',body,{flag:'wx'})
const view=apply(apply(sidebar,'assistant-sidebar-continuity.tsx','review-peers.tsx'),'await window.loadFile','('+capture.toString().replaceAll('win.','window.')+')();await window.loadFile')
run('peers',apply(view,'<div id="root">',html.split('<script>')[1] ? '<script>'+html.split('<script>')[1]+'<div id="root">' : ''),['--thread-messages'])
