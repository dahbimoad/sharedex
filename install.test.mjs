import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { join, cli, exists, read, mkdir, write, rules, context, index, fixture, text, warned } from './fixture.mjs'

test('interactive preview, decline, multiple roots, default homes, escaped import, update and doctor',t=>{
  const f=fixture(t)
  delete f.opts.env.CODEX_HOME
  delete f.opts.env.CLAUDE_CONFIG_DIR
  const other = mkdir(join(f.user,'other'))
  const out=f.run(cli,['install'],f.root+'\n'+other+'\n\nn\n')
  assert.match(out,/Create .*hooks.json/)
  assert.match(out,/Cancelled/)
  assert.ok(!exists(join(f.user,'.codex')))
  f.cmd('install','--root',f.root,'--root',other)
  assert.match(f.cmd('status'),/other/)
  assert.match(f.cmd('doctor'),/Codex trust/)
  assert.match(read(join(f.user,'.claude/CLAUDE.md')),/f\\ [\w-]{6}\/\.codex\/AGENTS\.md/)
  assert.match(f.cmd('update'),/No changes/)
  fs.renameSync(other,other+' moved')
  assert.match(f.fail('doctor'),/FAIL  project roots/)
})

test('install twice, repair missing hooks, preserve global edits, unrelated hooks and TOML during uninstall',t=>{
  const f=fixture(t)
  const toml='\uFEFF[tools]\r\nenabled = true\r\n'
  write(f.config,toml)
  write(rules(f.codex),'existing rules')
  write(join(f.claude,'CLAUDE.md'),'local rules\n')
  const custom = {hooks:[{type:'command',command:'echo ok'}]}
  write(f.chat,JSON.stringify({hooks:{Stop:[custom]},custom:true}))
  write(f.hooks,'{"hooks":{"SessionStart":[]},"large":9007199254740993}')
  f.install()
  assert.match(f.install(),/No changes/)
  assert.equal(JSON.parse(read(f.chat)).hooks.Stop.length,2)
  const doc=JSON.parse(read(f.chat))
  doc.hooks.Stop.pop()
  doc.extra=7
  write(f.chat,JSON.stringify(doc))
  assert.match(f.fail('doctor'),/FAIL  hooks/)
  f.cmd('update')
  fs.appendFileSync(rules(f.codex),'later')
  fs.appendFileSync(f.config,'# added\n')
  const p=f.project('new')
  f.change(p)
  f.cmd('uninstall')
  assert.deepEqual(JSON.parse(read(f.chat)),{hooks:{Stop:[custom]},custom:true,extra:7})
  assert.match(read(f.hooks),/9007199254740993/)
  assert.equal(read(f.config),toml+'# added\n')
  assert.equal(read(rules(f.codex)),'existing rules\nlater')
  assert.equal(read(join(f.claude,'CLAUDE.md')),'local rules\n')
  assert.ok(exists(index(p)) && !exists(f.inv) && !exists(f.hook))
  assert.match(f.cmd('uninstall'),/No changes/)
})

test('pre-existing fallback and import are never claimed',t=>{
  const f=fixture(t)
  const line='@'+rules(f.codex).split(path.sep).join('/').replaceAll(' ','\\ ')
  write(join(f.claude,'CLAUDE.md'),line)
  const original='project_doc_fallback_filenames = ["CLAUDE.md"]\n'
  write(f.config,original)
  f.install()
  f.cmd('uninstall')
  assert.equal(read(join(f.claude,'CLAUDE.md')),line)
  assert.equal(read(f.config),original)
})

test('legacy source hooks and broken client configs fail before any writes',t=>{
  const f=fixture(t)
  for (const target of [f.chat,f.hooks]) {
    for (const command of [{command:'node',args:['dir/context-hook.mjs']},{command:'node "dir/context-hook.mjs"'}]) {
      write(target,JSON.stringify({hooks:{Stop:[{hooks:[command]}]}}))
      assert.match(f.fail('install','--root',f.root),/Private context/)
    }
    for (const bad of ['[]','{','{"hooks":{"Stop":{}}}']) {
      write(target,bad)
      f.fail('install','--root',f.root)
    }
    write(target,'{}')
  }
  write(f.config,'bad =')
  f.fail('install','--root',f.root)
  assert.ok(!exists(rules(f.codex)))
})

test('strict inventory, silent outside, once-only warning and missing inventory rebuilt on reinstall',t=>{
  const f=fixture(t)
  f.project('before')
  f.install()
  const p=f.project('later')
  for (const bad of ['[1]','{}','["relative"]','[',read(f.inv).replace(']',',]')]) {
    write(f.inv,bad)
    f.fail('update')
    f.fail('install','--root',f.root)
    assert.equal(f.start(f.user,bad),null)
    warned(f.start(p,bad))
    assert.equal(f.change(p,bad),null)
    assert.ok(!exists(context(p)))
  }
  fs.renameSync(f.inv,f.inv+'.broken')
  warned(f.change(p,'missing'))
  f.install()
  assert.ok(JSON.parse(read(f.inv)).includes(p))
  assert.equal(f.change(p,'after'),null)
})

test('inventory protects descendants even after valid JSON tampering, and adding a root never reclassifies new projects',t=>{
  const f=fixture(t)
  const old=f.project('prior')
  f.install()
  const p=f.project('later')
  const extra=mkdir(join(f.user,'extra'))
  mkdir(join(extra,'existing'))
  f.cmd('install','--root',extra)
  assert.deepEqual(JSON.parse(read(f.inv)),[old,join(extra,'existing')])
  delete f.opts.env.CODEX_HOME
  assert.match(text(f.change(p)),/created/)
  write(f.inv,'[]')
  warned(f.change(old,'other'))
  assert.ok(!exists(context(old)))
})

test('simulated runtime upgrade preserves client files, refuses locally edited runtime and changed blocks',t=>{
  const f=fixture(t)
  const source=mkdir(join(f.user,'source'))
  for(const n of ['cli.mjs','project.mjs','install.mjs','io.mjs','hook.mjs','templates'])
    fs.cpSync(join(import.meta.dirname,n),join(source,n),{recursive:true})
  f.install()
  const original=read(f.hook)
  const next=original+'\n// revision\n'
  write(join(source,'hook.mjs'),next)
  const guards=[f.home,join(f.codex,'sharedex-backups')].map(dir=>join(dir,'.gitignore'))
  for (const file of guards) fs.unlinkSync(file)
  fs.appendFileSync(rules(f.codex),'personal addition')
  f.run(join(source,'cli.mjs'),['update','--yes'])
  for (const file of guards) assert.equal(read(file),'*\n')
  assert.equal(read(f.hook),next)
  assert.match(read(rules(f.codex)),/personal addition$/)
  write(f.hook,original)
  f.fail('update')
  write(f.hook,next)
  write(rules(f.codex),read(rules(f.codex)).replace('Shared project context','Edited'))
  f.fail('uninstall')
  assert.equal(read(f.hook),next)
})

test('fenced examples do not count as imports. Doctor detects a disabled import',t=>{
  const f=fixture(t)
  const line='@'+rules(f.codex).split(path.sep).join('/').replaceAll(' ','\\ ')
  const file=join(f.claude,'CLAUDE.md')
  write(file,'~~~\n'+line+'\n~~~\n')
  f.install()
  assert.equal(read(file).split(line).length,3)
  f.cmd('doctor')
  write(file,'~~~\n'+read(file).split('~~~\n').at(-1)+'\n~~~')
  assert.match(f.fail('doctor'),/FAIL  Claude import/)
  const p=f.project('manual')
  write(join(p,'CLAUDE.md'),'~~~\n@AGENTS.md\n~~~')
  f.cmd('init',p)
  assert.match(read(join(p,'CLAUDE.md')),/~~~\n\n@AGENTS\.md/)
})
