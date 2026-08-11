import { useCallback, useRef } from 'react'

export interface JobsPageRequest {
  page: number
  pageSize: number
}

const initialRequest: JobsPageRequest = { page: 1, pageSize: 30 }

export function useJobsRefresh<TResult>(
  loadPage: (request: JobsPageRequest) => TResult,
) {
  const latestRequest = useRef(initialRequest)

  return useCallback((page = latestRequest.current.page, pageSize = latestRequest.current.pageSize) => {
    const request = { page, pageSize }
    latestRequest.current = request
    return loadPage(request)
  }, [loadPage])
}
