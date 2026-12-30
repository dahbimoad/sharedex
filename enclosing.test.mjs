import test from 'node:test'
import assert from 'node:assert/strict'
import { join, exists, read, mkdir, write, rules, index, handoff, settings, fixture, text, backup, warned } from './fixture.mjs'

function refused(message,outer,file) {
  assert.ok(message.includes(outer),message)
  assert.ok(message.includes(file),message)
  assert.match(message,/git rm --cached/)
}

for (const file of ['.claude/settings.local.json','.context/memory/MEMORY.md']) {
  test('outer index blocks automatic setup and init for '+file,t=>{
    const f=fixture(t)
    f.install()
    const outer=f.repo(f.project('outer'))
    const p=mkdir(join(outer,'app'))
    write(join(p,file),'{}')
    f.git(outer,'add','--','app/'+file)
    f.repo(p)
    const result=f.change(p)
    warned(result)
    refused(result.systemMessage,outer,'app/'+file)
    refused(f.fail('init',p),outer,'app/'+file)
    assert.equal(read(join(p,file)),'{}')
    for (const name of ['AGENTS.md','CLAUDE.md','.context/.gitignore','.claude/.gitignore','.context/HANDOFF.md'])
      assert.ok(!exists(join(p,name)))
    f.git(outer,'rm','--cached','--','app/'+file)
    // Existing unprotected memory needs explicit repair before the hook can read it.
    if (file.startsWith('.context')) f.cmd('init',p)
    assert.match(text(f.change(p,'fixed')),/Memory index/)
    for (const prefix of ['app/','']) {
      const names=['.context/HANDOFF.md','.context/memory/MEMORY.md','.claude/settings.local.json',
        '.context/.gitignore','.claude/.gitignore'].map(n=>prefix+n)
      assert.deepEqual(f.git(prefix ? outer : p,'check-ignore','--',...names).split(/\r?\n/),names)
    }
  })
}

test('outermost index blocks loads, reminders, rollback and linked access to main memory',t=>{
  const f=fixture(t)
  f.install()
  const outer=f.project('outer')
  const mid=mkdir(join(outer,'café [1]'))
  const p=mkdir(join(mid,'app'))
  write(index(p),'private-sentinel')
  const undo=backup(f.cmd('init',p))
  f.change(p,'editing')
  f.repo(outer)
  const file='café [1]/app/.context/memory/MEMORY.md'
  f.git(outer,'add','-f','--',':(literal)'+file)
  f.repo(mid)
  f.repo(p,1)
  const linked=join(f.root,'linked')
  f.git(p,'worktree','add','-q','--detach',linked)
  for (const result of [f.start(p,'load'),f.stop(p,'editing'),f.start(linked,'linked')]) {
    warned(result)
    refused(result.systemMessage,outer,file)
    assert.doesNotMatch(JSON.stringify(result),/private-sentinel/)
  }
  refused(f.fail('rollback',undo),outer,file)
  assert.ok(exists(handoff(p)) && !exists(settings(linked)))
})

test('a broken enclosing Git index blocks setup and loading',t=>{
  const f=fixture(t)
  f.install()
  const outer=f.repo(f.project('outer'))
  const p=f.repo(mkdir(join(outer,'app')))
  f.cmd('init',p)
  const other=f.repo(mkdir(join(outer,'other')))
  write(join(outer,'.git/index'),'broken')
  warned(f.start(p))
  warned(f.change(other,'new'))
  assert.ok(f.fail('init',other).includes(outer))
  assert.ok(!exists(rules(other)))
})

test('a real submodule gitlink permits a protected checkout beneath it',t=>{
  const f=fixture(t)
  f.install()
  const source=f.repo(f.project('source'),1)
  const outer=f.repo(f.project('outer'))
  f.git(outer,'-c','protocol.file.allow=always','submodule','add','-q',source,'sub')
  const p=f.repo(mkdir(join(outer,'sub','app')))
  f.cmd('init',p)
  assert.match(text(f.start(p)),/Memory index/)
})
