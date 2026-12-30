import {strict as assert} from 'node:assert'
import {readFileSync,writeFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {join} from 'node:path'
assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted')
assert.equal(process.env.GITHUB_REPOSITORY,'elsondev2/zyra')
assert.equal(process.env.GITHUB_REF,'refs/heads/checks/zyra-087-dec30')
assert.equal(process.env.SHA,'1d65eaecd8f2c95abfb8b00ed3e36345bf7785e2')
const base=readFileSync('scripts/test-sidebar-hover-edge.mjs','utf8').replaceAll('\r\n','\n')
let harness=base
function swap(from,to){
    const before=harness
    harness=harness.replace(from,()=>to)
    assert.notEqual(before,harness)
}
// Use the real imported surface tokens instead of the fixture's fixed dark hover color.
swap('const source = (await readFile', "const source = (await readFile(join(desktop, 'src/renderer/src/styles/theme-tokens.css'), 'utf8')) + (await readFile")
swap(/^\s*:root\{--color-text:#eee;[^}\n]+\}\s*$/m,'')
swap('app.whenReady().then(async()=>{const window=',"app.whenReady().then(async()=>{require('electron').nativeTheme.themeSource=process.env.ZYRA_REVIEW_THEME;const window=")
const computed="(()=>{const t=document.querySelector('[data-menu-header] button[aria-haspopup]');const c=getComputedStyle(t);return [document.documentElement.className,c.color,c.backgroundColor,c.getPropertyValue('--surface-hover'),getComputedStyle(document.body).backgroundColor]})()"
const image='const image=await window.webContents.capturePage();'
swap(image,"if(surface==='header'){const tokens=await window.webContents.executeJavaScript("+JSON.stringify(computed)+"); console.log('Actual menu tokens',process.env.ZYRA_REVIEW_THEME,JSON.stringify(tokens));if(tokens[3]==='#252f38'||!tokens[3])throw Error('Missing production hover variable')}"+image)
swap("surface+'-chat-menu.png'","process.env.ZYRA_REVIEW_THEME+'-'+surface+'-chat-menu.png'")
const name='scripts/review-real-colors.mjs'
assert(!harness.includes('#252f38;'))
writeFileSync(name,harness,{flag:'wx'})
if(process.argv.includes('--syntax'))process.exit(0)
for(const theme of ['light','dark']){
    const result=spawnSync(process.execPath,[name,'--chat-menus','--screenshots='+join(process.env.RUNNER_TEMP,'zyra-screens')],{env:{...process.env,ZYRA_REVIEW_THEME:theme},stdio:'inherit',timeout:130000})
    if(result.status!==0)process.exitCode=1
}
