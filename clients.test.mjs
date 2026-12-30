import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {join,read,write,exists,fixture,cli,rules} from './fixture.mjs'

test('uncertain TOML stays byte-for-byte intact with warning while other files install',t=>{
  const f=fixture(t)
  const key='project_doc_fallback_filenames'
  for (const assignment of ['"project_doc_fallback_\\u0066ilenames"',"'"+key+"'",key+'.other','client.'+key,key,'opts = { '+key]) {
    const original='\uFEFF'+assignment+' = ["README.md"]'+(assignment.startsWith('opts')?' }':'')+'\r\n'
    write(f.config,original)
    assert.match(f.install(),/Warning: config.toml unchanged/)
    assert.equal(read(f.config),original)
    f.cmd('doctor')
    f.cmd('uninstall')
    assert.equal(read(f.config),original)
  }
})
test('edited hooks are previewed, replaced once and removed by script path without touching other handlers',t=>{
  const f=fixture(t)
  f.install()
  const other={type:'command',command:'node "elsewhere/hook.mjs"'}
  function change(file) {
    const doc=JSON.parse(read(file))
    const stop=doc.hooks.Stop.find(group=>group.hooks.some(h=>h.command!==other.command))
    stop.hooks[0].timeout=91
    stop.hooks.push(other)
    write(file,JSON.stringify(doc))
  }
  for(const file of [f.chat,f.hooks]) change(file)
  const preview=f.run(cli,['update'],'n\n')
  assert.match(preview,/"timeout": 91/)
  assert.match(preview,/Cancelled/)
  assert.match(read(f.chat),/91/)
  f.cmd('update')
  for (const file of [f.chat,f.hooks]) {
    const handlers=JSON.parse(read(file)).hooks.Stop.flatMap(g=>g.hooks)
    assert.equal(handlers.length,2)
    assert.ok(handlers.every(h=>!h.timeout))
    change(file)
  }
  f.cmd('uninstall')
  for (const file of [f.chat,f.hooks]) {
    assert.deepEqual(JSON.parse(read(file)).hooks.Stop.flatMap(g=>g.hooks),[other,other])
  }
})
test('BOM and CRLF survive JSON changes. Appended personal text stays on a new line',t=>{
  const f=fixture(t)
  const files=[f.chat,f.hooks]
  for (const file of files) write(file,'\uFEFF{\r\n  "enabled": true\r\n}\r\n')
  const md=[rules(f.codex),join(f.claude,'CLAUDE.md')]
  for (const file of md) write(file,'first\r\nlast')
  f.install()
  for (const file of md) {
    assert.match(read(file),/last\r\n\r\n<!-- sharedex begin -->/)
    fs.appendFileSync(file,'later')
  }
  function check() {
    for (const file of files) {
      assert.match(read(file),/^\uFEFF\{\r\n/)
      assert.doesNotMatch(read(file),/(?<!\r)\n/)
    }
  }
  check()
  f.cmd('uninstall')
  check()
  for (const file of md) assert.equal(read(file),'first\r\nlast\r\nlater')
})
test('doctor fails when Git is absent, warns about GUI PATH',t=>{
  const f=fixture(t)
  f.install()
  f.opts.env.PATH=f.user
  const output=f.fail('doctor')
  assert.match(output,/FAIL  Git on PATH/)
  assert.match(output,/GUI apps.*node.*PATH/)
})
test('the distribution uses a private package with an explicit runtime allowlist',()=>{
  const pkg=JSON.parse(read(join(import.meta.dirname,'package.json')))
  assert.equal(pkg.private,true)
  assert.equal(pkg.version,'0.1.0')
  assert.equal(pkg.license,'MIT')
  assert.ok(!('dependencies' in pkg))
  assert.equal(pkg.bin[pkg.name],'./cli.mjs')
  for (const file of pkg.files) {
    assert.match(file,/^(?:(?:cli|hook|install|io|project)\.mjs|templates\/(?:AGENTS|HANDOFF|MEMORY)\.md|README\.md|LICENSE)$/)
    assert.ok(exists(join(import.meta.dirname,file)))
  }
})
