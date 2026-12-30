import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { join, exists, read, mkdir, write, rules, context, index, handoff, settings, fixture, text, warned } from './fixture.mjs'

test('reject unsafe ignore rules before setup, before git init and on every later load',t=>{
  const f=fixture(t)
  f.install()
  const unsafe = [['.context',' *\n'],['.claude','settings.local.json\n!settings.local.json\n'],
    ['.context',Buffer.from('\uFEFF*\n','utf16le')],['.claude',Buffer.from('settings.local.json\n','utf16le')],
    ['.context','\uFEFF*\n'],['.context',Buffer.from([255,255])]]
  let n=0
  for (const [folder,body] of unsafe) {
    const p=f.project('case'+n++)
    const file=join(p,folder,'.gitignore')
    write(file,body)
    f.fail('init',p)
    assert.ok(!exists(index(p)) && !exists(settings(p)))
    f.repo(p)
    f.fail('init',p)
    assert.ok(!exists(handoff(p)))
  }
  const p=f.project('upgrade')
  f.change(p)
  write(index(p),'private-sentinel')
  write(join(context(p),'.gitignore'),Buffer.from('\uFEFF*\n','utf16le'))
  warned(f.start(p,'plain'))
  f.repo(p)
  warned(f.start(p,'upgrade'))
  assert.equal(f.change(p,'upgrade'),null)
  assert.equal(f.stop(p,'upgrade'),null)
  assert.doesNotMatch(JSON.stringify(f.start(p,'next')),/private-sentinel/)
})

test('effective git excludes after git init and mixed-case tracked private files',t=>{
  const f=fixture(t)
  f.install()
  const p=f.project('plain')
  f.change(p)
  f.repo(p)
  assert.doesNotMatch(f.git(p,'add','--dry-run','.'),/\.context|settings\.local/)
  for (const name of ['.Claude/settings.local.json','.CONTEXT/HANDOFF.md','.claude/.gitignore']) {
    const dir=f.repo(f.project(path.basename(name)))
    write(join(dir,name),'{}')
    f.git(dir,'add','-f',name)
    write(rules(dir),'<!-- shared-context:new-project:v1 -->')
    warned(f.change(dir,name))
    f.fail('init',dir)
    assert.equal(read(join(dir,name)),'{}')
    assert.equal(read(rules(dir)),'<!-- shared-context:new-project:v1 -->')
  }
})

test('tracked clone with matching settings and marked clone missing local files',t=>{
  const f=fixture(t)
  f.install()
  const p=f.project('base')
  f.cmd('init',p)
  f.repo(p,1)
  const clone=join(f.root,'clone')
  f.git(f.user,'clone','-q',p,clone)
  assert.ok(!exists(index(clone)))
  assert.match(text(f.start(clone)),/Memory index/)
  write(index(clone),'private-sentinel')
  f.git(clone,'add','-f','.context/memory/MEMORY.md')
  warned(f.start(clone,'tracked'))
  assert.doesNotMatch(JSON.stringify(f.change(clone,'other')),/private-sentinel/)
})

test('unsafe settings or invalid ignore after an edit cancels pending reminders until a fresh session',t=>{
  const f=fixture(t)
  f.install()
  const p=f.repo(f.project('tracked'))
  f.change(p)
  f.git(p,'add','-f','.claude/settings.local.json')
  warned(f.stop(p))
  f.git(p,'rm','--cached','-f','.claude/settings.local.json')
  assert.equal(f.stop(p),null)
  assert.match(text(f.start(p,'new')),/Memory index/)
  const local=join(p,'.claude/.gitignore')
  fs.appendFileSync(local,'!settings.local.json\n')
  warned(f.change(p,'new'))
  assert.equal(f.stop(p,'new'),null)
})

test('handwritten project settings outside the managed field and existing rules survive an automatic setup',t=>{
  const f=fixture(t)
  f.install()
  const p=f.repo(f.project('recent'))
  write(rules(p),'original')
  write(settings(p),'{"limit":9007199254740993}')
  write(join(p,'CLAUDE.md'),'other instructions')
  const nested=mkdir(join(p,'packages/app'))
  f.change(nested)
  assert.match(read(rules(p)),/^original/)
  assert.match(read(settings(p)),/9007199254740993/)
  assert.match(read(join(p,'CLAUDE.md')),/^other instructions/)
  assert.ok(!exists(context(nested)))
})
