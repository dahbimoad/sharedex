import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {hash} from 'node:crypto'
import {pathToFileURL} from 'node:url'
import {fixture,cli,join,exists,write,read,rules,settings,backup} from './fixture.mjs'

// Preload only in the disposable CLI. Kill immediately, skipping finally blocks.
// Each retry stops at the next write to a logical destination, including backups.
function interrupt() {
  const seen=new Set(JSON.parse(process.env.STOPS))
  const stop=(op,file)=>{
    const key=op+':'+path.relative(process.cwd(),file).replaceAll('\\','/')
      .replace(/sharedex-backups\/\d+-[a-f0-9-]+\//,'sharedex-backups/batch/')
      .replace(/\.sharedex-[^/]{6}\//,'.sharedex-temp/')
      .replace(/\.[a-f0-9-]{36}$/,'.tmp')
    if (seen.has(key)) return
    fs.writeSync(2,'KILL '+key)
    process.kill(process.pid,'SIGKILL')
  }
  for (const method of ['renameSync','linkSync','unlinkSync','writeFileSync']) {
    const call=fs[method]
    fs[method]=function(file,...args) {
      const result=call(file,...args)
      if (method==='renameSync' || method==='linkSync') stop('publish',args[0])
      else if (method==='writeFileSync' || !file.includes('.sharedex-') || file.endsWith('.lock')) stop(method,file)
      return result
    }
  }
}

export function crashes(t,command) {
  const f=fixture(t)
  write(f.chat,'{"original":42}')
  write(f.hooks,'{"other":7}')
  write(f.config,'model = "chosen"\n')
  write(rules(f.codex),'original rules')
  const p=f.project('project')
  write(settings(p),'{"local":3}')
  write(rules(p),'project rules')
  let args=[command]
  if (command==='install') args.push('--root',f.root)
  else {
    const first=backup(f.install())
    if (command==='rollback') args.push(first)
    if (command==='init') args.push(p)
    if (command==='update') {
      const receipt=join(f.home,'install.json')
      const data=JSON.parse(read(receipt))
      for (const name of ['io.mjs','hook.mjs','project.mjs']) {
        const old=read(join(f.home,name))+'\n// old\n'
        write(join(f.home,name),old)
        data.hashes[name]=hash('sha256',old)
      }
      write(receipt,JSON.stringify(data))
      for (const file of [f.chat,f.hooks]) {
        const doc=JSON.parse(read(file))
        doc.hooks.Stop[0].hooks[0].timeout=11
        write(file,JSON.stringify(doc))
      }
    }
  }
  const preload=join(f.user,'stop.mjs')
  write(preload,"import fs from 'node:fs'; import path from 'node:path'; ("+interrupt.toString()+")()")
  function verify() {
    for (const file of [f.chat,f.hooks]) {
      const doc=JSON.parse(read(file))
      assert.equal(file===f.chat ? doc.original : doc.other,file===f.chat ? 42 : 7)
      if (doc.hooks) {
        for (const name of ['hook.mjs','io.mjs','project.mjs','install.json','config.json','existing-projects.json'])
          assert.ok(exists(join(f.home,name)),name)
      }
    }
    for (const file of [f.inv,join(f.home,'install.json'),join(f.home,'config.json')])
      if (exists(file)) JSON.parse(read(file))
    const config=read(f.config)
    assert.match(config,/^(?:# sharedex begin\r?\nproject_doc_fallback_filenames = \["CLAUDE.md"\]\r?\n# sharedex end\r?\n)?model = "chosen"\r?\n$/)
    assert.ok(read(rules(f.codex)).startsWith('original rules'))
    assert.ok(read(rules(p)).startsWith('project rules'))
    assert.equal(JSON.parse(read(settings(p))).local,3)
  }
  const stops=[]
  for (;;) {
    const r=spawnSync(process.execPath,['--import',pathToFileURL(preload).href,cli,...args,'--yes'],
      {...f.opts,env:{...f.opts.env,STOPS:JSON.stringify(stops)}})
    verify()
    if (r.status===0) break
    const key=r.stderr.match(/KILL (.+)$/)?.[1]
    assert.ok(key && !stops.includes(key),r.stderr+' after '+stops.at(-1))
    stops.push(key)
    if (command==='install' && key.endsWith('/hooks.json')) {
      write(f.hooks,JSON.stringify({...JSON.parse(read(f.hooks)),added:true}))
    }
  }
  t.diagnostic(command+' recovered after '+stops.length+' forced exits')
  assert.ok(stops.some(k=>k.endsWith(command==='init' ? 'settings.local.json' : 'hooks.json')))
  assert.equal(exists(f.hook),!['uninstall','rollback'].includes(command))
  if (exists(f.hook)) f.cmd('doctor')
  if (command==='install') assert.equal(JSON.parse(read(f.hooks)).added,true)
  if (command==='init') assert.ok(JSON.parse(read(settings(p))).autoMemoryDirectory)
}
