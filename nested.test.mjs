import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {join, mkdir, write, read, exists, rules, context, handoff, index, fixture, text} from './fixture.mjs'

function init(f,dir,name) {
  mkdir(dir)
  write(join(dir,'package.json'),'{}')
  f.cmd('init',dir)
  write(handoff(dir),name+' handoff')
  write(index(dir),name+' memory')
  return dir
}
function checkNotes(result,name) {
  const body=text(result)
  assert.deepEqual(body.match(/\w+ (?:handoff|memory)$/gm),[name+' handoff',name+' memory'])
}
function checkNested(f,outer,inner,name) {
  const sub=mkdir(join(inner,'src'))
  checkNotes(f.start(sub,'inside'),name)
  checkNotes(f.change(sub,'first-edit'),name)
  assert.match(text(f.start(outer,'outside')),/outer handoff/)
  const file=join(sub,'app.js')
  assert.equal(text(f.change(outer,'outside','Write',file)),'Project handoff — '+handoff(inner))
  write(file,'inner change')
  for (const [p,id] of [[sub,'inside'],[sub,'first-edit'],[outer,'outside']]) {
    const reason=f.stop(p,id)?.reason ?? ''
    assert.ok(reason.includes(handoff(inner)),reason)
    assert.ok(!reason.includes(handoff(outer)),reason)
  }
  f.start(outer,'shell')
  write(file,'another inner change')
  assert.equal(f.stop(outer,'shell'),null)
  write(join(outer,'own.js'),'outer change')
  assert.ok(f.stop(outer,'shell').reason.includes(handoff(outer)))
}

test('moving a marked project under another approval keeps its own notes and Stop target',t=>{
  const f=fixture(t)
  f.install()
  const outer=init(f,f.project('A'),'outer')
  const source=init(f,f.project('B'),'inner')
  const inner=join(outer,'B')
  fs.renameSync(source,inner)
  checkNested(f,outer,inner,'inner')
  f.opts.cwd=join(inner,'src')
  for (const cmd of ['status','doctor','update']) {
    assert.ok(f.cmd(cmd).includes('Current project '+inner))
  }
  f.cmd('init',inner)
  assert.equal(read(index(inner)),'inner memory')
})
test('reinstall with an inventoried parent still finds a nested marked project',t=>{
  const f=fixture(t)
  f.install()
  const outer=init(f,f.project('A'),'outer')
  const inner=init(f,join(outer,'B'),'inner')
  f.cmd('uninstall')
  f.install()
  checkNested(f,outer,inner,'inner')
})
test('nearest of three markers wins, with no fallback past an unmarked repository or private folder',t=>{
  const f=fixture(t)
  f.install()
  const a=init(f,f.project('a'),'outer')
  const b=init(f,join(a,'b'),'middle')
  const c=init(f,join(b,'c'),'inner')
  const git=f.repo(mkdir(join(c,'independent')),2)
  f.cmd('uninstall')
  f.install()
  for (const [dir,name] of [[a,'outer'],[b,'middle'],[c,'inner']])
    checkNotes(f.start(mkdir(join(dir,'sub')),name),name)
  assert.equal(f.start(git,'git'),null)
  assert.equal(f.change(git,'git'),null)
  assert.equal(f.start(context(c),'internal'),null)
  write(join(git,'change.js'),'other repo')
  write(join(c,'file'),'change')
  assert.equal(f.stop(b,'middle'),null)
  assert.equal(f.stop(a,'outer'),null)
  assert.equal(f.stop(git,'git'),null)
})
test('ordinary monorepo packages with their own manifests still belong to the outer project',t=>{
  const f=fixture(t)
  f.install()
  const a=init(f,f.project('mono'),'outer')
  const pkg=mkdir(join(a,'packages/lib'))
  write(join(pkg,'package.json'),'{}')
  write(rules(pkg),'only ordinary package rules')
  checkNotes(f.start(pkg,'package'),'outer')
  checkNotes(f.change(pkg,'edit'),'outer')
  write(join(pkg,'app.js'),'edit')
  assert.ok(f.stop(a,'package').reason.includes(handoff(a)))
  assert.ok(!exists(context(pkg)))
})
test('Git snapshots skip nested markers and worktrees while ordinary files remain visible',t=>{
  const f=fixture(t)
  f.install()
  const a=init(f,f.project('checkout'),'outer')
  const b=init(f,join(a,'nested'),'inner')
  f.repo(a,1)
  const linked=join(a,'linked')
  f.git(a,'worktree','add','-q','--detach',linked)
  checkNotes(f.start(b,'child'),'inner')
  assert.match(text(f.start(linked,'linked')),/outer memory/)
  f.start(a,'git')
  write(join(b,'app.js'),'nested')
  write(join(linked,'app.js'),'linked')
  assert.equal(f.stop(a,'git'),null)
  write(join(a,'app.js'),'parent')
  assert.ok(f.stop(a,'git').reason.includes(handoff(a)))
})
