import {strict as assert} from 'node:assert'
import {readFileSync,writeFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
assert.equal(process.env.GITHUB_REPOSITORY,'elsondev2/zyra')
assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted')
assert.equal(process.env.GITHUB_REF,'refs/heads/checks/zyra-087-dec30')
assert.equal(process.platform,'win32')
function probe(file,transform,run) {
    const src=readFileSync(file,'utf8')
    const other=transform(src)
    assert.notEqual(src,other)
    writeFileSync(file,other)
    try { return run() } finally {writeFileSync(file,src)}
}
const exec=(exe,args,cwd='.')=>{
    const r=spawnSync(exe,args,{cwd,env:process.env,stdio:'inherit',timeout:120000,windowsHide:true})
    console.log(args[0],r.status)
    return r.status
}
probe('src/runtime/engine/source/core/session-manager.ts',s=>s.replace('this.revision = after.size', 'console.log("stat check", after.size===expectedSize, after.size,expectedSize, fstatSync(fd,{bigint:true}).size,statSync(this.sessionFile!,{bigint:true}).size); this.revision = after.size').replace('if (fileRevision(before) !== this.revision) {','if (fileRevision(before) !== this.revision) { console.log("mismatch of dev,ino,size,mtime,ctime",this.revision?.split(":").map((v,i)=>v!==fileRevision(before).split(":")[i]),"sizes",this.revision?.split(":")[2],before.size);'),()=>{
    exec('bun',['scripts/test-context-management.mjs'])
    exec('bun',['scripts/test-owned-runtime-session.mjs'])
    exec('node',['scripts/test-owned-runtime-session.mjs'])
})
probe('desktop/build/agent-update-handoff.nsh',s=>s.replace('  SetShellVarContext current','  SetErrorLevel 51\n  SetShellVarContext current ')
.replace('  ; A standalone installer','  SetErrorLevel 52\n  ; A standalone installer')
.replace('  zyraAgentAutomaticUpdate:', '  zyraAgentAutomaticUpdate:\n    SetErrorLevel 53')
.replace('  zyraAgentAutomaticReady:', '  zyraAgentAutomaticReady:\n    SetErrorLevel 54')
.replaceAll('    !insertmacro ZyraVerifyUpdateProof','    SetErrorLevel 55\n    !insertmacro ZyraVerifyUpdateProof\n    SetErrorLevel 56'),()=>{
    probe('desktop/build/agent-update-proof.nsh',s=>s.replace('  nsExec::ExecToStack','  SetErrorLevel 65\n  nsExec::ExecToStack')
        .replace('  Pop $1','  Pop $1\n  SetErrorLevel 66\n  StrCmp $0 "error" 0 +2\n    SetErrorLevel 67\n  StrCmp $0 "timeout" 0 +2\n    SetErrorLevel 68\n  StrCmp $0 "1" 0 +2\n    SetErrorLevel 69')
        .replace('    if ($$g.version',()=> '    if ($$g.root -ine [IO.Path]::GetFullPath($$env:ZYRA_INSTALL_ROOT)) {exit 7}; if ($$g.version')
        .replace('  StrCmp $0 "0"','  StrCmp $0 "7" 0 +2\n    SetErrorLevel 70\n  StrCmp $0 "0"'),()=>{
        probe('desktop/scripts/check-assisted-handoff.mjs',s=>s.replace('  StrCmp $ZyraAgentUpdateConfirmed','  SetErrorLevel 61\n  StrCmp $ZyraAgentUpdateConfirmed')
            .replace('  StrCmp $APPDATA','  SetErrorLevel 62\n  StrCmp $APPDATA')
            .replace('  !insertmacro ZyraRecord','  SetErrorLevel 63\n  !insertmacro ZyraRecord')
            .replace('      assert.ifError(attempt.error)','      console.log(reason, attempt.status); assert.ifError(attempt.error)'),()=>exec('node',['scripts/test-agent-update-nsis.mjs'],'desktop'))
    })
})
