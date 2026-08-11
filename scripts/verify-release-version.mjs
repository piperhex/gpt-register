import { verifyProjectVersion } from './release-version.mjs'

const requested = process.argv[2] || process.env.GITHUB_REF_NAME

if (!requested || requested === '-h' || requested === '--help') {
  console.log('Usage: node scripts/verify-release-version.mjs <vX.Y.Z>')
  process.exit(requested ? 0 : 1)
}

try {
  const result = verifyProjectVersion(requested)
  if (result.errors.length) {
    console.error(`Release version ${result.expected} is inconsistent:`)
    for (const error of result.errors) console.error(`  - ${error}`)
    process.exit(1)
  }
  console.log(`Release version verified: ${result.expected} (WiX ${result.expectedWix})`)
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
}
