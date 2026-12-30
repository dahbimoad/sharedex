import fs from 'node:fs'
import path from 'node:path'
import { ancestors, apply, bare, checkApprovals, claude, codex, directory, edit, git, inside, json, locked,
  norm, object, physical, privateTree, read, repo, repositories, stat, user, verifyIgnored } from './io.mjs'

const join = path.join
const marker = '<!-- shared-context:new-project:v1 -->'
const link = '<!-- shared-context:worktree -->'
const settings = '.claude/settings.local.json'
const index = '.context/memory/MEMORY.md'
const contextIgnore = '.context/.gitignore'
const localIgnore = '.claude/.gitignore'
const privateFiles = ['.context/HANDOFF.md',index,settings,contextIgnore,localIgnore]
export const targets = [contextIgnore,localIgnore,'AGENTS.md','CLAUDE.md',settings,index,privateFiles[0]]
export const rules = p => join(p,'AGENTS.md')
export const handoff = p => join(p,privateFiles[0])
export const marked = p => !!read(rules(p))?.includes(marker)
export const internal = name => /^(?:\.context|\.claude|\.codex|\.git|\.shared-context-setup\.lock|AGENTS\.md|CLAUDE\.md)$/i.test(name)
export const lockFile = p => join(p,'.shared-context-setup.lock')

// A Markdown example is not an active Claude import.
export function hasImport(text, expected) {
  let fence = ''
  for (const line of text.replace(/^\uFEFF/,'').split(/\r?\n/)) {
    const delimiter = line.match(/^ {0,3}(`{3,}|~{3,})/)?.[1]
    if (fence) {
      if (delimiter?.startsWith(fence) && line.trim() === delimiter) fence = ''
    } else if (delimiter) fence = delimiter
    else if (!/^(?: {4}|\t)/.test(line) && line.trim() === expected) return true
  }
  if (fence) throw Error('Close the Markdown fence in CLAUDE.md before adding an import')
  return false
}

function safeProject(p, roots) {
  checkApprovals({projectRoots:roots,approvedProjects:[p]})
  const protectedDirs = [codex,claude,process.env.SystemRoot,process.env.ProgramFiles].filter(Boolean)
  if (!stat(p)?.isDirectory() || /[\r\n]/.test(p) || p === path.dirname(p) ||
    [user,...['Desktop','Downloads','Documents'].map(n=>join(user,n))].some(d=>norm(p)===norm(d)) ||
    protectedDirs.some(d => norm(p) === norm(d) || inside(d,p))) throw Error('Choose a project directory')
}
export function validateRoot(root) {
  safeProject(root,[])
  if (ancestors(root).some(repo)) throw Error('Choose a parent folder outside Git repositories')
  return root
}
export function approved(p, config) {
  return config.approvedProjects.some(d=>norm(d)===norm(p))
}
// The fallback is the top of this search, never a reason to cross a boundary.
export function nearest(folder, fallback) {
  for (let at=folder; inside(fallback,at); at=path.dirname(at)) {
    if (repo(at) || marked(at)) return at
  }
  return fallback
}
export function locate(folder, {projectRoots:roots,approvedProjects}) {
  const dir = physical(folder)
  const base = roots.find(r => inside(r,dir))
  const explicit = approvedProjects.filter(d=>norm(d)===norm(dir) || inside(d,dir))
    .sort((a,b)=>b.length-a.length)[0]
  if (!base && !explicit) return
  const parts = path.relative(base ?? explicit,dir).split(path.sep)
  if (parts.some(internal)) return
  const fallback = explicit ?? join(base,parts[0])
  if (!stat(fallback)?.isDirectory() || norm(physical(fallback))!==norm(fallback)) return
  const project = nearest(dir,fallback)
  if (project===explicit) return marked(project) ? project : undefined
  if (!base || ancestors(base).some(repo)) return
  return project
}
export function reportProject(config) {
  const p=locate(process.cwd(),config)
  if (p && marked(p)) console.log('Current project '+p)
}
export function generalFolder(folder, config) {
  for (const dir of ancestors(physical(folder))) {
    if (approved(dir,config) || config.projectRoots.some(r=>inside(r,dir)) ||
        repo(dir) || stat(rules(dir)) || stat(join(dir,'CLAUDE.md')) || projectFile(dir)) return false
  }
  return true
}
function projectFile(p) {
  return fs.readdirSync(p).some(n => /^(package\.json|pnpm-workspace\.yaml|pubspec\.yaml|go\.(work|mod)|Cargo\.toml|pyproject\.toml)$|\.(slnx?|csproj|fsproj|vbproj)$/i.test(n))
}
export function manualRoot(input, roots) {
  const p = physical(input)
  safeProject(p,roots)
  const base = roots.find(r=>inside(r,p))
  const parents = ancestors(p).filter(d=>base ? inside(base,d) : inside(user,p) ? inside(user,d) : true)
  if (parents.some(d=>internal(path.basename(d)))) throw Error('Internal project folder')
  const limit = path.dirname(parents.at(-1))
  const boundary = nearest(p,limit)
  if (boundary!==p) {
    if (boundary!==limit && repo(boundary)) throw Error('Run init at the repository root '+boundary)
    const likely = parents.find(d=>d===boundary || projectFile(d))
    if (likely && likely !== p) throw Error('Run init at the project root '+likely)
    if (!likely && fs.readdirSync(p,{withFileTypes:true}).some(entry=>{
      const child = join(p,entry.name)
      return entry.isDirectory() && (repo(child) || stat(rules(child)) || stat(join(child,'CLAUDE.md')) || projectFile(child))
    })) throw Error('Choose one project')
  }
  return p
}
export function eligible(p) {
  if (marked(p)) return true
  if (!repo(p)) return fs.readdirSync(p).every(n=>n === path.basename(lockFile(p)))
  if (git(p,'rev-parse','--is-shallow-repository') !== 'false') return false
  const rows = git(p,'rev-list','--timestamp','--max-count=2','--all')
  return !rows || (!rows.includes('\n') && Number(rows.split(' ')[0])*1000 >= Date.now()-604800000)
}

function privateBoundary(p) {
  const local = join(p,'.claude')
  directory(local)
  if (repo(local) || bare(local)) throw Error('Nested Git repository in .claude')
  privateTree(join(p,'.context'))
}
export function validateGit(p) {
  privateBoundary(p)
  return repositories(p,['.context',settings,localIgnore],privateFiles.map(name=>path.dirname(join(p,name))))
}
function checkIgnore(context, local, checkouts=[]) {
  if (!/^\*(?:\r?\n)*$/.test(context ?? '') || !local || local.includes('\uFEFF'))
    throw Error('Expected plain UTF-8 ignore rules')
  const lines = local.split(/\r?\n/)
  for (const name of ['settings.local.json','.gitignore']) {
    const pos = lines.lastIndexOf(name)
    if (pos < 0 || lines.slice(pos+1).some(line=>line.startsWith('!'))) throw Error('Unsafe local ignore rules')
  }
  verifyIgnored(checkouts,privateFiles)
}
function pointer(dir) {
  return link+'\nRead and update shared memory at '+join(dir,'MEMORY.md')+' and its adjacent notes.\n'+
    'If you cannot write there, put lessons under To remember in .context/HANDOFF.md.\n'
}
function files(p) {
  for (const dir of ['.context','.context/memory','.claude']) directory(join(p,dir))
  return Object.fromEntries(targets.map(name=>[name,read(join(p,name))]))
}
function mainCheckout(p, config) {
  if (!repo(p)?.isFile()) return p
  if (git(p,'rev-parse','--show-superproject-working-tree'))
    throw Error('Submodules are unsupported for init.')
  const first = git(p,'worktree','list','--porcelain','-z').split('\0')[0]
  if (!first.startsWith('worktree ')) throw Error('Cannot find main worktree')
  const main = physical(first.slice(9))
  if (locate(main,config) !== main || !repo(main)?.isDirectory() || !marked(main))
    throw Error('Set up the main checkout inside the configured roots first')
  const meta = physical(git(p,'rev-parse','--absolute-git-dir'))
  if (norm(path.dirname(meta)) !== norm(join(main,'.git/worktrees')) ||
      norm(physical(read(join(meta,'gitdir')).trim())) !== norm(join(p,'.git')))
    throw Error('Unverified worktree or submodule')
  const checkouts = validateGit(main)
  const data = files(main)
  checkIgnore(data[contextIgnore],data[localIgnore],checkouts)
  if (data[index] === null || data[index].includes(link)) throw Error('Invalid main memory')
  return main
}

function template(name) {
  const text = read(join(import.meta.dirname,'templates',name))
  if (!text) throw Error('Missing template')
  return text
}
export function prepare(p, config, loading=false) {
  safeProject(p,config.projectRoots)
  if (loading && approved(p,config) && !marked(p)) throw Error('Approval lost its project marker')
  if (physical(p) !== p || (!repo(p) && !marked(p) && ancestors(p).some(repo))) throw Error('Unexpected project path')
  const checkouts = validateGit(p)
  const main = mainCheckout(p,config)
  const memory = join(main,'.context/memory')
  const old = files(p)
  const next = {...old}
  next[contextIgnore] ??= '*\n'
  next[localIgnore] ??= ''
  for (const name of ['settings.local.json','.gitignore']) {
    if (!next[localIgnore].split(/\r?\n/).includes(name)) {
      if (next[localIgnore] && !next[localIgnore].endsWith('\n')) next[localIgnore] += '\n'
      next[localIgnore] += name+'\n'
    }
  }
  const repair = next[contextIgnore]!==old[contextIgnore] || next[localIgnore]!==old[localIgnore]
  if (repair && loading && (old[index] !== null || old[privateFiles[0]] !== null))
    throw Error('Repair private ignore rules before loading notes')
  checkIgnore(next[contextIgnore],next[localIgnore],repair ? [] : checkouts)
  const options = object(old[settings] ?? '{}',settings)
  if (options.autoMemoryDirectory !== memory) next[settings] = json({...options,autoMemoryDirectory:memory},old[settings])
  if (!old['AGENTS.md']?.includes(marker))
    next['AGENTS.md'] = (old['AGENTS.md'] ? old['AGENTS.md']+'\n\n' : '') + template('AGENTS.md')
  if (!hasImport(old['CLAUDE.md'] ?? '', '@AGENTS.md'))
    next['CLAUDE.md'] = (old['CLAUDE.md'] ? old['CLAUDE.md']+'\n\n' : '')+'@AGENTS.md\n'
  if (main !== p) {
    if (old[index] !== null) {
      const previous = old[index].replaceAll('\r\n','\n')
      const dir = previous.match(/shared memory at (.+)[\\/]MEMORY\.md and its adjacent notes\./)?.[1]
      if (!dir || !path.isAbsolute(dir) || previous !== pointer(dir)) throw Error('Worktree index contains edits')
    }
    next[index] = pointer(memory)
  } else {
    if (old[index]?.includes(link)) throw Error('Copied worktree pointer. Review memory first.')
    next[index] ??= template('MEMORY.md')
  }
  next[privateFiles[0]] ??= template('HANDOFF.md')
  const changes = targets.filter(name=>old[name] !== next[name]).map(name=>edit(join(p,name),old[name],next[name]))
  return {changes,memory}
}
export function setup(p,config,approval) {
  const manual = approval !== undefined
  // Hooks already preflight before taking the project lock. Do the same for init.
  if (manual) validateGit(p)
  return locked(lockFile(p),()=>{
    const plan = prepare(p,config,!manual)
    if (approval) plan.changes.push(approval)
    if (!plan.changes.length) return plan
    const lastIgnore = plan.changes.findLast(change=>change.file.endsWith('.gitignore'))
    plan.backup = apply(plan.changes,manual ? p : null,undefined,change=>{
      if (change===lastIgnore) checkIgnore(read(join(p,contextIgnore)),read(join(p,localIgnore)),validateGit(p))
    })
    return plan
  })
}
