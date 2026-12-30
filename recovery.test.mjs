import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { join, cli, exists, read, mkdir, write, rules, context, index, handoff, settings, fixture, text, backup, isolatedIO } from './fixture.mjs'

test('manual migration backs up and preserves existing text, JSON and notes. Rollback checks for edits',t=>{
  const f=fixture(t)
  const p=f.project('legacy')
  write(rules(p),'old')
  write(join(p,'CLAUDE.md'),'local')
  write(settings(p),'{"other":42}')
  write(index(p),'lesson')
  f.install()
  const dir=backup(f.cmd('init',p))
  assert.match(read(rules(p)),/^old/)
  assert.match(read(join(p,'CLAUDE.md')),/^local\n\n@AGENTS.md/)
  assert.equal(JSON.parse(read(settings(p))).other,42)
  assert.equal(read(index(p)),'lesson')
  assert.match(f.cmd('init',p),/No changes/)
  const managed=read(rules(p))
  write(rules(p),'changed')
  f.fail('rollback',dir)
  assert.ok(exists(handoff(p)))
  write(rules(p),managed)
  f.cmd('rollback',dir)
  assert.equal(read(rules(p)),'old')
  assert.equal(read(index(p)),'lesson')
  assert.equal(read(settings(p)),'{"other":42}')
})

test('global rollback, tampered backup, concurrent destination edit after preflight',t=>{
  const f=fixture(t)
  write(rules(f.codex),'prior')
  const dir=backup(f.install())
  const manifest=JSON.parse(read(join(dir,'manifest.json')))
  const copy=join(dir,String(manifest.files.findIndex(x=>x.file===rules(f.codex))))
  write(copy,'tampered')
  f.fail('rollback',dir)
  assert.ok(exists(f.inv))
  write(copy,'prior')
  f.cmd('rollback',dir)
  assert.equal(read(rules(f.codex)),'prior')
  assert.ok(!exists(f.inv))
  const a=join(f.user,'a'), b=join(f.user,'b')
  write(a,'a')
  write(b,'b')
  isolatedIO(f,`
    const a='a', b='b'
    assert.throws(()=>apply([edit(a,'a','A'),edit(b,'b','B')],null,({file})=>{
      if (file===b) fs.writeFileSync(b,'outside edit')
    }),/Changed during/)`)
  assert.equal(read(a),'a')
  assert.equal(read(b),'outside edit')
})

test('manual discovery for nested Git, Flutter, Go, .NET and JS monorepos',t=>{
  const f=fixture(t)
  f.install()
  for (const name of ['go.mod','go.work','pubspec.yaml','app.csproj','app.slnx','pnpm-workspace.yaml','package.json','.git']) {
    const p=f.project('case-'+name)
    if (name==='.git') f.repo(p)
    else write(join(p,name),'{}')
    const child=mkdir(join(p,'src'))
    f.fail('init',child)
    assert.ok(!exists(context(p)) && !exists(context(child)))
    if (name==='pnpm-workspace.yaml') write(join(child,'package.json'),'{}')
    f.cmd('init',p)
    assert.ok(exists(index(p)))
  }
  f.fail('init',f.root)
})

test('malformed JSON, read-only settings and partial setup repair',t=>{
  const f=fixture(t)
  f.install()
  const p=f.project('broken')
  for (const bad of ['{','[]','false']) {
    write(settings(p),bad)
    f.fail('init',p)
    assert.ok(!exists(handoff(p)))
  }
  write(settings(p),'{}')
  fs.chmodSync(settings(p),0o444)
  try { f.fail('init',p) } finally { fs.chmodSync(settings(p),0o600) }
  f.cmd('init',p)
  fs.renameSync(join(p,'CLAUDE.md'),join(p,'previous'))
  fs.renameSync(handoff(p),join(p,'prior'))
  f.start(p)
  assert.ok(exists(handoff(p)) && exists(join(p,'CLAUDE.md')))
})

test('concurrent initializers and concurrent Stop emit a single reminder',async t=>{
  const f=fixture(t)
  f.install()
  const p=f.project('pair')
  async function concurrent(script,args,input) {
    const child=spawn(process.execPath,[script,...args],f.opts)
    const closed=once(child,'close')
    let out='',err=''
    child.stdout.on('data',s=>out+=s)
    child.stderr.on('data',s=>err+=s)
    child.stdin.end(input)
    assert.equal((await closed)[0],0,err)
    return out
  }
  await Promise.all(Array.from({length:4},()=>concurrent(cli,['init',p])))
  assert.equal(read(rules(p)).match(/# Project rules/g).length,1)
  assert.equal(read(join(p,'CLAUDE.md')).trim(),'@AGENTS.md')
  f.change(p)
  const results=await Promise.all([1,2].map(()=>concurrent(f.hook,[],f.event(p,'Stop'))))
  assert.equal(results.filter(Boolean).length,1)
  assert.match(results.join(''),/block/)
})

test('lock timeout is injectable and preserves an existing lock',t=>{
  const f=fixture(t)
  const file=join(f.user,'busy.lock')
  write(file,'other owner')
  isolatedIO(f,`assert.throws(()=>locked('busy.lock',()=>assert.fail(),0),/lock unavailable/)`)
  assert.equal(read(file),'other owner')
})
