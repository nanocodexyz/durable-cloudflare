import * as ChildProcess from 'node:child_process'
import * as Fs from 'node:fs'

const repository = 'nanocodexyz/durable-cloudflare'
const lock = 'heads/deploy-lock'
const scripts = {"deploy": "deploy:raw", "demo": "deploy:demo:raw"}
const target = process.argv[2] ?? 'deploy'
const deploy = scripts[target as keyof typeof scripts]

function run(command: string, args: readonly string[]) {
  const result = ChildProcess.spawnSync(command, args, { encoding: 'utf8', stdio: ['inherit', 'pipe', 'inherit'] })
  if (result.stdout) process.stdout.write(result.stdout)
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} failed`)
  return result.stdout.trim()
}

if (!deploy) throw new Error(`Unknown deployment target: ${target}`)
if (!Fs.readFileSync('node_modules/nanocode-ts/package.json', 'utf8').includes('"./cloudflare/pool"'))
  throw new Error('The Python and objects scripts need nanocode-ts 73e2df9 or later')
if (run('git', ['branch', '--show-current']) !== 'master') throw new Error('Deploy from master')
if (run('git', ['status', '--porcelain'])) throw new Error('Commit and push changes before deployment')

run('git', ['fetch', 'origin', 'master'])
run('git', ['rebase', 'origin/master'])
const sha = run('git', ['rev-parse', 'HEAD'])
if (sha !== run('git', ['rev-parse', 'origin/master'])) throw new Error('Push master before deployment')

run('gh', ['api', `repos/${repository}/git/refs`, '-f', `ref=refs/${lock}`, '-f', `sha=${sha}`])
let failure: unknown
try {
  run('npm', ['run', 'build'])
  run('git', ['fetch', 'origin', 'master'])
  if (sha !== run('git', ['rev-parse', 'origin/master'])) throw new Error('Master changed during build. Restart deployment')
  if (target === 'demo') {
    run('npm', ['run', 'deploy:python:raw', '--', '--message', `${repository}@${sha}`])
    run('npm', ['run', 'deploy:objects:raw', '--', '--message', `${repository}@${sha}`])
  }
  run('npm', ['run', deploy, '--', '--message', `${repository}@${sha}`])
} catch (error) {
  failure = error
} finally {
  run('gh', ['api', '--method', 'DELETE', `repos/${repository}/git/refs/${lock}`])
}
if (failure) throw failure
