import { createAsyncThunk, createSlice } from '@reduxjs/toolkit'
import { apiRequest, getErrorMessage } from '../api/client'
import type { ApiMutationResult, ConfigField, ConfigValue } from '../api/types'

interface SettingsState {
  fields: ConfigField[]
  loading: boolean
  saving: boolean
  loaded: boolean
  error: string | null
}

const initialState: SettingsState = {
  fields: [],
  loading: false,
  saving: false,
  loaded: false,
  error: null,
}

export const loadSettings = createAsyncThunk<ConfigField[], void, { rejectValue: string }>(
  'settings/load',
  async (_, { rejectWithValue }) => {
    try {
      return await apiRequest<ConfigField[]>('/api/config')
    } catch (error) {
      return rejectWithValue(getErrorMessage(error))
    }
  },
)

export const saveSettings = createAsyncThunk<
  ApiMutationResult,
  Record<string, ConfigValue>,
  { rejectValue: string }
>('settings/save', async (updates, { rejectWithValue }) => {
  try {
    return await apiRequest<ApiMutationResult>('/api/config', { method: 'POST', body: { updates } })
  } catch (error) {
    return rejectWithValue(getErrorMessage(error))
  }
})

const settingsSlice = createSlice({
  name: 'settings',
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(loadSettings.pending, (state) => {
        state.loading = true
        state.error = null
      })
      .addCase(loadSettings.fulfilled, (state, action) => {
        state.loading = false
        state.loaded = true
        state.fields = action.payload
      })
      .addCase(loadSettings.rejected, (state, action) => {
        state.loading = false
        state.error = action.payload ?? '加载设置失败'
      })
      .addCase(saveSettings.pending, (state) => {
        state.saving = true
        state.error = null
      })
      .addCase(saveSettings.fulfilled, (state) => {
        state.saving = false
      })
      .addCase(saveSettings.rejected, (state, action) => {
        state.saving = false
        state.error = action.payload ?? '保存设置失败'
      })
  },
})

export default settingsSlice.reducer

export interface ConfigurationIssue {
  key: string
  message: string
}

export function validateConfiguration(fields: ConfigField[]): ConfigurationIssue[] {
  const values = Object.fromEntries(fields.map((field) => [field.key, field.value]))
  const text = (key: string) => String(values[key] ?? '').trim()
  const enabled = (key: string) => values[key] === true || String(values[key]).toLowerCase() === 'true'
  const issues: ConfigurationIssue[] = []
  const requireValue = (key: string, message: string) => {
    if (!text(key)) issues.push({ key, message })
  }

  const driver = text('REGISTRATION_DRIVER')
  if (driver === 'roxy') {
    requireValue('ROXY_API_TOKEN', 'Roxy 注册需要 API Key')
    if (!text('ROXY_PROFILE_ID')) {
      requireValue('ROXY_WORKSPACE_ID', '一号一环境需要 Roxy 工作区 ID')
      requireValue('ROXY_PROJECT_ID', '一号一环境需要 Roxy 项目 ID')
    }
  } else if (driver === 'browser_use') {
    requireValue('BROWSER_USE_API_KEY', 'Browser Use 注册需要 API Key')
  } else if (driver === 'skyvern') {
    requireValue('SKYVERN_API_KEY', 'Skyvern 注册需要 API Key')
  }

  if (!enabled('USE_EMAIL_SERVICE')) {
    requireValue('REGISTER_EMAIL', '手动 OTP 模式需要填写注册邮箱')
  } else {
    const sources = text('EMAIL_SOURCE').split(',').map((item) => item.trim()).filter(Boolean)
    if (!sources.length) issues.push({ key: 'EMAIL_SOURCE', message: '请至少选择一个邮箱来源' })
    if (sources.includes('gptmail')) requireValue('GPTMAIL_API_KEY', 'GPTMail 来源需要 API Key')
    if (sources.includes('mailnest')) requireValue('MAIL_NEST_API_KEY', 'MailNest 来源需要 API Key')
    if (sources.includes('cloudmail')) {
      requireValue('CLOUDMAIL_API_BASE', 'CloudMail 来源需要 API 地址')
      requireValue('CLOUDMAIL_AUTH_TOKEN', 'CloudMail 来源需要 Token')
    }
    if (sources.includes('cloudflare_domain')) {
      requireValue('EMAIL_DOMAIN', '域名邮箱来源需要收信域名')
      requireValue('QQ_EMAIL', '域名邮箱来源需要 QQ 邮箱')
      requireValue('QQ_IMAP_PASSWORD', '域名邮箱来源需要 QQ IMAP 授权码')
    }
  }
  return issues
}
