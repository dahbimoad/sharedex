#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { createInterface } from 'node:readline'
import { apply, backups, checkApprovals, codex, configFile, configuration, digest, directory, edit, home,
  inventory, json, locked, norm, object, pending, physical, read, recover, stat, storage, verifyIgnored } from './io.mjs'
import { doctor, installed, managed, ordered, plan } from './install.mjs'
import { approved, lockFile, manualRoot, reportProject, setup, targets, validateGit } from './project.mjs'

const usage = 'node cli.mjs install [--root folder ...] [--yes] | update | uninstall | init <path> | status | doctor | rollback <backup>'
const {values,positionals:[command,arg,...rest]} = parseArgs({
  options:{root:{type:'string',multiple:true},yes:{type:'boolean'}},allowPositionals:true
})
let input, lines
async function ask(prompt) {
  if (!input) {
    input = createInterface({input:process.stdin,terminal:false})
    lines = input[Symbol.asyncIterator]()
  }
  process.stdout.write(prompt)
  return (await lines.next()).value?.trim() ?? ''
}
function projectConfig() {
  const active = !!installed()
  const before = read(configFile)
  const config = before===null && !active ? {projectRoots:[],approvedProjects:[],loadFromGeneralFolders:true}
    : configuration(before,active)
  return {config,before}
}
function remains(change,changes) {
  const dir=path.dirname(change.file)
  const removed=new Set(changes.filter(c=>c.after===null).map(c=>norm(c.file)))
  if (path.basename(dir)==='.claude') {
    const local=path.join(dir,'settings.local.json')
    return !removed.has(norm(local)) && (stat(local) || changes.some(c=>c.file===local && c.after!==null))
  }
  function walk(folder) {
    return fs.readdirSync(folder,{withFileTypes:true}).some(item=>{
      const file=path.join(folder,item.name)
      if (file===change.file || removed.has(norm(file))) return false
      return !item.isDirectory() || walk(file)
    })
  }
  return walk(dir)
}
function undo(folder, preview=true) {
  directory(backups)
  const dir = physical(folder)
  if (norm(path.dirname(dir))!==norm(backups)) throw Error('Choose a local backup')
  const {scope,files} = object(read(path.join(dir,'manifest.json')),'backup')
  const global = scope === 'global'
  const project = global ? null : manualRoot(scope,projectConfig().config.projectRoots)
  if (!global && project!==scope) throw Error('Invalid project backup')
  if (project) validateGit(project)
  const allowed = global ? managed : targets.map(n=>path.join(project,n))
  if (!Array.isArray(files) || !files.length || new Set(files.map(f=>f.file)).size!==files.length)
    throw Error('Invalid backup')
  const changes = files.map(({file,before,after},i)=>{
    if (project && file===configFile) {
      const original = before===null ? null : read(path.join(dir,String(i)))
      if (digest(original)!==before) throw Error('Invalid approval backup')
      const {config,before:current} = projectConfig()
      const restore=original!==null && approved(project,object(original,configFile))
      if (restore===approved(project,config)) return null
      if (restore) config.approvedProjects.push(project)
      else config.approvedProjects=config.approvedProjects.filter(p=>norm(p)!==norm(project))
      return edit(file,current,json(config,current),(restore?'restore':'remove')+' approval for '+project)
    }
    if (!allowed.includes(file) || physical(path.dirname(file))!==path.dirname(file)) throw Error('Invalid backup destination')
    const old = read(file)
    const copy = before===null ? null : read(path.join(dir,String(i)))
    if (digest(copy)!==before) throw Error('Changed backup at '+file)
    if (old===copy) return null
    if (digest(old)!==after) throw Error('Changed destination or backup at '+file)
    if (file===configFile && copy!==null) checkApprovals(object(copy,file))
    return edit(file,old,copy,'restore from backup')
  }).filter(Boolean).reverse()
  const safe = changes.filter(change=>{
    if (!project || change.before===null || !change.file.endsWith('.gitignore') || !remains(change,changes)) return true
    if (preview) console.log('Keep '+change.file+' because private files remain.')
    return false
  })
  return {changes:global ? ordered(safe) : safe,scope}
}
const installLock = path.join(codex,'.sharedex-install.lock')
function result(backup) {
  console.log(backup ? 'Verified. Backup '+backup : 'No changes.')
}
async function main() {
  if (Number(process.versions.node.split('.')[0])<24) throw Error('Use Node 24 LTS or newer')
  if (rest.length || !!arg !== ['init','rollback'].includes(command) || (values.root && command!=='install')) throw Error(usage)
  if (command==='doctor') return doctor()
  if (command==='status') {
    if (!installed()) return console.log('Not installed')
    const config=configuration()
    reportProject(config)
    console.log('Installed in '+home+'\nRoots\n'+config.projectRoots.join('\n')+'\nApproved projects\n'+
      config.approvedProjects.join('\n')+'\nInventoried folders '+inventory().length)
    return
  }
  if (['init','install','update','uninstall','rollback'].includes(command) && stat(pending))
    locked(installLock,()=>{ if (stat(pending)) recover(managed) })
  if (command==='init') {
    fs.mkdirSync(codex,{recursive:true,mode:0o700})
    result(locked(installLock,()=>{
      const {config,before}=projectConfig()
      const project=manualRoot(arg,config.projectRoots)
      let approval=null
      if (!approved(project,config)) {
        config.approvedProjects.push(project)
        approval=edit(configFile,before,json(config,before))
      }
      return setup(project,config,approval).backup
    }))
    return
  }
  if (!['install','update','uninstall','rollback'].includes(command)) throw Error(usage)
  const requested = values.root ?? []
  if (command==='update' && installed()) reportProject(configuration())
  if (command==='install' && !requested.length && !installed()) {
    if (values.yes) throw Error('Supply --root with --yes')
    for (;;) {
      const folder = await ask('Project parent folder (blank to finish) ')
      if (!folder) break
      requested.push(folder)
    }
  }
  const {changes,scope} = command==='rollback' ? undo(arg) : {changes:plan(command,requested),scope:'global'}
  if (!changes.length && command==='uninstall' && !stat(home) && !stat(backups)) return result()
  const guards=storage('preview')
  if (!changes.length && !guards.length) return result()
  for (const file of guards) console.log('Create '+file+'\n  Ignore all contents with * and keep this protection after undo.')
  for (const {file,before,after,detail} of changes)
    console.log((after===null?'Remove ':before===null?'Create ':'Edit ')+file+'\n  '+detail)
  if (requested.length) console.log('Inventory existing folders under\n'+requested.map(physical).join('\n'))
  if (changes.length) console.log('Save verified backup under '+backups)
  if (!values.yes && !/^y(es)?$/i.test(await ask('Apply these changes? [y/N] '))) return console.log('Cancelled')
  directory(codex)
  fs.mkdirSync(codex,{recursive:true,mode:0o700})
  function commitPlan() {
    const current = command==='rollback' ? undo(arg,false).changes : plan(command,requested)
    if (JSON.stringify(current)!==JSON.stringify(changes) || JSON.stringify(storage('preview'))!==JSON.stringify(guards))
      throw Error('Plan changed. Run again.')
    return apply(changes,scope,change=>{
      if (scope==='global') return
      const name=path.relative(scope,change.file).split(path.sep).join('/')
      if (change.after!==null && targets.includes(name) && name.startsWith('.') && !name.endsWith('.gitignore'))
        verifyIgnored(validateGit(scope),[name])
      if (change.before!==null && change.file.endsWith('.gitignore') && remains(change,changes))
        throw Error('Private files changed during rollback. Run again.')
    })
  }
  const backup=locked(installLock,()=>scope==='global' ? commitPlan() : locked(lockFile(scope),commitPlan))
  if (!changes.length) return console.log('Verified framework ignore rules.')
  result(backup)
  if (['install','update'].includes(command)) console.log('Review and trust the commands in Codex /hooks.')
}
try { await main() }
catch (error) { console.error(error.message); process.exitCode=1 }
finally { input?.close() }
