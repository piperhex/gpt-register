import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { formatVersion, parseVersion, syncProjectVersion, verifyProjectVersion } from './release-version.mjs'

const args = process.argv.slice(2)
const beta = args.includes('--beta')
const userArgs = args.filter((arg) => arg !== '--beta')
const requested = userArgs[0]

if (requested === '-h' || requested === '--help') {
  printHelp()
  process.exit(0)
}
if (userArgs.length > 1) fail(`Too many arguments: ${userArgs.join(' ')}`)

const currentVersion = parseVersion(readPackageVersion(), 'package.json version')
const nextVersion = requested
  ? explicitVersion(requested, beta)
  : beta
    ? nextBetaVersion(currentVersion)
    : nextReleaseVersion(currentVersion)
const versionText = formatVersion(nextVersion)
const releaseTag = `v${versionText}`

ensureGitRepository()
ensureCleanWorkingTree()
const branch = gitOutput(['branch', '--show-current'])
if (!branch) fail('Release must be run from a branch, not a detached HEAD.')
if (!gitOutput(['remote', 'get-url', 'origin'])) fail('Git remote "origin" is not configured.')
if (tagExists(releaseTag)) fail(`Tag ${releaseTag} already exists.`)

syncProjectVersion(nextVersion)
const verification = verifyProjectVersion(versionText)
if (verification.errors.length) fail(verification.errors.join('\n'))

const versionFiles = [
  'package.json',
  'src-tauri/tauri.conf.json',
  'src-tauri/Cargo.toml',
  'src-tauri/Cargo.lock',
]
if (gitOutput(['status', '--porcelain', '--', ...versionFiles])) {
  run('git', ['add', ...versionFiles])
  run('git', ['commit', '-m', `chore(release): ${releaseTag}`])
}
run('git', ['tag', '-a', releaseTag, '-m', `Release ${releaseTag}`])

console.log(`Created ${releaseTag}.`)
console.log(`Pushing ${branch} and ${releaseTag} to origin...`)
run('git', ['push', 'origin', branch])
run('git', ['push', 'origin', releaseTag])
console.log(`Pushed ${releaseTag}. GitHub Actions will build and publish the release.`)

function readPackageVersion() {
  return JSON.parse(readFileSync('package.json', 'utf8')).version
}

function explicitVersion(value, betaRelease) {
  const parsed = parseVersion(value, 'release version')
  if (betaRelease && !parsed.prerelease) return { ...parsed, prerelease: 'beta.0', build: undefined }
  return parsed
}

function nextReleaseVersion(version) {
  if (version.prerelease) return { ...version, prerelease: undefined, build: undefined }
  return { major: version.major, minor: version.minor, patch: version.patch + 1 }
}

function nextBetaVersion(version) {
  if (version.prerelease) {
    const match = /^beta\.(\d+)$/.exec(version.prerelease)
    return {
      major: version.major,
      minor: version.minor,
      patch: version.patch,
      prerelease: match ? `beta.${Number(match[1]) + 1}` : 'beta.0',
    }
  }
  return { major: version.major, minor: version.minor, patch: version.patch + 1, prerelease: 'beta.0' }
}

function ensureGitRepository() {
  if (gitOutput(['rev-parse', '--is-inside-work-tree']) !== 'true') {
    fail('This directory is not a Git repository. Initialize it and configure origin before releasing.')
  }
}

function ensureCleanWorkingTree() {
  if (gitOutput(['status', '--porcelain'])) {
    fail('Working tree is not clean. Commit or stash changes before creating a release.')
  }
}

function tagExists(tag) {
  return spawnSync('git', ['rev-parse', '--quiet', '--verify', `refs/tags/${tag}`], { stdio: 'ignore' }).status === 0
}

function gitOutput(commandArgs) {
  const result = spawnSync('git', commandArgs, { encoding: 'utf8' })
  return result.status === 0 ? result.stdout.trim() : ''
}

function run(command, commandArgs) {
  const result = spawnSync(command, commandArgs, { stdio: 'inherit' })
  if ((result.status ?? 1) !== 0) process.exit(result.status ?? 1)
}

function printHelp() {
  console.log(`Usage: pnpm run ${beta ? 'release-beta' : 'release'} -- [version-or-tag]

Creates a version commit, an annotated tag, and pushes both to origin.

Examples:
  pnpm run release
  pnpm run release -- v0.2.0
  pnpm run release-beta
  pnpm run release-beta -- v0.2.0-beta.2`)
}

function fail(message) {
  console.error(message)
  process.exit(1)
}
