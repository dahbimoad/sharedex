// Test-only. Reuse a Windows PowerShell process for repeated ACL batches.
// The permission tests still exercise the ordinary one-shot invocation.
import fs from 'node:fs'
import path from 'node:path'
import cp from 'node:child_process'
import {syncBuiltinESMExports} from 'node:module'
import {pathToFileURL} from 'node:url'

const join=path.join
const script=fs.readFileSync(join(import.meta.dirname,'io.mjs'),'utf8').split('const permissions = `')[1].split('`')[0].replaceAll('\r\n','\n')
let queue
let ps
if (!process.env.ACL_QUEUE) process.getBuiltinModule('node:test').after(()=>{
  if (!queue) return
  ps.kill()
  fs.rmSync(queue,{recursive:true,maxRetries:3})
})
export function shareACL(env) {
  if (process.platform!=='win32' || process.argv[1].endsWith('permissions.test.mjs')) return
  if (!queue) {
    queue=fs.mkdtempSync(join(import.meta.dirname,'q '))
    const loop=`
      $ErrorActionPreference='Stop'
      $q=$env:ACL_QUEUE
      $parent=[Diagnostics.Process]::GetProcessById(${process.pid})
      while (!$parent.HasExited -and [IO.Directory]::Exists($q)) {
        foreach ($file in [IO.Directory]::GetFiles($q,'*.in')) {
          # Rename can become visible before the publishing handle closes.
          try { $inputText=[IO.File]::ReadAllText($file) } catch [IO.IOException] { continue }
          try {
            & {
              ${script.replace('[Console]::ReadLine()','$inputText')}
            }
            $status='0'
          } catch { $status=$_.Exception.Message }
          [IO.File]::Delete($file)
          [IO.File]::WriteAllText($file+'.tmp',$status)
          [IO.File]::Move($file+'.tmp',$file+'.out')
        }
        [Threading.Thread]::Sleep(4)
      }`
    const worker={...env,HOME:queue,USERPROFILE:queue,TEMP:queue,TMP:queue,ACL_QUEUE:queue}
    ps=cp.spawn(join(env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),
      ['-NoProfile','-NonInteractive','-Command',loop],{windowsHide:true,env:worker,stdio:'ignore'})
  }
  env.ACL_QUEUE=queue
  env.NODE_OPTIONS='--import='+pathToFileURL(import.meta.filename).href
}

if (process.env.ACL_QUEUE) {
  const spawn=cp.spawnSync
  const {writeFileSync,renameSync,unlinkSync}=fs
  cp.spawnSync=function(exe,args,opts) {
    if (!exe.endsWith('powershell.exe') || args.at(-1).replaceAll('\r\n','\n')!==script)
      return spawn(exe,args,opts)
    const file=join(process.env.ACL_QUEUE,process.pid+'.in')
    const job=JSON.parse(Buffer.from(opts.input,'base64'))
    for (const item of job.files) if (item.source) item.source=path.resolve(item.source)
    writeFileSync(file+'.job',Buffer.from(JSON.stringify(job)).toString('base64'))
    renameSync(file+'.job',file)
    const end=Date.now()+10000
    while (!fs.existsSync(file+'.out')) {
      if (Date.now()>end) throw Error('ACL fixture timed out')
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,4)
    }
    const result=fs.readFileSync(file+'.out','utf8')
    unlinkSync(file+'.out')
    if (result!=='0') throw Error('ACL fixture refused: '+result)
    return {status:0}
  }
  syncBuiltinESMExports()
}
