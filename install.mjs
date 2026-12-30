import fs from 'node:fs'
import path from 'node:path'
import { isDeepStrictEqual as equal } from 'node:util'
import { spawnSync } from 'node:child_process'
import { checkApprovals, claude, codex, configFile, directory, edit, home, inside, inventory, inventoryFile,
  json, key, norm, object, physical, read, stat, storage, configuration, configHash, verifyPayload } from './io.mjs'
import { hasImport, reportProject, validateRoot } from './project.mjs'

const join = path.join
const receipt = join(home,'install.json')
const agents = join(codex,'AGENTS.md')
const instructions = join(claude,'CLAUDE.md')
const toml = join(codex,'config.toml')
const clients = [join(codex,'hooks.json'),join(claude,'settings.json')]
const runtime = ['io.mjs','hook.mjs','project.mjs','templates/AGENTS.md','templates/HANDOFF.md','templates/MEMORY.md']
export const managed = [agents,instructions,toml,...clients,configFile,inventoryFile,receipt,...runtime.map(n=>join(home,n))]
const events = ['SessionStart','PreToolUse','Stop']
const globalRules = [
  '## Shared project context',
  'Use AGENTS.md for project rules. In projects marked for shared context, check the local handoff',
  'and memory index at startup. Verify notes against the current project. Open only relevant linked notes.',
  'Respect privacy warnings. Keep secrets and personal information out of project files.',
  'Save lasting project decisions in shared memory and update the handoff after substantive work.',
  "Never copy the user's global rules into project files. Keep personal rules here.",
  'Hooks handle new projects. If unavailable, finish any generator first, then run the Sharedex CLI',
  'with init . at the new project root. Skip questions, read-only work, one-off files and older projects.'
].join('\n')
const slash = s => s.split(path.sep).join('/')
const importLine = '@'+slash(agents).replaceAll(' ','\\ ')
const hook = slash(join(home,'hook.mjs'))
const fallback = 'project_doc_fallback_filenames = ["CLAUDE.md"]'
const legacy = /context-hook\.mjs|new-project\.ps1/i
const legacyError = 'Private context hooks detected. Installation beside them is unsupported. No migration or changes.'
function entry(event,isClaude) {
  const command = isClaude ? {command:'node',args:[hook]} : {command:'node "'+hook+'"'}
  const handler = {type:'command',...command}
  if (!isClaude && event !== 'Stop') handler.additionalContextLimit = 16000
  const group = {hooks:[handler]}
  if (event==='PreToolUse') group.matcher = isClaude ? 'Write|Edit|NotebookEdit' : '^apply_patch$'
  return group
}
export function installed() {
  for (const dir of [codex,claude,home,join(home,'templates')]) directory(dir)
  const text = read(receipt)
  if (text === null) return null
  const data = object(text,receipt)
  if (data.version !== 1 || data.claude !== claude || data.codex !== codex) throw Error('Wrong install version or client homes')
  return data
}
function scan(bases) {
  const found = []
  for (const base of bases) {
    for (const child of fs.readdirSync(base,{withFileTypes:true})) {
      if (child.isDirectory() || child.isSymbolicLink()) found.push(join(base,child.name))
    }
  }
  return found.sort()
}

function hooks(file, text, owned, uninstall, fresh) {
  const doc = object(text ?? '{}',file)
  if (legacy.test(JSON.stringify(doc.hooks ?? {}))) throw Error(legacyError)
  if (doc.hooks === undefined) doc.hooks = {}
  if (!doc.hooks || typeof doc.hooks !== 'object' || Array.isArray(doc.hooks)) throw Error('Invalid hooks in '+file)
  const changed = {}
  for (const event of events) {
    const group = doc.hooks[event] ?? []
    if (!Array.isArray(group) || doc.hooks[event] === null) throw Error('Expected array for '+event)
    const wanted = entry(event,file === clients[1])
    // Match the exact client invocation. Options such as timeout can be edited.
    const expected = wanted.hooks[0]
    const ours = h => h?.type===expected.type && h.command===expected.command && equal(h.args,expected.args)
    const matches = group.filter(g=>Array.isArray(g?.hooks) && g.hooks.some(ours))
    if (fresh && matches.length) throw Error('Unowned shared hook in '+file)
    if (uninstall ? !matches.length : matches.length===1 && equal(matches[0],wanted)) continue
    const kept = []
    const removed = []
    for (const g of group) {
      if (!matches.includes(g)) { kept.push(g); continue }
      for (const h of g.hooks.filter(ours)) {
        // Never echo arbitrary command strings, environment or credentials.
        removed.push({script:hook,fields:Object.keys(h),timeout:typeof h.timeout==='number'?h.timeout:undefined})
      }
      const others = g.hooks.filter(h=>!ours(h))
      if (others.length) kept.push({...g,hooks:others})
    }
    if (!uninstall) kept.push(wanted)
    if (kept.length || owned.empty.includes(event)) doc.hooks[event]=kept
    else delete doc.hooks[event]
    changed[event] = {remove:removed,add:uninstall ? undefined : wanted}
  }
  if (uninstall && !Object.keys(doc.hooks).length && !owned.container) delete doc.hooks
  const after = !Object.keys(changed).length ? text : uninstall && owned.created && !Object.keys(doc).length ? null : json(doc,text)
  return {after,detail:'Hook changes (JSON indentation may change)\n'+json(changed)}
}

function block(text, body, info, uninstall, config=false) {
  const start = config ? '# sharedex begin' : '<!-- sharedex begin -->'
  const end = config ? '# sharedex end' : '<!-- sharedex end -->'
  const original = text ?? ''
  const nl = original.includes('\r\n') ? '\r\n' : '\n'
  const addition = [start,...body.split('\n'),end,''].join(nl)
  if (original.includes(start) || original.includes(end)) {
    const at = original.indexOf(start)
    const last = original.indexOf(end)
    const chunk = original.slice(at,last+end.length+nl.length)
    if (!info.hash || key(chunk) !== info.hash || original.lastIndexOf(start)!==at || original.lastIndexOf(end)!==last)
      throw Error('Changed or unowned managed block. Review before continuing.')
    if (!uninstall) {
      info.hash = key(addition)
      return original.replace(chunk,()=>addition)
    }
    const prefix = original.slice(0,at)
    const left = info.prefix && prefix.endsWith(info.prefix) ? prefix.slice(0,-info.prefix.length) : prefix
    const right = original.slice(at+chunk.length)
    const separator = !config && left && right && !left.endsWith('\n') && !/^\r?\n/.test(right) ? nl : ''
    const rest = left+separator+right
    return info.created && !rest ? null : rest
  }
  if (uninstall) return text
  if (config) {
    if (/project_doc_fallback_filenames|\\[uUx]/.test(original)) {
      if (/^\uFEFF?[ \t]*project_doc_fallback_filenames\s*=\s*\[\s*["']CLAUDE\.md["']\s*,?\s*\][ \t]*(?:#.*)?$/m.test(original.split(/^\s*\[/m)[0])) return text
      console.warn('Warning: config.toml unchanged. Review project_doc_fallback_filenames manually.')
      return text
    }
    if (/^[ \t]*[^#\s][^=\n]*=[ \t]*(?:#.*)?$|^\s*\[[^\]\n]*$/m.test(original)) throw Error('Review invalid config.toml')
  } else if (body === importLine && hasImport(original,body)) return text
  info.hash = key(addition)
  if (config) return original.replace(/^(\uFEFF?)/,(_,bom)=>bom+addition)
  info.prefix = original ? nl+nl : ''
  return original+info.prefix+addition
}

export function plan(mode, requested) {
  const previous = installed()
  const uninstall = mode === 'uninstall'
  if (!previous && uninstall) return []
  if (!previous && mode==='update') throw Error('Run install first')
  if (!uninstall && (stat(join(codex,'context/context-hook.mjs')) || stat(join(codex,'context/new-project.ps1'))))
    throw Error(legacyError)
  if (/["$\x60%\r\n]/.test(hook) || /[\r\n]/.test(claude)) throw Error('Unsupported characters in client path')
  const data = previous ?? {version:1,codex,claude,owned:{},hashes:{}}
  const changes = []
  function put(file, before, after, detail) {
    if (before !== after) changes.push(edit(file,before,after,detail))
  }
  function payload(name, content) {
    const file = join(home,name)
    const old = read(file)
    if (old !== null && key(old)!==data.hashes[name]) throw Error('Unowned or modified file at '+file)
    if (!uninstall) data.hashes[name] = key(content)
    put(file,old,uninstall ? null : content,'framework file')
  }
  for (const file of clients) {
    const old = read(file)
    const prior = object(old ?? '{}',file).hooks
    const info = data.owned[file] ??= {created:old===null,container:!!prior,empty:events.filter(e=>prior?.[e]?.length===0)}
    const {after,detail} = hooks(file,old,info,uninstall,!previous)
    put(file,old,after,detail)
  }
  for (const [file,body] of [[agents,globalRules],[instructions,importLine],[toml,fallback]]) {
    const old = read(file)
    if (!uninstall && file===toml && /context-hook\.mjs|new-project\.ps1/i.test(old)) throw Error(legacyError)
    const info = data.owned[file] ??= {created:old===null}
    put(file,old,block(old,body,info,uninstall,file===toml),uninstall ? 'remove managed block' : body)
  }
  for (const name of runtime) {
    const source = uninstall ? null : read(join(import.meta.dirname,name))
    if (!uninstall && source === null) throw Error('Missing runtime file '+name)
    payload(name,source)
  }
  const oldConfig = read(configFile)
  // Removing an old conflicting setup needs only the recorded roots, never its approvals.
  if (uninstall && oldConfig!==null) verifyPayload(configFile,oldConfig)
  const config = uninstall || oldConfig===null ? {projectRoots:[],approvedProjects:[],loadFromGeneralFolders:true}
    : configuration(oldConfig,!!previous)
  const bases = config.projectRoots
  const added = []
  if (!uninstall) {
    for (const base of [...bases,...requested.map(physical)]) {
      if (norm(physical(base))!==norm(base)) throw Error('Project root moved')
      validateRoot(base)
      if (bases.some(r=>norm(r)===norm(base))) continue
      if (bases.some(r=>inside(r,base) || inside(base,r))) throw Error('Overlapping roots')
      bases.push(base)
      added.push(base)
    }
    if (!bases.length) throw Error('Supply at least one --root folder')
    checkApprovals(config)
  }
  if (previous && oldConfig===null && !uninstall) throw Error('Missing framework configuration')
  const nextConfig = uninstall ? null : json(config,oldConfig)
  if (!uninstall) data.hashes['config.json'] = configHash(nextConfig)
  put(configFile,oldConfig,nextConfig,'project roots, approvals and first-edit preference')
  const current = read(inventoryFile)
  const list = current === null || uninstall ? [] : inventory(current)
  const additions = uninstall ? [] : scan(current === null ? bases : added)
  payload('existing-projects.json',current !== null && !added.length ? current : json([...list,...additions]))
  put(receipt,read(receipt),uninstall ? null : json(data),'install record')
  return ordered(changes)
}

// Also order rollbacks of older manifests. Disconnect clients before removing dependencies.
export function ordered(changes) {
  const removing=changes.some(c=>c.file===receipt && c.after===null)
  const rank=file=>inside(home,file) ? 0 : file===agents ? 1 : clients.includes(file) ? 3 : 2
  return changes.sort((a,b)=>(removing ? -1 : 1)*(rank(a.file)-rank(b.file)))
}

export function doctor() {
  let ok = true
  function check(label,fn) {
    try { if (!fn()) throw Error(); console.log('OK  '+label) }
    catch { console.log('FAIL  '+label); ok=false }
  }
  check('Git on PATH',()=>spawnSync('git',['--version'],{windowsHide:true,timeout:4500}).status===0)
  console.log('GUI apps must also have node and Git on PATH. Their PATH may differ from this terminal.')
  check('install and runtime files',()=>{
    const data = installed()
    return data && runtime.every(n=>key(read(join(home,n)))===data.hashes[n])
  })
  for (const file of clients) check('hooks in '+file,()=>{
    const doc = object(read(file),file)
    return events.every(e=>doc.hooks[e].some(g=>equal(g,entry(e,file===clients[1]))))
  })
  check('Claude import resolves to global rules',()=>hasImport(read(instructions),importLine) &&
    read(agents).replaceAll('\r\n','\n').includes(globalRules))
  check('strict inventory',()=>inventory())
  check('private framework folders',()=>storage())
  check('project roots exist',()=>{
    const config=configuration()
    reportProject(config)
    return config.projectRoots.every(r=>physical(r)===r && validateRoot(r))
  })
  console.log('Codex trust requires manual review. Check /hooks for pending or disabled commands.')
  if (!ok) process.exitCode = 1
}
