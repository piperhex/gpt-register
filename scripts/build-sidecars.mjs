import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const targetTriple = process.env.TAURI_TARGET_TRIPLE || execFileSync('rustc', ['--print', 'host-tuple'], { encoding: 'utf8' }).trim()
const extension = process.platform === 'win32' ? '.exe' : ''
const dataSeparator = process.platform === 'win32' ? ';' : ':'
const binariesDir = join(projectRoot, 'src-tauri', 'binaries')
const stageDir = join(projectRoot, 'build', 'sidecar-stage', targetTriple)
const workDir = join(projectRoot, 'build', 'pyinstaller', targetTriple)
const specDir = join(projectRoot, 'build', 'pyinstaller', 'spec')
const backendDir = join(projectRoot, 'backend')
const isolatedRuntimeDir = join(workDir, 'runtime-data')

function findPython() {
  if (process.env.GPT_FREE_REGISTER_PYTHON) return process.env.GPT_FREE_REGISTER_PYTHON
  const local = process.platform === 'win32'
    ? join(projectRoot, '.venv', 'Scripts', 'python.exe')
    : join(projectRoot, '.venv', 'bin', 'python3')
  if (existsSync(local)) return local
  return process.platform === 'win32' ? 'python' : 'python3'
}

function run(command, args, extraEnv = {}) {
  const result = spawnSync(command, args, { cwd: projectRoot, env: { ...process.env, ...extraEnv }, stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`${command} exited with code ${result.status}`)
}

mkdirSync(binariesDir, { recursive: true })
rmSync(stageDir, { recursive: true, force: true })
mkdirSync(stageDir, { recursive: true })
mkdirSync(workDir, { recursive: true })
mkdirSync(specDir, { recursive: true })
mkdirSync(isolatedRuntimeDir, { recursive: true })

const python = findPython()
run(python, ['-c', 'import PyInstaller; print(PyInstaller.__version__)'])
run(python, [
  '-m', 'PyInstaller',
  '--noconfirm',
  '--clean',
  '--onefile',
  '--console',
  '--name', 'gpt-free-register-backend',
  '--distpath', stageDir,
  '--workpath', workDir,
  '--specpath', specDir,
  '--paths', backendDir,
  '--add-data', `${join(backendDir, 'config')}${dataSeparator}config`,
  '--add-data', `${join(backendDir, 'sentinel')}${dataSeparator}sentinel`,
  '--add-data', `${join(backendDir, 'webui', 'templates')}${dataSeparator}webui/templates`,
  '--collect-all', 'curl_cffi',
  '--collect-all', 'playwright',
  '--collect-all', 'cloakbrowser',
  '--collect-all', 'selenium',
  '--hidden-import', 'Crypto.Cipher.AES',
  '--hidden-import', 'cryptography.hazmat.primitives.asymmetric.ed25519',
  '--hidden-import', 'cryptography.hazmat.primitives.ciphers.aead',
  '--hidden-import', 'flask',
  '--hidden-import', 'pyotp',
  '--exclude-module', 'tkinter',
  join(backendDir, 'web.py'),
], {
  GPT_FREE_REGISTER_DATA_DIR: isolatedRuntimeDir,
  GPT_FREE_REGISTER_CONFIG_FILE: join(isolatedRuntimeDir, 'settings.json'),
})

const stagedBackend = join(stageDir, `gpt-free-register-backend${extension}`)
if (!existsSync(stagedBackend)) throw new Error(`PyInstaller output not found: ${stagedBackend}`)
const backendTarget = join(binariesDir, `gpt-free-register-backend-${targetTriple}${extension}`)
copyFileSync(stagedBackend, backendTarget)
if (process.platform !== 'win32') chmodSync(backendTarget, 0o755)

// Sentinel uses Node's built-in vm/crypto modules. Ship the exact runtime used
// for the frontend build so GUI-launched macOS apps never depend on shell PATH.
const nodeTarget = join(binariesDir, `node-runtime-${targetTriple}${extension}`)
copyFileSync(process.execPath, nodeTarget)
if (process.platform !== 'win32') chmodSync(nodeTarget, 0o755)

console.log(`Prepared sidecars for ${targetTriple}:`)
console.log(`  ${backendTarget}`)
console.log(`  ${nodeTarget}`)
