import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { hash, randomUUID } from 'node:crypto'

export const stat = file => fs.lstatSync(file, {throwIfNoEntry:false})
// Resolve aliases once, including a linked parent of a not-yet-created home.
const runningHook = path.basename(process.argv[1] ?? '') === 'hook.mjs'
export const codex = physical(runningHook ? path.dirname(import.meta.dirname) :
  process.env.CODEX_HOME || path.join(os.homedir(), '.codex'))
export const claude = physical(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'))
export const home = path.join(codex, 'sharedex')
export const inventoryFile = path.join(home, 'existing-projects.json')
export const configFile = path.join(home, 'config.json')
export const backups = path.join(codex, 'sharedex-backups')
export const key = s => hash('sha256', s)
export function json(data, original) {
  const text = JSON.stringify(data, null, 2) + '\n'
  const bom = original?.startsWith('\uFEFF') ? '\uFEFF' : ''
  return bom + (original?.includes('\r\n') ? text.replaceAll('\n','\r\n') : text)
}
export const norm = p => process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p)
export function inside(base, p) {
  const rel = path.relative(base, p)
  return !!rel && !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..'+path.sep)
}

export function physical(input) {
  let at = path.resolve(input)
  while (!stat(at)) {
    if (at === path.dirname(at)) throw Error('Cannot resolve path')
    at = path.dirname(at)
  }
  return path.resolve(fs.realpathSync.native(at), path.relative(at, path.resolve(input)))
}

export function directory(dir) {
  const s = stat(dir)
  if (s && !s.isDirectory()) throw Error('Unexpected directory or link at '+dir)
}
export function read(file) {
  const s = stat(file)
  if (!s) return null
  if (!s.isFile() || s.nlink !== 1) throw Error('Expected a regular file at '+file)
  try {
    const text = new TextDecoder('utf8',{fatal:true, ignoreBOM:true}).decode(fs.readFileSync(file))
    if (text.includes('\0')) throw Error()
    return text
  } catch { throw Error('Expected readable UTF-8 at '+file) }
}
export function parse(text, name) {
  try { return JSON.parse(text.replace(/^\uFEFF/, '')) }
  catch { throw Error('Missing or invalid JSON in '+name) }
}
export function object(text, name) {
  const value = parse(text, name)
  if (!value || Array.isArray(value) || typeof value !== 'object') throw Error('Expected object in '+name)
  // Avoid changing large integers or decimal literals in unrelated settings.
  return JSON.parse(text.replace(/^\uFEFF/, ''), (_, v, ctx) =>
    typeof v === 'number' && JSON.stringify(v) !== ctx.source ? JSON.rawJSON(ctx.source) : v)
}
export function paths(list) {
  if (!Array.isArray(list) || list.some(p => typeof p !== 'string' || /[\0\r\n]/.test(p) ||
      !path.isAbsolute(p) || path.resolve(p) !== p)) throw Error('Invalid absolute path list')
  return list
}
export function inventory(text = read(inventoryFile)) {
  const list = paths(parse(text, inventoryFile))
  verifyPayload(inventoryFile,text)
  return list
}
// The inventory belongs to the installed roots. Project approvals and the
// first-edit preference can change independently of that inventory.
export function configHash(text) {
  return key(json({projectRoots:paths(object(text,configFile).projectRoots)}))
}
export function checkApprovals({projectRoots,approvedProjects=[]}) {
  for (const p of approvedProjects) {
    if (projectRoots.some(root=>norm(p)===norm(root) || inside(p,root)))
      throw Error('An approved project cannot be or contain a configured root.')
  }
}
export function configuration(text=read(configFile), installed=true) {
  const data = object(text,configFile)
  paths(data.projectRoots)
  data.approvedProjects ??= []
  paths(data.approvedProjects)
  checkApprovals(data)
  data.loadFromGeneralFolders ??= true
  if (typeof data.loadFromGeneralFolders !== 'boolean') throw Error('Expected boolean loadFromGeneralFolders')
  if (installed) {
    verifyPayload(configFile,text)
    if (!data.projectRoots.length) throw Error('Missing roots')
  } else if (data.projectRoots.length) throw Error('Unowned configuration')
  return data
}
export function verifyPayload(file,text) {
  const receipt = path.join(home,'install.json')
  const data = object(read(receipt),receipt)
  const digest = file===configFile ? configHash(text) : key(text)
  if (digest!==data.hashes[path.basename(file)]) throw Error('Changed framework file at '+file)
}
export const listed = (p, list) => list.some(old => norm(old) === norm(p) || inside(old, p))

export class GitPrivacyError extends Error {}
export function gitRun(root, args, timeout=4500, input) {
  const env = {...process.env}
  for (const name of Object.keys(env)) if (/^GIT_/i.test(name)) delete env[name]
  const result = spawnSync('git',['--no-optional-locks','-c','core.fsmonitor=false','-C',root,...args],{
    cwd:import.meta.dirname, windowsHide:true, encoding:'utf8', maxBuffer:512*1024, timeout, env, input
  })
  if (result.status !== 0) throw new GitPrivacyError('Cannot verify Git state at '+root+'.')
  return result.stdout
}
export const git = (p,...args) => gitRun(p,args).replace(/\r?\n$/,'')
export const repo = p => stat(path.join(p,'.git'))
export const user = physical(os.homedir())
export function ancestors(p, throughRoot=false) {
  const all = []
  for (; p !== path.dirname(p); p = path.dirname(p)) {
    all.push(p)
    if (!throughRoot && norm(p)===norm(user)) break
  }
  if (throughRoot) all.push(p)
  return all
}
export function repositories(p, names, dirs=[]) {
  // A nested checkout does not remove entries from any enclosing index.
  const checkouts = ancestors(p,true).filter(repo)
  if (!checkouts.length) return []
  for (const dir of new Set([...checkouts,p,...dirs])) {
    if (!stat(dir)) continue
    const checkout = checkouts.includes(dir) ? dir : checkouts[0]
    if (repo(checkout).isSymbolicLink()) throw Error('Redirected Git directory')
    const top = git(dir,'rev-parse','--show-toplevel')
    if (!top || norm(physical(top))!==norm(checkout)) throw Error('Unexpected Git root for '+dir)
  }
  return checkouts.map(root=>{
    const prefix = path.relative(root,p).split(path.sep).join('/')
    const relative = name => prefix ? prefix+'/'+name : name
    const paths = names.map(name=>':(icase,literal)'+relative(name))
    const tracked = git(root,'ls-files','-z','--',...paths).split('\0')[0]
    if (tracked) throw new GitPrivacyError('Repository '+root+' tracks '+JSON.stringify(tracked)+
      '. Review it and run git rm --cached -- <file> in that repository to stop tracking it.')
    return {root,relative}
  })
}
// Tracking was checked separately. --no-index lets Git evaluate ignores across gitlinks.
export function verifyIgnored(checkouts, names) {
  for (const {root,relative} of checkouts) {
    const input = names.map(name=>'./'+relative(name)+'\0').join('')
    const ignored = gitRun(root,['check-ignore','--no-index','-z','--stdin'],undefined,input)
    if (ignored !== input) throw new GitPrivacyError('Git does not ignore private files in '+root+'.')
  }
}

export const bare = dir => stat(path.join(dir,'HEAD')) && stat(path.join(dir,'objects')) && stat(path.join(dir,'refs'))
export function privateTree(dir) {
  directory(dir)
  if (!stat(dir)) return
  if (bare(dir)) throw new GitPrivacyError('Bare repository in '+dir)
  for (const item of fs.readdirSync(dir,{withFileTypes:true})) {
    if (item.name.toLowerCase()==='.git' || item.isSymbolicLink())
      throw new GitPrivacyError('Nested repository or link in '+dir)
    if (item.isDirectory()) privateTree(path.join(dir,item.name))
  }
}

// These guards outlive installation receipts and never enter rollback manifests.
export function storage(mode='check') {
  const dirs = [backups,home]
  directory(codex)
  dirs.forEach(privateTree)
  const names = dirs.map(dir=>path.basename(dir))
  const checkouts = repositories(codex,names,dirs)
  const missing = dirs.map(dir=>path.join(dir,'.gitignore')).filter(file=>{
    const data = read(file)
    if (data===null && mode!=='check') return true
    if (!/^\*(?:\r?\n)*$/.test(data ?? ''))
      throw new GitPrivacyError('Expected a single * rule in '+file+'. Run update to restore a missing file.')
    return false
  })
  if (mode==='preview' && missing.length) return missing
  for (const file of missing) {
    fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700})
    atomic(file,'*\n')
  }
  verifyIgnored(checkouts,[
    names[0]+'/.gitignore',names[0]+'/backup/manifest.json',
    names[1]+'/.gitignore',names[1]+'/config.json',names[1]+'/state/session.json'
  ])
  return missing
}

export function locked(file, fn, timeout=15000) {
  const until = Date.now() + timeout
  const id = process.pid+':'+randomUUID()
  const candidate=file+'.'+randomUUID()
  function owner() {
    try { return stat(file)?.isFile() ? fs.readFileSync(file,'utf8') : '' }
    catch (e) { if (e.code!=='ENOENT') throw e }
  }
  // Publish a complete owner record exclusively. A killed writer cannot leave an empty lock.
  fs.writeFileSync(candidate,id,{flag:'wx',mode:0o600})
  try {
    for (;;) {
      try { fs.linkSync(candidate,file); break }
      catch (e) {
        if (e.code!=='EEXIST' || Date.now()>=until) throw Error('Setup lock unavailable at '+file)
        const old=owner()
        if (/^\d+:[a-f0-9-]{36}$/.test(old)) {
          try { process.kill(Number(old.split(':')[0]),0) }
          catch (err) {
            if (err.code==='ESRCH' && owner()===old) {
              fs.rmSync(file,{force:true})
              continue
            }
          }
        }
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,80)
      }
    }
  } finally { fs.unlinkSync(candidate) }
  try { return fn() }
  finally { if (owner()===id) fs.unlinkSync(file) }
}

function check({file, before, parent}) {
  if (physical(path.dirname(file)) !== parent || read(file) !== before)
    throw Error('Changed during operation at '+file)
}
export function edit(file, before, after, detail='') {
  return {file, before, after, detail, parent:physical(path.dirname(file))}
}
// Internal files live in already protected directories.
export function atomic(file,text) {
  const tmp=file+'.'+randomUUID()
  try {
    fs.writeFileSync(tmp,text,{flag:'wx',mode:0o600})
    fs.renameSync(tmp,file)
  } finally { if (stat(tmp)) fs.unlinkSync(tmp) }
}

// One Windows process per batch, never per session-state update. Paths are data.
const permissions = `
$ErrorActionPreference='Stop'
$job=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::ReadLine())) | ConvertFrom-Json
$sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$private="D:PAI(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;FA;;;$sid)"
function SameAccess($acl,$expected) {
  # Windows may add AI or AR when setting a DACL. Keep P and every ordered ACE.
  $flags='^D:(P?)(?:AI|AR)*'
  return ($acl.GetSecurityDescriptorSddlForm('Access') -replace $flags,'D:$1') -ceq ($expected -replace $flags,'D:$1')
}
foreach ($item in $job.files) {
  $sddl=if ($item.source) {[IO.File]::GetAccessControl($item.source).GetSecurityDescriptorSddlForm('Access')} else {$private.Replace('OICI','')}
  $acl=[IO.File]::GetAccessControl($item.tmp)
  $acl.SetSecurityDescriptorSddlForm($sddl,'Access')
  [IO.File]::SetAccessControl($item.tmp,$acl)
  if (!(SameAccess ([IO.File]::GetAccessControl($item.tmp)) $sddl)) {throw 'file permissions'}
}
foreach ($dir in $job.dirs) {
  $acl=[IO.Directory]::GetAccessControl($dir)
  if (SameAccess $acl $private) {continue}
  $acl.SetSecurityDescriptorSddlForm($private,'Access')
  [IO.Directory]::SetAccessControl($dir,$acl)
  if (!(SameAccess ([IO.Directory]::GetAccessControl($dir)) $private)) {throw 'directory permissions'}
}
`
function secure(dirs,items) {
  if (process.platform!=='win32') {
    for (const dir of dirs) fs.chmodSync(dir,0o700)
    for (const {source,tmp} of items) if (source) {
      const {mode,uid,gid}=stat(source)
      if (stat(tmp).uid!==uid || stat(tmp).gid!==gid) fs.chownSync(tmp,uid,gid)
      fs.chmodSync(tmp,mode & 0o777)
    }
    return
  }
  if (!dirs.length && !items.length) return
  const exe=path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe')
  const input=Buffer.from(JSON.stringify({dirs,files:items})).toString('base64')+'\n'
  const r=spawnSync(exe,['-NoProfile','-NonInteractive','-Command',permissions],{input,windowsHide:true,timeout:10000})
  if (r.status!==0) throw Error('Cannot preserve Windows access rules. Check file and directory permissions.')
}

export const digest = text => text === null ? null : key(text)
export const pending = path.join(backups,'pending.json')

// Only framework payload and its receipt need replay. Client edits merge against
// the live files on retry. Project setup already fills in missing files.
export function recover(allowed) {
  const data=object(read(pending),pending)
  storage()
  const changes=[]
  for (const {file,before,after} of data.files) {
    if (!allowed.includes(file) || !inside(home,file) || physical(path.dirname(file))!==path.dirname(file))
      throw Error('Invalid recovery path')
    const old=read(file)
    if (old===after) continue
    if (digest(old)!==before) throw Error('Framework file changed during recovery at '+file)
    changes.push(edit(file,old,after))
  }
  apply(changes,null)
  fs.unlinkSync(pending)
}

export function apply(changes, scope, validate = () => {}, afterWrite = () => {}) {
  changes.forEach(check)
  if (scope) storage('preview')
  const runtime=scope==='global' ? changes.filter(c=>inside(home,c.file)) : []
  const staged=new Map(), done=[], temporary=new Map()
  let backup
  const created=new Set()
  function ensure(dir) {
    for (let p=dir; !stat(p); p=path.dirname(p)) created.add(p)
    fs.mkdirSync(dir,{recursive:true,mode:0o700})
  }
  try {
    if (scope) { ensure(backups); ensure(home) }
    const permissions=[]
    for (const c of changes) {
      if (c.after===null) continue
      const {file,parent}=c
      if (c.before!==null && !(stat(file).mode & 0o222)) throw Error('Read-only file at '+file)
      ensure(parent)
      const dir=fs.mkdtempSync(path.join(parent,'.sharedex-'))
      const tmp=path.join(dir,'replacement-'+path.basename(file))
      staged.set(c,tmp)
      fs.writeFileSync(path.join(dir,'.gitignore'),'*\n',{flag:'wx',mode:0o600})
      const name=path.basename(dir)
      if (!inside(home,file)) {
        if (!temporary.has(parent)) temporary.set(parent,[])
        temporary.get(parent).push(name+'/'+path.basename(tmp))
      }
      fs.closeSync(fs.openSync(tmp,'wx',0o600))
      permissions.push({tmp,source:c.before===null ? null : file})
    }
    for (const [parent,names] of temporary)
      verifyIgnored(repositories(parent,names.map(name=>path.posix.dirname(name))),names)
    secure(scope ? [backups,home] : [],permissions)
    if (scope) storage('ensure')
    if (scope && changes.length) {
      backup=path.join(backups,Date.now()+'-'+randomUUID())
      fs.mkdirSync(backup,{mode:0o700})
      const files=changes.map(({file,before,after},i)=>{
        if (before!==null) {
          const copy=path.join(backup,String(i))
          atomic(copy,before)
          if (read(copy)!==before) throw Error('Backup verification failed')
        }
        return {file,before:digest(before),after:digest(after)}
      })
      atomic(path.join(backup,'manifest.json'),json({scope,files}))
    }
    for (const c of changes) {
      validate(c)
      if (c===runtime[0]) atomic(pending,json({files:runtime.map(({file,before,after})=>({file,before:digest(before),after}))}))
      const tmp=staged.get(c)
      if (tmp) fs.writeFileSync(tmp,c.after,{flag:'r+'})
      check(c)
      if (tmp) fs.renameSync(tmp,c.file)
      else fs.unlinkSync(c.file)
      done.unshift(edit(c.file,c.after,c.before))
      if (read(c.file)!==c.after) throw Error('Verification failed at '+c.file)
      afterWrite(c)
    }
    if (runtime.length) fs.unlinkSync(pending)
    return backup
  } catch (error) {
    if (done.length) apply(done,null)
    if (runtime.length && stat(pending)) fs.unlinkSync(pending)
    throw error
  } finally {
    for (const tmp of staged.values()) {
      if (stat(tmp)) fs.unlinkSync(tmp)
      const dir=path.dirname(tmp)
      fs.rmSync(path.join(dir,'.gitignore'),{force:true})
      fs.rmdirSync(dir)
    }
    for (const dir of [...created].sort((a,b)=>b.length-a.length))
      if (!fs.readdirSync(dir).length) fs.rmdirSync(dir)
  }
}
