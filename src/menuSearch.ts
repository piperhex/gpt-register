import type { ConfigField } from './api/types'

export function normalizeMenuSearch(value: string): string {
  return value.trim().toLocaleLowerCase()
}

export function menuTextMatches(query: string, ...values: Array<string | undefined>): boolean {
  const needle = normalizeMenuSearch(query)
  if (!needle) return true
  return values.some((value) => value?.toLocaleLowerCase().includes(needle))
}

export function getSettingsGroups(fields: ConfigField[]): string[] {
  return Array.from(new Set(fields.map((field) => field.group)))
}

export function filterSettingsGroups(fields: ConfigField[], query: string): string[] {
  const groups = getSettingsGroups(fields)
  if (!normalizeMenuSearch(query)) return groups

  return groups.filter((group) => fields.some((field) => (
    field.group === group
    && menuTextMatches(query, field.group, field.label, field.key, field.help)
  )))
}
