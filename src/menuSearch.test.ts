import { describe, expect, it } from 'vitest'
import type { ConfigField } from './api/types'
import { filterSettingsGroups, getSettingsGroups, menuTextMatches } from './menuSearch'

const fields = [
  { key: 'ROXY_API_KEY', file: 'settings.json', type: 'str', group: 'RoxyBrowser', label: 'API Key', help: '访问密钥', value: '' },
  { key: 'BROWSER_USE_TIMEOUT', file: 'settings.json', type: 'int', group: 'Browser Use', label: '操作超时', help: 'Playwright timeout', value: 90 },
  { key: 'SMS_PROVIDER', file: 'settings.json', type: 'str', group: '邮箱 / OTP', label: '短信服务', value: 'l' },
] satisfies ConfigField[]

describe('menu search', () => {
  it('keeps setting groups unique and in backend order', () => {
    expect(getSettingsGroups([...fields, fields[0]])).toEqual(['RoxyBrowser', 'Browser Use', '邮箱 / OTP'])
  })

  it('matches setting group, field label, key and help text', () => {
    expect(filterSettingsGroups(fields, ' browser ')).toEqual(['RoxyBrowser', 'Browser Use'])
    expect(filterSettingsGroups(fields, '操作超时')).toEqual(['Browser Use'])
    expect(filterSettingsGroups(fields, 'sms_provider')).toEqual(['邮箱 / OTP'])
    expect(filterSettingsGroups(fields, 'playwright')).toEqual(['Browser Use'])
  })

  it('matches top-level menu text case-insensitively', () => {
    expect(menuTextMatches('CODEX', 'Codex 授权')).toBe(true)
    expect(menuTextMatches('不存在', 'Codex 授权')).toBe(false)
  })
})
