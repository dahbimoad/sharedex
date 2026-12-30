import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import {shareACL} from './acl-fixture.mjs'

const join = path.join
const cli = join(import.meta.dirname,'cli.mjs')
const exists = fs.existsSync
const read = file => fs.readFileSync(file,'utf8')
const mkdir = p => { fs.mkdirSync(p,{recursive:true}); return p }
function write(file,value) {
  mkdir(path.dirname(file))
  fs.writeFileSync(file,value)
}
const rules = p=>join(p,'AGENTS.md')
const context = p=>join(p,'.context')
const index = p=>join(context(p),'memory/MEMORY.md')
const handoff = p=>join(context(p),'HANDOFF.md')
const settings = p=>join(p,'.claude/settings.local.json')
const wait = ms => new Promise(done=>setTimeout(done,ms))

function fixture(t) {
  const user = fs.mkdtempSync(join(import.meta.dirname,'f '))
  t.after(()=>{
    assert.equal(path.dirname(user),import.meta.dirname)
    assert.ok(path.basename(user).startsWith('f '))
    fs.rmSync(user,{recursive:true,maxRetries:3})
  })
  const codex = join(user,'code dir')
  const claude = join(user,'chat dir')
  const home = join(codex,'sharedex')
  const root = mkdir(join(user,'projects'))
  const env = {PATH:process.env.PATH,HOME:user,USERPROFILE:user,CODEX_HOME:codex,CLAUDE_CONFIG_DIR:claude,
    TEMP:user,TMP:user,TMPDIR:user,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:join(user,'empty')}
  for (const k of ['SystemRoot','ComSpec','PATHEXT','WINDIR']) if (process.env[k]) env[k]=process.env[k]
  const opts = {cwd:user,env,windowsHide:true,encoding:'utf8',timeout:23000}
  shareACL(env)
  function run(script,args,input='',code=0) {
    const r = spawnSync(process.execPath,[script,...args],{...opts,input})
    assert.equal(r.status,code,String(r.error ?? '')+r.stderr+r.stdout.slice(0,300))
    return r.stdout+r.stderr
  }
  const cmd = (...args)=>run(cli,[...args,'--yes'])
  const fail = (...args)=>run(cli,[...args,'--yes'],'',1)
  const install = ()=>cmd('install','--root',root)
  const project = name=>mkdir(join(root,name))
  const hook = join(home,'hook.mjs')
  const event = (p,name,id='session',more={})=>JSON.stringify({hook_event_name:name,cwd:p,session_id:id,...more})
  const send = (...args)=>JSON.parse(run(hook,[],event(...args)) || 'null')
  const start = (p,id)=>send(p,'SessionStart',id)
  const stop = (p,id,active=false)=>send(p,'Stop',id,{stop_hook_active:active})
  const change = (p,id,name='Write',file='app.js')=>send(p,'PreToolUse',id,{tool_name:name,tool_input:{file_path:file,notebook_path:file}})
  const git = (p,...args)=>execFileSync('git',['-C',p,...args],{...opts,stdio:['pipe','pipe','pipe']}).trim()
  function repo(p,count=0,age=0) {
    git(p,'init','-q','-b','main')
    // Synthetic history in an isolated fixture. No user identity or signing config.
    for (let i=0; i<count; i++) {
      git(p,'add','-A')
      const tree = git(p,'write-tree')
      const parent = i ? 'parent '+git(p,'rev-parse','HEAD')+'\n' : ''
      const who = 'fixture <fixture> '+(Math.floor(Date.now()/1000)-age)+' +0000'
      const input = 'tree '+tree+'\n'+parent+'author '+who+'\ncommitter '+who+'\n\nfixture '+i+'\n'
      const oid = execFileSync('git',['-C',p,'hash-object','-w','-t','commit','--stdin'],{...opts,input}).trim()
      git(p,'update-ref','HEAD',oid)
    }
    return p
  }
  return {user,root,codex,claude,home,hook,opts,run,cmd,fail,project,install,send,start,stop,change,git,repo,event,
    inv:join(home,'existing-projects.json'),config:join(codex,'config.toml'),hooks:join(codex,'hooks.json'),chat:join(claude,'settings.json')}
}
const text = result => result.hookSpecificOutput.additionalContext
const backup = output => output.match(/Verified\. Backup (.+)/)[1]
const warned = result=>assert.match(result?.systemMessage ?? '',/withheld/i)

const symlink = (dest,alias)=>fs.symlinkSync(dest,alias,process.platform==='win32'?'junction':'dir')
function isolatedIO(f,code) {
  const url=pathToFileURL(join(import.meta.dirname,'io.mjs')).href
  f.run('--input-type=module',['-e',`import { apply, edit, locked } from ${JSON.stringify(url)}
    import assert from 'node:assert/strict'
    import fs from 'node:fs'
    ${code}`])
}
export {join,cli,exists,read,mkdir,write,rules,context,index,handoff,settings,wait,fixture,text,backup,warned,symlink,isolatedIO}
