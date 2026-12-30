import fs from 'node:fs'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import test from 'node:test'
import {fixture,join,write,read,backup,exists,isolatedIO} from './fixture.mjs'

test('restricted client permissions survive install and uninstall, including private backups and state',t=>{
  const f=fixture(t)
  const dir=f.opts.env.CLAUDE_CONFIG_DIR=join(f.user,"عربي & ' (local)")
  const client=join(dir,'settings.json')
  write(client,'{"local":true}')
  const win=process.platform==='win32'
  const tool=(name,...args)=>execFileSync(join(process.env.SystemRoot,'System32',name+'.exe'),args,f.opts)
  const acl=join(f.user,'permissions')
  function access(file) {
    if (!win) {
      const {mode,uid,gid}=fs.statSync(file)
      return [mode & 0o777,uid,gid].join('-')
    }
    execFileSync(join(process.env.SystemRoot,'System32/icacls.exe'),[path.basename(file),'/save',acl,'/q'],
      {...f.opts,cwd:path.dirname(file)})
    return fs.readFileSync(acl,'utf16le').split('\r\n')[1].replace(/^D:(P?)(?:AI|AR)*/,'D:$1')
  }
  if (win) {
    const sid=tool('whoami','/user','/fo','csv','/nh').match(/S-1-[0-9-]+/)[0]
    tool('icacls',client,'/inheritance:r','/grant:r','*'+sid+':F','/q')
  } else fs.chmodSync(client,0o640)
  const before=access(client)
  function check(output) {
    assert.ok(access(client)===before)
    const folder=backup(output)
    const manifest=JSON.parse(read(join(folder,'manifest.json')))
    const copy=join(folder,String(manifest.files.findIndex(entry=>entry.file===client)))
    assert.ok(exists(copy))
    const state=join(f.home,'state')
    for (const file of [copy,join(folder,'manifest.json'),...fs.readdirSync(state).map(n=>join(state,n))]) {
      if (win) assert.ok(!/;;;(?:BU|AU|WD|S-1-5-32-545|S-1-5-11)\)/.test(access(file)))
      else assert.equal(fs.statSync(file).mode & 0o077,0)
    }
  }
  const installed=f.install()
  f.change(f.project('new'))
  check(installed)
  check(f.cmd('uninstall'))
})

test('failed temporary writes leave no partial new destination',t=>{
  const f=fixture(t)
  isolatedIO(f,`
    const write=fs.writeFileSync
    fs.writeFileSync=(file,data,opts)=>{
      if (data==='complete') {
        write(file,'partial',opts)
        throw Error('full disk')
      }
      write(file,data,opts)
    }
    assert.throws(()=>apply([edit('new.json',null,'complete')],null),/full disk/)
    assert.ok(!fs.existsSync('new.json'))
  `)
})

test('Windows preserves inherited rules when the parent has no automatic flags',
  {skip:process.platform!=='win32' && 'Windows DACL flags'},t=>{
  const f=fixture(t)
  fs.mkdirSync(f.claude)
  const script=String.raw`
$ErrorActionPreference='Stop'
Add-Type -TypeDefinition 'using System.Runtime.InteropServices; public class Native { [DllImport("advapi32.dll",CharSet=CharSet.Unicode)] public static extern bool SetFileSecurity(string path,int flags,byte[] descriptor); }'
$dir=$env:CLAUDE_CONFIG_DIR
$acl=[IO.Directory]::GetAccessControl($dir)
$s=$acl.GetSecurityDescriptorSddlForm('Access') -replace '^D:(AI|AR)*','D:'
$d=[Security.AccessControl.RawSecurityDescriptor]::new($s)
$b=New-Object byte[] $d.BinaryLength
$d.GetBinaryForm($b,0)
if (![Native]::SetFileSecurity($dir,4,$b)) {throw 'fixture'}
[IO.File]::WriteAllText("$dir\settings.json",'{}')
foreach ($p in $dir,"$dir\settings.json") {if ([IO.File]::GetAccessControl($p).GetSecurityDescriptorSddlForm('Access') -notlike 'D:(*') {throw 'unexpected flags'}}
`
  execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],f.opts)
  const access=()=>{
    const acl=join(f.user,'acl')
    execFileSync('icacls.exe',[f.chat,'/save',acl,'/q'],f.opts)
    return fs.readFileSync(acl,'utf16le').split('\r\n')[1].replace(/^D:(?:AI|AR)*/,'D:')
  }
  const before=access()
  f.install()
  assert.ok(access()===before)
  f.cmd('uninstall')
  assert.ok(access()===before)
})

test('a failed access check leaves the first install retryable',
  {skip:process.platform!=='win32' && 'Windows access helper'},t=>{
  const f=fixture(t)
  const source=join(f.user,'restricted')
  fs.mkdirSync(source)
  const sid=execFileSync(join(process.env.SystemRoot,'System32/whoami.exe'),['/user','/fo','csv','/nh'],f.opts).match(/S-1-[0-9-]+/)[0]
  execFileSync('icacls.exe',[source,'/inheritance:r','/grant:r','*'+sid+':(OI)(CI)F','/q'],f.opts)
  write(join(source,'settings'),'{"existing":1}')
  fs.mkdirSync(f.claude)
  fs.renameSync(join(source,'settings'),f.chat)
  assert.match(f.fail('install','--root',f.root),/Cannot preserve Windows/)
  assert.deepEqual(fs.readdirSync(f.claude),['settings.json'])
  assert.equal(read(f.chat),'{"existing":1}')
  assert.deepEqual(fs.readdirSync(f.codex),[])
  execFileSync('icacls.exe',[f.chat,'/reset','/q'],f.opts)
  f.install()
  assert.equal(JSON.parse(read(f.chat)).existing,1)
})
