import fs, { constants as c } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
console.log('append runner',process.versions.bun ?? process.versions.node, c.O_RDWR, c.O_APPEND)
const folder = fs.mkdtempSync(path.join(os.tmpdir(),'append-'))
const f = path.join(folder,'session')
const b = Buffer.from('payload\n')
const header = 'real session header\n'
try {
 for(const flags of [c.O_RDWR | c.O_APPEND, c.O_WRONLY | c.O_APPEND, 'a+', 'a']) {
  for(const action of ['writeFile','appendFile','writeNull','writePos', 'writevNull','writevPos']) {
   fs.writeFileSync(f, header)
   const fd = fs.openSync(f,flags)
   try {
    const size = Number(fs.fstatSync(fd,{bigint:true}).size)
    if(action==='writeFile') fs.writeFileSync(fd,b)
    else if(action==='appendFile') fs.appendFileSync(fd,b)
    else if(action.startsWith('writev')) fs.writevSync(fd,[b], action.endsWith('Pos') ? size : null)
    else fs.writeSync(fd,b,0,b.length,action.endsWith('Pos') ? size : null)
   } catch(e) { console.log('write error',flags,action,e.code) } finally { fs.closeSync(fd) }
   const result = fs.readFileSync(f,'utf8')
   console.log('append result',flags,action,result === header+'payload\n' ? 'OK' : JSON.stringify(result))
  }
 }
} finally { if(fs.existsSync(f))fs.unlinkSync(f); fs.rmdirSync(folder) }
