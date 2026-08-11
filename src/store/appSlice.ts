import { createAsyncThunk, createSlice, type PayloadAction } from '@reduxjs/toolkit'
import { getErrorMessage, startBackend } from '../api/client'
import type { BackendInfo } from '../api/types'

export type PageKey = 'jobs' | 'accounts' | 'extract' | 'codex' | 'email' | 'settings'

interface AppState {
  bootStatus: 'idle' | 'loading' | 'ready' | 'failed'
  bootError: string | null
  backend: BackendInfo | null
  activePage: PageKey
  activeSettingsGroup: string
  backendLogs: string[]
}

const initialState: AppState = {
  bootStatus: 'idle',
  bootError: null,
  backend: null,
  activePage: 'jobs',
  activeSettingsGroup: '',
  backendLogs: [],
}

export const bootApplication = createAsyncThunk<BackendInfo, void, { rejectValue: string }>(
  'app/boot',
  async (_, { rejectWithValue }) => {
    try {
      return await startBackend()
    } catch (error) {
      return rejectWithValue(getErrorMessage(error))
    }
  },
)

const appSlice = createSlice({
  name: 'app',
  initialState,
  reducers: {
    setActivePage(state, action: PayloadAction<PageKey>) {
      state.activePage = action.payload
    },
    setActiveSettingsGroup(state, action: PayloadAction<string>) {
      state.activeSettingsGroup = action.payload
    },
    appendBackendLog(state, action: PayloadAction<string>) {
      state.backendLogs.push(action.payload)
      if (state.backendLogs.length > 300) state.backendLogs.splice(0, state.backendLogs.length - 300)
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(bootApplication.pending, (state) => {
        state.bootStatus = 'loading'
        state.bootError = null
      })
      .addCase(bootApplication.fulfilled, (state, action) => {
        state.bootStatus = 'ready'
        state.backend = action.payload
      })
      .addCase(bootApplication.rejected, (state, action) => {
        state.bootStatus = 'failed'
        state.bootError = action.payload ?? action.error.message ?? '桌面后端启动失败'
      })
  },
})

export const { setActivePage, setActiveSettingsGroup, appendBackendLog } = appSlice.actions
export default appSlice.reducer
