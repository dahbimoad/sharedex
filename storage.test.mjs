import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import {fixture,join,write,read,exists,backup,settings,cli,warned,isolatedIO} from './fixture.mjs'

const original='{"custom":"private-sentinel"}'
function dotfiles(t) {
  const f=fixture(t)
  const root=fixture(t).root // Separate disposable home outside the repository.
  const backups=join(f.codex,'sharedex-backups')
  f.repo(f.user)
  write(join(f.user,'.gitignore'),'/chat dir/settings.json\n')
  write(f.chat,original)
  function check() {
    f.git(f.user,'add','.')
    assert.doesNotMatch(f.git(f.user,'ls-files'),/sharedex(?:-backups)?\/|settings\.json/)
    for (const dir of [backups,f.home]) assert.equal(read(join(dir,'.gitignore')),'*\n')
  }
  return {...f,root,backups,check,install:()=>f.cmd('install','--root',root)}
}

test('dotfiles cannot stage private client backups, session state or uninstall leftovers',t=>{
  const f=dotfiles(t)
  const folder=backup(f.install())
  assert.ok(fs.readdirSync(folder).some(n=>read(join(folder,n))===original))
  assert.ok(f.change(fs.mkdtempSync(join(f.root,'project'))))
  const state=join(f.home,'state')
  assert.ok(fs.readdirSync(state).length)
  f.check()
  const undo=backup(f.cmd('uninstall'))
  assert.ok(exists(folder) && exists(state))
  f.check()
  f.cmd('rollback',undo)
  f.check()
})

test('standalone init and rollback protect copies of external project settings',t=>{
  const f=dotfiles(t)
  const p=f.repo(f.root)
  write(join(p,'.gitignore'),'.claude/settings.local.json\n')
  write(settings(p),original)
  const undo=backup(f.cmd('init',p))
  assert.ok(fs.readdirSync(undo).some(n=>read(join(undo,n))===original))
  f.check()
  f.cmd('rollback',undo)
  assert.equal(read(settings(p)),original)
  f.check()
})

test('update previews and protects existing folders even with no runtime changes',t=>{
  const f=dotfiles(t)
  f.install()
  const guards=[f.home,f.backups].map(d=>join(d,'.gitignore'))
  for (const file of guards) if (exists(file)) fs.unlinkSync(file)
  const preview=f.run(cli,['update'],'n\n')
  for (const file of guards) assert.ok(preview.includes(file) && !exists(file))
  f.cmd('update')
  f.check()
})

test('tracked storage or an unreadable enclosing index prevents writes',t=>{
  for (const name of ['sharedex-backups/old/copy','sharedex/state/entry']) {
    const f=dotfiles(t)
    write(join(f.codex,name),'existing')
    f.git(f.user,'add','-f','--','code dir/'+name)
    f.repo(f.codex)
    const failure=f.fail('install','--root',f.root)
    assert.ok(failure.includes(name) && failure.includes(f.user) && failure.includes('git rm --cached'))
    assert.ok(f.fail('init',f.repo(f.root)).includes(name))
    assert.ok(!exists(settings(f.root)))
    assert.equal(read(f.chat),original)
    assert.ok(!exists(f.hook) && !exists(join(f.backups,'.gitignore')))
  }
  const f=dotfiles(t)
  write(join(f.user,'.git/index'),'corrupt')
  assert.match(f.fail('install','--root',f.root),/Cannot verify Git/)
  assert.ok(!exists(f.backups))
})

test('invalid storage guards prevent updates, backups and session writes',t=>{
  const f=dotfiles(t)
  f.install()
  const guards=[f.home,f.backups].map(dir=>join(dir,'.gitignore'))
  for (const file of guards) {
    write(file,'*\n!config.json\n')
    const before=fs.readdirSync(f.backups)
    const p=fs.mkdtempSync(join(f.root,'project'))
    assert.ok(f.fail('update').includes(file))
    assert.ok(f.fail('init',p).includes(file))
    warned(f.change(p))
    assert.ok(!exists(join(f.home,'state')) && !exists(settings(p)))
    assert.deepEqual(fs.readdirSync(f.backups),before)
    write(file,'*\n')
  }
})

test('hooks withhold state after a private path is force tracked',t=>{
  const f=dotfiles(t)
  f.install()
  f.git(f.user,'add','-f','--','code dir/sharedex/config.json')
  const result=f.change(fs.mkdtempSync(join(f.root,'project')))
  warned(result)
  assert.match(result.systemMessage,/git rm --cached/)
  assert.ok(!exists(join(f.home,'state')))
  f.fail('uninstall')
  assert.ok(exists(f.hook))
})

test('interruption just before client replacement leaves no stageable private copy',t=>{
  const f=dotfiles(t)
  isolatedIO(f,`
    fs.renameSync=()=>process.exit(0)
    apply([edit(${JSON.stringify(f.chat)},'${original}','{"value":"interrupted"}')],null)
    assert.fail('expected replacement')`)
  assert.equal(read(f.chat),original)
  f.git(f.user,'add','.')
  assert.doesNotMatch(f.git(f.user,'ls-files'),/settings\.json|\.sharedex-/)
})
