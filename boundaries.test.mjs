import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {backup,context,exists,fixture,handoff,index,join,mkdir,read,rules,symlink,text,write} from './fixture.mjs'

test('roots cannot equal or sit below an approval, in either order or via an alias',t=>{
  const f=fixture(t)
  const parent=mkdir(join(f.user,'work'))
  const root=mkdir(join(parent,'projects'))
  const legacy=mkdir(join(root,'legacy'))
  const alias=join(f.user,'alias')
  symlink(parent,alias)
  f.cmd('install','--root',root)
  const file=join(f.home,'config.json')
  const config={...JSON.parse(read(file)),loadFromGeneralFolders:false}
  write(file,JSON.stringify(config))
  assert.match(f.fail('init',alias),/root/i)
  assert.ok(!exists(context(parent)))
  assert.equal(f.start(legacy),null)

  // Simulate an overlapping config written by an older version.
  write(rules(parent),'<!-- shared-context:new-project:v1 -->')
  write(handoff(parent),'parent sentinel')
  write(file,JSON.stringify({...config,approvedProjects:[parent]}))
  f.fail('update')
  assert.doesNotMatch(JSON.stringify(f.start(legacy,'old')),/sentinel|additionalContext/)
  write(file,JSON.stringify(config))
  const outside=mkdir(join(f.user,'elsewhere'))
  f.cmd('init',outside)
  const child=mkdir(join(outside,'child'))
  for (const base of [outside,child]) f.fail('install','--root',base)
  assert.deepEqual(JSON.parse(read(file)).projectRoots,[root])
  write(file,JSON.stringify({...config,approvedProjects:[parent]}))
  const undo=backup(f.cmd('uninstall'))
  assert.ok(!exists(f.hook))
  f.fail('rollback',undo)
  assert.ok(!exists(f.hook))
})

test('an approval created before installation cannot contain a new root',t=>{
  const f=fixture(t)
  const p=mkdir(join(f.user,'work'))
  f.cmd('init',p)
  const nested=mkdir(join(p,'projects'))
  f.fail('install','--root',nested)
  assert.ok(!exists(f.hook))
})

test('a configured root or home with project evidence receives only a handoff path',t=>{
  const f=fixture(t)
  const other=mkdir(join(f.user,'other'))
  f.cmd('install','--root',f.root,'--root',other)
  const target=f.project('target')
  f.cmd('init',target)
  write(handoff(target),'handoff sentinel')
  write(index(target),'index sentinel')
  const file=join(target,'app.js')
  const edit=(cwd,id)=>text(f.change(cwd,id,'Write',file))
  assert.match(edit(other,'plain'),/index sentinel/)
  f.repo(other)
  assert.equal(edit(other,'git'),'Project handoff — '+handoff(target))
  assert.equal(f.stop(other,'git').decision,'block')
  write(join(f.user,'package.json'),'{}')
  assert.equal(edit(f.user,'manifest'),'Project handoff — '+handoff(target))
})

test('a replacement checkout cannot reuse a stale approval on edit, startup or Stop',t=>{
  const f=fixture(t)
  const legacy=f.project('legacy')
  f.install()
  for (const p of [join(f.user,'outside'),join(legacy,'widget')]) {
    f.cmd('init',mkdir(p))
    f.start(p,p)
    fs.renameSync(p,p+'-moved')
    write(rules(p),'handwritten rules')
    f.repo(p,1)
    assert.equal(f.stop(p,p),null)
    assert.equal(f.start(p,'replacement'),null)
    assert.equal(f.change(p,'replacement'),null)
    assert.equal(f.change(f.user,'general','Write',join(p,'app.js')),null)
    assert.equal(read(rules(p)),'handwritten rules')
    assert.ok(!exists(context(p)))
    f.cmd('init',p)
    assert.match(text(f.start(p,'approved')),/Memory index/)
  }
})

test('only the installed client invocation is owned across install, update, rollback and uninstall',t=>{
  const f=fixture(t)
  const script=f.hook.split(path.sep).join('/')
  const claude={type:'command',command:'node',args:[script]}
  const codex={type:'command',command:'node "'+script+'"'}
  const cases=[
    [f.chat,[{...claude,args:['audit.mjs',script]}, {...claude,args:[script,'audit']}, {...claude,command:'other'},codex]],
    [f.hooks,[{...codex,command:'node audit.mjs "'+script+'"'}, {...codex,command:codex.command+' --audit'}, {...codex,args:['audit']},claude]]
  ]
  for (const [file,handlers] of cases) write(file,JSON.stringify({hooks:{Stop:[{hooks:handlers}]}}))
  const verify=(installed)=>{
    for (const [file,handlers] of cases) {
      const all=JSON.parse(read(file)).hooks.Stop.flatMap(g=>g.hooks)
      assert.deepEqual(all.slice(0,handlers.length),handlers)
      assert.equal(all.length,handlers.length+Number(installed))
    }
  }
  const original=backup(f.install())
  verify(true)
  // A later edit must also prevent file-level rollback from overwriting a handler.
  const installedChat=read(f.chat)
  const edited=JSON.parse(installedChat)
  edited.hooks.Stop.push({hooks:[{...claude,args:['later.mjs',script]}]})
  write(f.chat,JSON.stringify(edited))
  f.fail('rollback',original)
  assert.deepEqual(JSON.parse(read(f.chat)),edited)
  write(f.chat,installedChat)
  for (const [file] of cases) {
    const doc=JSON.parse(read(file))
    doc.hooks.Stop.at(-1).hooks[0].timeout=55
    write(file,JSON.stringify(doc))
  }
  const changed=backup(f.cmd('update'))
  verify(true)
  f.cmd('rollback',changed)
  verify(true)
  f.cmd('update')
  f.cmd('rollback',original)
  verify(false)
  f.install()
  f.cmd('uninstall')
  verify(false)
})
