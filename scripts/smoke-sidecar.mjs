import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { randomBytes } from 'node:crypto'

const projectRoot = resolve(import.meta.dirname, '..')
const targetTriple = process.env.TAURI_TARGET_TRIPLE || execFileSync('rustc', ['--print', 'host-tuple'], { encoding: 'utf8' }).trim()
const extension = targetTriple.includes('windows') ? '.exe' : ''
const executable = join(projectRoot, 'src-tauri', 'binaries', `gpt-free-register-backend-${targetTriple}${extension}`)
const scratch = mkdtempSync(join(tmpdir(), 'gpt-free-register-sidecar-'))
const dataDir = join(scratch, 'data')
const settingsFile = join(scratch, 'config', 'settings.json')
const authCode = randomBytes(24).toString('hex')

function delay(milliseconds) {
  return new Promise((resolveDelay) => setTimeout(resolveDelay, milliseconds))
}

async function reservePort() {
  const server = createServer()
  server.unref()
  await new Promise((resolveListen, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolveListen)
  })
  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : 0
  await new Promise((resolveClose, reject) => server.close((error) => error ? reject(error) : resolveClose()))
  if (!port) throw new Error('Failed to reserve a loopback port')
  return port
}

async function waitForExit(child, timeoutMs) {
  if (child.exitCode !== null) return true
  return Promise.race([
    once(child, 'exit').then(() => true),
    delay(timeoutMs).then(() => false),
  ])
}

const port = await reservePort()
const baseUrl = `http://127.0.0.1:${port}`
const child = spawn(executable, [
  '--host', '127.0.0.1',
  '--port', String(port),
  '--auth-code', authCode,
  '--data-dir', dataDir,
  '--config-file', settingsFile,
], {
  cwd: projectRoot,
  windowsHide: true,
  stdio: ['ignore', 'pipe', 'pipe'],
})

let stdout = ''
let stderr = ''
let stopped = false
let spawnError = null
child.once('error', (error) => { spawnError = error })
child.stdout.setEncoding('utf8')
child.stderr.setEncoding('utf8')
child.stdout.on('data', (chunk) => { stdout += chunk })
child.stderr.on('data', (chunk) => { stderr += chunk })

async function request(path, options = {}) {
  return fetch(`${baseUrl}${path}`, {
    ...options,
    signal: AbortSignal.timeout(5_000),
  })
}

try {
  const deadline = Date.now() + 60_000
  let summaryResponse
  while (Date.now() < deadline) {
    if (spawnError) throw spawnError
    if (child.exitCode !== null) throw new Error(`Sidecar exited early with code ${child.exitCode}`)
    try {
      summaryResponse = await request('/api/summary', { headers: { 'X-Auth-Code': authCode } })
      if (summaryResponse.ok) break
    } catch {
      // The one-file executable can take several seconds to unpack on CI.
    }
    await delay(200)
  }
  if (!summaryResponse?.ok) throw new Error('Sidecar did not become ready within 60 seconds')

  const unauthorized = await request('/api/summary')
  if (unauthorized.status !== 401) throw new Error(`Expected unauthenticated status 401, received ${unauthorized.status}`)

  const configResponse = await request('/api/config', { headers: { 'X-Auth-Code': authCode } })
  if (!configResponse.ok) throw new Error(`Config endpoint returned ${configResponse.status}`)
  const fields = await configResponse.json()
  if (!Array.isArray(fields) || fields.length !== 148) {
    throw new Error(`Expected 148 settings fields, received ${Array.isArray(fields) ? fields.length : typeof fields}`)
  }

  const document = JSON.parse(readFileSync(settingsFile, 'utf8'))
  if (document.schema_version !== 1 || Object.keys(document.values || {}).length !== 148) {
    throw new Error('First-launch settings initialization did not persist all 148 fields')
  }

  const shutdown = await request('/api/desktop/shutdown', {
    method: 'POST',
    headers: { 'X-Auth-Code': authCode },
  })
  if (!shutdown.ok) throw new Error(`Shutdown endpoint returned ${shutdown.status}`)
  stopped = await waitForExit(child, 15_000)
  if (!stopped) throw new Error('Sidecar did not exit after the authenticated shutdown request')

  console.log(`Sidecar smoke test passed for ${targetTriple}: 148 settings, auth 401, clean shutdown`)
} catch (error) {
  console.error(stdout.trim())
  console.error(stderr.trim())
  throw error
} finally {
  if (!stopped && child.exitCode === null) {
    try {
      await request('/api/desktop/shutdown', { method: 'POST', headers: { 'X-Auth-Code': authCode } })
      stopped = await waitForExit(child, 5_000)
    } catch {
      // Fall through to the process kill as a last resort.
    }
  }
  if (!stopped && child.exitCode === null) {
    child.kill()
    await waitForExit(child, 5_000)
  }
  rmSync(scratch, { recursive: true, force: true })
}
