import { createAsyncThunk, createSlice } from '@reduxjs/toolkit'
import { apiRequest, getErrorMessage } from '../api/client'
import type {
  Account,
  CodexCredential,
  EmailPoolRow,
  Job,
  PagedResult,
  Summary,
} from '../api/types'

interface ResourceState<T> {
  items: T[]
  total: number
  page: number
  pageSize: number
  loading: boolean
  error: string | null
}

const resourceInitial = <T>(): ResourceState<T> => ({
  items: [],
  total: 0,
  page: 1,
  pageSize: 30,
  loading: false,
  error: null,
})

interface JobsState extends ResourceState<Job> {
  summary: Summary | null
  statusCounts: Record<string, number>
}

const jobsInitial: JobsState = {
  ...resourceInitial<Job>(),
  summary: null,
  statusCounts: {},
}

export const loadJobs = createAsyncThunk<
  { result: PagedResult<Job>; summary: Summary },
  { page?: number; pageSize?: number } | undefined,
  { rejectValue: string }
>('jobs/load', async (args, { rejectWithValue }) => {
  try {
    const page = args?.page ?? 1
    const pageSize = args?.pageSize ?? 30
    const [result, summary] = await Promise.all([
      apiRequest<PagedResult<Job>>(`/api/jobs?paged=1&page=${page}&page_size=${pageSize}`),
      apiRequest<Summary>('/api/summary'),
    ])
    return { result, summary }
  } catch (error) {
    return rejectWithValue(getErrorMessage(error))
  }
})

const jobsSlice = createSlice({
  name: 'jobs',
  initialState: jobsInitial,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(loadJobs.pending, (state) => {
        state.loading = true
        state.error = null
      })
      .addCase(loadJobs.fulfilled, (state, action) => {
        const { result, summary } = action.payload
        state.loading = false
        state.items = result.items
        state.total = result.total
        state.page = result.page
        state.pageSize = result.page_size
        state.statusCounts = result.status_counts ?? {}
        state.summary = summary
      })
      .addCase(loadJobs.rejected, (state, action) => {
        state.loading = false
        state.error = action.payload ?? '加载任务失败'
      })
  },
})

interface AccountQuery {
  page?: number
  pageSize?: number
  q?: string
  archived?: string
  plan?: string
  dateFrom?: string
  dateTo?: string
}

export const loadAccounts = createAsyncThunk<PagedResult<Account>, AccountQuery | undefined, { rejectValue: string }>(
  'accounts/load',
  async (query, { rejectWithValue }) => {
    try {
      const params = new URLSearchParams({
        paged: '1',
        page: String(query?.page ?? 1),
        page_size: String(query?.pageSize ?? 30),
        q: query?.q ?? '',
        archived: query?.archived ?? '0',
        plan: query?.plan ?? '',
        date_from: query?.dateFrom ?? '',
        date_to: query?.dateTo ?? '',
      })
      return await apiRequest<PagedResult<Account>>(`/api/accounts?${params}`)
    } catch (error) {
      return rejectWithValue(getErrorMessage(error))
    }
  },
)

const accountsSlice = createSlice({
  name: 'accounts',
  initialState: resourceInitial<Account>(),
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(loadAccounts.pending, (state) => {
        state.loading = true
        state.error = null
      })
      .addCase(loadAccounts.fulfilled, (state, action) => {
        state.loading = false
        state.items = action.payload.items
        state.total = action.payload.total
        state.page = action.payload.page
        state.pageSize = action.payload.page_size
      })
      .addCase(loadAccounts.rejected, (state, action) => {
        state.loading = false
        state.error = action.payload ?? '加载账号失败'
      })
  },
})

interface EmailQuery {
  page?: number
  pageSize?: number
  q?: string
  source?: string
  status?: string
}

export const loadEmailPool = createAsyncThunk<
  PagedResult<EmailPoolRow>,
  EmailQuery | undefined,
  { rejectValue: string }
>('emailPool/load', async (query, { rejectWithValue }) => {
  try {
    const params = new URLSearchParams({
      paged: '1',
      page: String(query?.page ?? 1),
      page_size: String(query?.pageSize ?? 30),
      q: query?.q ?? '',
      source: query?.source ?? 'all',
      status: query?.status ?? '',
    })
    return await apiRequest<PagedResult<EmailPoolRow>>(`/api/outlook?${params}`)
  } catch (error) {
    return rejectWithValue(getErrorMessage(error))
  }
})

const emailPoolSlice = createSlice({
  name: 'emailPool',
  initialState: resourceInitial<EmailPoolRow>(),
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(loadEmailPool.pending, (state) => {
        state.loading = true
        state.error = null
      })
      .addCase(loadEmailPool.fulfilled, (state, action) => {
        state.loading = false
        state.items = action.payload.items
        state.total = action.payload.total
        state.page = action.payload.page
        state.pageSize = action.payload.page_size
      })
      .addCase(loadEmailPool.rejected, (state, action) => {
        state.loading = false
        state.error = action.payload ?? '加载邮箱池失败'
      })
  },
})

interface CodexQuery {
  page?: number
  pageSize?: number
  q?: string
  archived?: string
  dateFrom?: string
  dateTo?: string
}

interface CodexResult {
  ok?: boolean
  accounts: CodexCredential[]
  total: number
  page: number
  page_size: number
  summary?: Record<string, number>
}

interface CodexState extends ResourceState<CodexCredential> {
  summary: Record<string, number>
}

export const loadCodex = createAsyncThunk<CodexResult, CodexQuery | undefined, { rejectValue: string }>(
  'codex/load',
  async (query, { rejectWithValue }) => {
    try {
      const params = new URLSearchParams({
        paged: '1',
        page: String(query?.page ?? 1),
        page_size: String(query?.pageSize ?? 30),
        q: query?.q ?? '',
        archived: query?.archived ?? '0',
        date_from: query?.dateFrom ?? '',
        date_to: query?.dateTo ?? '',
      })
      return await apiRequest<CodexResult>(`/api/codex?${params}`)
    } catch (error) {
      return rejectWithValue(getErrorMessage(error))
    }
  },
)

const codexInitial: CodexState = { ...resourceInitial<CodexCredential>(), summary: {} }
const codexSlice = createSlice({
  name: 'codex',
  initialState: codexInitial,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(loadCodex.pending, (state) => {
        state.loading = true
        state.error = null
      })
      .addCase(loadCodex.fulfilled, (state, action) => {
        state.loading = false
        state.items = action.payload.accounts
        state.total = action.payload.total
        state.page = action.payload.page
        state.pageSize = action.payload.page_size
        state.summary = action.payload.summary ?? {}
      })
      .addCase(loadCodex.rejected, (state, action) => {
        state.loading = false
        state.error = action.payload ?? '加载 Codex 凭证失败'
      })
  },
})

export const resourceReducers = {
  jobs: jobsSlice.reducer,
  accounts: accountsSlice.reducer,
  emailPool: emailPoolSlice.reducer,
  codex: codexSlice.reducer,
}
