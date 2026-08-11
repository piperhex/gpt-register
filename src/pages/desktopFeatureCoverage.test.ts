/// <reference types="node" />

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

function pageSource(filename: string): string {
  return readFileSync(new URL(filename, import.meta.url), 'utf8')
}

describe('desktop feature routing', () => {
  it('keeps every migrated business workflow reachable from React', () => {
    const jobs = pageSource('./JobsPage.tsx')
    const accounts = pageSource('./AccountsPage.tsx')
    const extract = pageSource('./ExtractLinksPage.tsx')
    const codex = pageSource('./CodexPage.tsx')
    const email = pageSource('./EmailPoolPage.tsx')
    const app = pageSource('../App.tsx')

    for (const route of [
      '/api/jobs/${action}-bulk',
      '/api/accounts/secret-bulk',
      '/api/accounts/note-bulk',
      '/api/accounts/check-plan-bulk',
      '/api/accounts/check-live-bulk',
      '/api/accounts/archive-bulk',
      '/api/accounts/delete-bulk',
      '/api/accounts/live-check-log',
    ]) expect(`${jobs}\n${accounts}`).toContain(route)

    for (const route of [
      '/api/extract-link/cdk',
      '/api/accounts/extract-link',
      '/api/accounts/extract-link-bulk',
    ]) expect(extract).toContain(route)

    for (const route of [
      '/api/accounts/codex-agent-bulk',
      '/api/accounts/codex-agent/upload-sub2-bulk',
      '/api/accounts/codex-agent/download-bulk',
      '/api/accounts/download-cpa-bulk',
      '/api/codex/retry-bulk',
      '/api/codex/stop-bulk',
      '/api/codex/download-bulk-from-cpa',
      '/api/codex/archive-bulk',
      '/api/codex/delete-bulk',
      '/api/codex/retry-log',
    ]) expect(codex).toContain(route)

    for (const route of [
      '/api/outlook/import',
      '/api/outlook/status-bulk',
      '/api/outlook/delete-bulk',
      '/api/cloudmail/gen-token',
      '/api/cloudmail/domains',
    ]) expect(email).toContain(route)

    expect(app).toContain("key: 'extract'")
    expect(app).toContain('<ExtractLinksPage />')
  })
})
