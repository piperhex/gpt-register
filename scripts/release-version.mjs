import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const MSI_VERSION_MAJOR_MINOR_MAX = 255
const MSI_VERSION_PATCH_BUILD_MAX = 65535
const defaultProjectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')

export function parseVersion(value, label = 'version') {
  const match = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/.exec(String(value))
  if (!match) throw new Error(`Invalid ${label} "${value}". Use a semver version like v0.1.0.`)
  const core = match.slice(1, 4).map(Number)
  if (core.some((part) => !Number.isSafeInteger(part))) {
    throw new Error(`Invalid ${label} "${value}". Version parts exceed JavaScript's safe integer range.`)
  }
  return {
    major: core[0],
    minor: core[1],
    patch: core[2],
    prerelease: match[4],
    build: match[5],
  }
}

export function formatVersion(version) {
  const prerelease = version.prerelease ? `-${version.prerelease}` : ''
  const build = version.build ? `+${version.build}` : ''
  return `${version.major}.${version.minor}.${version.patch}${prerelease}${build}`
}

export function formatWixVersion(version) {
  assertVersionPart(version.major, 'major', MSI_VERSION_MAJOR_MINOR_MAX)
  assertVersionPart(version.minor, 'minor', MSI_VERSION_MAJOR_MINOR_MAX)
  assertVersionPart(version.patch, 'patch', MSI_VERSION_PATCH_BUILD_MAX)
  const parts = [version.major, version.minor, version.patch]
  if (version.prerelease) {
    const suffix = version.prerelease.split('.').at(-1)
    if (!/^\d+$/.test(suffix)) {
      throw new Error(`MSI prerelease versions need a numeric suffix, but got "${version.prerelease}".`)
    }
    const prereleaseNumber = Number(suffix)
    assertVersionPart(prereleaseNumber, 'prerelease', MSI_VERSION_PATCH_BUILD_MAX)
    parts.push(prereleaseNumber)
  }
  return parts.join('.')
}

export function readProjectVersions(projectRoot = defaultProjectRoot) {
  const paths = projectPaths(projectRoot)
  const packageJson = readJson(paths.packageJson)
  const tauriConfig = readJson(paths.tauriConfig)
  const cargoManifest = readFileSync(paths.cargoManifest, 'utf8')
  const cargoLock = readFileSync(paths.cargoLock, 'utf8')
  return {
    packageJson: packageJson.version,
    tauriConfig: tauriConfig.version,
    wix: tauriConfig.bundle?.windows?.wix?.version,
    cargoManifest: cargoManifestVersion(cargoManifest),
    cargoLock: cargoLockVersion(cargoLock),
  }
}

export function verifyProjectVersion(expectedVersion, projectRoot = defaultProjectRoot) {
  const parsed = parseVersion(expectedVersion, 'release version')
  const expected = formatVersion(parsed)
  const expectedWix = formatWixVersion(parsed)
  const versions = readProjectVersions(projectRoot)
  const errors = []
  for (const [source, actual] of Object.entries(versions)) {
    const wanted = source === 'wix' ? expectedWix : expected
    if (actual !== wanted) errors.push(`${source}: expected ${wanted}, found ${actual ?? '<missing>'}`)
  }
  return { errors, expected, expectedWix, versions }
}

export function syncProjectVersion(version, projectRoot = defaultProjectRoot) {
  const parsed = typeof version === 'string' ? parseVersion(version) : version
  const versionText = formatVersion(parsed)
  const wixVersion = formatWixVersion(parsed)
  const paths = projectPaths(projectRoot)

  const packageJson = readJson(paths.packageJson)
  packageJson.version = versionText

  const tauriConfig = readJson(paths.tauriConfig)
  tauriConfig.version = versionText
  tauriConfig.bundle ??= {}
  tauriConfig.bundle.windows ??= {}
  tauriConfig.bundle.windows.wix ??= {}
  tauriConfig.bundle.windows.wix.version = wixVersion

  const cargoManifest = readFileSync(paths.cargoManifest, 'utf8')
  const cargoLock = readFileSync(paths.cargoLock, 'utf8')
  const updatedCargoManifest = replaceCargoManifestVersion(cargoManifest, versionText)
  const updatedCargoLock = replaceCargoLockVersion(cargoLock, versionText)

  // Parse and validate every source before writing so a malformed Cargo file
  // cannot leave only part of the project on the new version.
  writeJson(paths.packageJson, packageJson)
  writeJson(paths.tauriConfig, tauriConfig)
  writeFileSync(paths.cargoManifest, updatedCargoManifest)
  writeFileSync(paths.cargoLock, updatedCargoLock)

  return versionText
}

function projectPaths(projectRoot) {
  const paths = {
    packageJson: join(projectRoot, 'package.json'),
    tauriConfig: join(projectRoot, 'src-tauri', 'tauri.conf.json'),
    cargoManifest: join(projectRoot, 'src-tauri', 'Cargo.toml'),
    cargoLock: join(projectRoot, 'src-tauri', 'Cargo.lock'),
  }
  for (const path of Object.values(paths)) {
    if (!existsSync(path)) throw new Error(`Required version file is missing: ${path}`)
  }
  return paths
}

function cargoManifestVersion(content) {
  const packageSection = findTomlTable(content, '[package]')
  const version = /^version[ \t]*=[ \t]*"([^"]+)"[ \t]*$/m.exec(packageSection.text)?.[1]
  if (!version) throw new Error('Unable to find [package].version in src-tauri/Cargo.toml.')
  return version
}

function replaceCargoManifestVersion(content, version) {
  const packageSection = findTomlTable(content, '[package]')
  const updatedSection = packageSection.text.replace(
    /^version[ \t]*=[ \t]*"[^"]+"[ \t]*$/m,
    `version = "${version}"`,
  )
  if (updatedSection === packageSection.text) throw new Error('Unable to update src-tauri/Cargo.toml version.')
  return replaceBlock(content, packageSection, updatedSection)
}

function cargoLockVersion(content) {
  const block = cargoLockPackageBlock(content)
  const version = /^version[ \t]*=[ \t]*"([^"]+)"[ \t]*$/m.exec(block.text)?.[1]
  if (!version) throw new Error('Unable to find gpt-free-register version in src-tauri/Cargo.lock.')
  return version
}

function replaceCargoLockVersion(content, version) {
  const block = cargoLockPackageBlock(content)
  const updatedBlock = block.text.replace(
    /^version[ \t]*=[ \t]*"[^"]+"[ \t]*$/m,
    `version = "${version}"`,
  )
  if (updatedBlock === block.text) throw new Error('Unable to update src-tauri/Cargo.lock version.')
  return replaceBlock(content, block, updatedBlock)
}

function cargoLockPackageBlock(content) {
  const block = findTomlTables(content, '[[package]]')
    .find((candidate) => /^name[ \t]*=[ \t]*"gpt-free-register"[ \t]*$/m.test(candidate.text))
  if (!block) throw new Error('Unable to find gpt-free-register in src-tauri/Cargo.lock.')
  return block
}

function findTomlTable(content, header) {
  const tables = findTomlTables(content)
  const table = tables.find((candidate) => candidate.header === header)
  if (!table) throw new Error(`Unable to find ${header} TOML table.`)
  return table
}

function findTomlTables(content, expectedHeader) {
  const headerPattern = /^[ \t]*(\[(?:\[[^\]\r\n]+\]|[^\]\r\n]+)\])[ \t]*(?:#.*)?(?:\r?\n|$)/gm
  const matches = [...content.matchAll(headerPattern)]
  const tables = matches.map((match, index) => {
    const start = match.index
    const end = matches[index + 1]?.index ?? content.length
    return {
      header: match[1],
      index: start,
      text: content.slice(start, end),
    }
  })
  return expectedHeader ? tables.filter((table) => table.header === expectedHeader) : tables
}

function replaceBlock(content, block, replacement) {
  return `${content.slice(0, block.index)}${replacement}${content.slice(block.index + block.text.length)}`
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'))
}

function writeJson(path, value) {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`)
}

function assertVersionPart(value, label, max) {
  if (!Number.isInteger(value) || value < 0 || value > max) {
    throw new Error(`MSI ${label} version part must be between 0 and ${max}.`)
  }
}
