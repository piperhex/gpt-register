// @vitest-environment jsdom

import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useJobsRefresh } from './useJobsRefresh'

describe('useJobsRefresh', () => {
  it('keeps the user-selected page for subsequent polling refreshes', () => {
    const loadPage = vi.fn()
    const { result } = renderHook(() => useJobsRefresh(loadPage))

    act(() => void result.current())
    act(() => void result.current(4, 50))
    act(() => void result.current())

    expect(loadPage.mock.calls).toEqual([
      [{ page: 1, pageSize: 30 }],
      [{ page: 4, pageSize: 50 }],
      [{ page: 4, pageSize: 50 }],
    ])
  })
})
