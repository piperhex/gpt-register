// @vitest-environment jsdom

import { renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { ConfigField } from '../api/types'
import { useHydrateSettingsForm } from './settingsForm'

const fields = [
  { key: 'FIRST', file: 'settings.json', type: 'str', group: 'General', label: 'First', value: 'saved' },
  { key: 'SECOND', file: 'settings.json', type: 'str', group: 'Advanced', label: 'Second', value: 'saved' },
] satisfies ConfigField[]

describe('useHydrateSettingsForm', () => {
  it('does not overwrite the form when only the active group changes', () => {
    const draft: Record<string, unknown> = {}
    const form = { setFieldsValue: vi.fn((values: Record<string, unknown>) => Object.assign(draft, values)) }
    const { rerender } = renderHook(
      ({ activeGroup, currentFields }) => {
        useHydrateSettingsForm(form, currentFields)
        return activeGroup
      },
      { initialProps: { activeGroup: 'General', currentFields: fields } },
    )

    expect(form.setFieldsValue).toHaveBeenCalledTimes(1)
    draft.FIRST = 'unsaved draft'

    rerender({ activeGroup: 'Advanced', currentFields: fields })

    expect(form.setFieldsValue).toHaveBeenCalledTimes(1)
    expect(draft.FIRST).toBe('unsaved draft')
    expect(form.setFieldsValue).toHaveBeenCalledWith({ FIRST: 'saved', SECOND: 'saved' })
  })
})
