import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'
import { join, exists, read, write, rules, context, index, handoff, wait, fixture, text, warned } from './fixture.mjs'

test('old folders including nested repositories, empty folders and formerly exempt names remain untouched',t=>{
  const f=fixture(t)
  const nested = f.project('legacy/widget')
  write(join(nested,'package.json'),'{}')
  write(rules(nested),'custom')
  const old=[nested,f.project('empty'),f.project('_context-test'),f.repo(f.project('existing'),1)]
  f.install()
  f.repo(nested)
  for (const p of old) {
    assert.equal(f.start(p),null)
    write(join(p,'app.js'),'external')
    assert.equal(f.change(p),null)
    assert.equal(f.stop(p),null)
    assert.ok(!exists(context(p)))
  }
  assert.equal(read(rules(nested)),'custom')
})

test('new Git rule, shallow, old history and read-only sessions',t=>{
  const f=fixture(t)
  f.install()
  const recent=f.repo(f.project('recent'),1)
  assert.equal(f.start(recent),null)
  assert.equal(f.stop(recent),null)
  assert.ok(!exists(context(recent)))
  const clone=join(f.root,'shallow')
  f.git(f.user,'clone','--quiet','--depth=1',pathToFileURL(recent).href,clone)
  for (const p of [clone,f.repo(f.project('old'),1,700000),f.repo(f.project('two'),2)]) {
    assert.equal(f.change(p),null)
    assert.ok(!exists(context(p)))
  }
  for (const p of [recent,f.repo(f.project('empty repository'))]) assert.match(text(f.change(p)),/created/)
})

test('Claude tools, Codex multi-file patch, numbered reminder, active guard and no repeat',t=>{
  const f=fixture(t)
  f.install()
  for (const name of ['Edit','Write','NotebookEdit']) {
    const p=f.project(name)
    assert.match(text(f.change(p,name,name)),/Never copy/)
    assert.equal(f.stop(p,name,true),null)
    const reminder=f.stop(p,name)
    assert.equal(reminder.decision,'block')
    assert.match(reminder.reason,/Never copy the user's global rules/)
    assert.match(reminder.reason,/\(1\).*\n\(2\)/)
    assert.equal(f.stop(p,name),null)
    assert.match(read(join(p,'CLAUDE.md')),/@AGENTS.md/)
  }
  const a=f.project('one'), b=f.project('two')
  const patch='*** Add File: one/new/app.js\n+private-sentinel\n*** Move to: two/a'
  f.send(f.root,'PreToolUse','hidden-session',{tool_name:'apply_patch',tool_input:{command:patch}})
  assert.ok(exists(index(a)) && exists(index(b)))
  const result=f.stop(f.root,'hidden-session')
  assert.ok(result.reason.includes(a) && result.reason.includes(b))
  for (const file of fs.readdirSync(join(f.home,'state'))) assert.doesNotMatch(read(join(f.home,'state',file)),/private-sentinel|hidden-session/)
})

test('shell detection for plain and Git folders, changed dirty files, current handoff and skipped output',async t=>{
  const f=fixture(t)
  f.install()
  for (const p of [f.project('empty'),f.repo(f.project('git'))]) {
    f.start(p,p)
    write(join(p,'app.js'),'change')
    assert.equal(f.stop(p,p)?.decision,'block')
    assert.equal(f.stop(p,p),null)
    write(join(p,'app.js'),'second change')
    assert.equal(f.stop(p,p)?.decision,'block')
    write(join(p,'app.js'),'third change')
    await wait(25)
    write(handoff(p),'up to date')
    assert.equal(f.stop(p,p),null)
  }
  const q=f.project('outputs')
  f.start(q,'skip')
  write(join(q,'node_modules/output.js'),'ignored')
  assert.equal(f.stop(q,'skip'),null)
  assert.ok(!exists(context(q)))
})

test('incomplete snapshots stay silent and never infer edits from partial results',t=>{
  const f=fixture(t)
  f.install()
  const p=f.project('large')
  f.cmd('init',p)
  f.start(p)
  for(let i=0;i<3010;i++) write(join(p,String(i)),'')
  const start=performance.now()
  assert.equal(f.stop(p),null)
  assert.ok(performance.now()-start<2500)
})

test('nonempty generator without git needs manual init. Internal paths, malformed input and stale state are safe',t=>{
  const f=fixture(t)
  f.install()
  const p=f.project('generated')
  write(join(p,'package.json'),'{}')
  assert.equal(f.change(p),null)
  assert.ok(!exists(handoff(p)))
  f.cmd('init',p)
  assert.equal(f.change(p,'next','Write','.context/memory/lesson.md'),null)
  assert.equal(f.change(p,'next','Write','AGENTS.md'),null)
  warned(JSON.parse(f.run(f.hook,[],'{')))
  f.start(p,'old')
  const state=join(f.home,'state')
  const file=join(state,fs.readdirSync(state)[0])
  fs.utimesSync(file,1,1)
  f.start(p,'fresh')
  assert.ok(!exists(file))
})
