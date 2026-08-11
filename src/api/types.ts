export type Dictionary = Record<string, unknown>

export interface BackendInfo {
  ready: boolean
  dataDir: string
  settingsFile: string
}

export interface BackendProxyResponse<T> {
  status: number
  body: T
}

export interface BackendDownload {
  filename: string
  contentType: string
  bodyBase64: string
}

export interface Summary {
  accounts: number
  outlook_total: number
  outlook_available: number
  outlook_used: number
  outlook_failed: number
  domain_total: number
  domain_available: number
  domain_used: number
  domain_failed: number
}

export interface PagedResult<T> {
  ok?: boolean
  items: T[]
  total: number
  page: number
  page_size: number
  status_counts?: Record<string, number>
}

export interface Job extends Dictionary {
  id: number
  status: string
  display_status?: string
  email?: string
  started_at?: string
  completed_at?: string
  error_message?: string
  retryable?: boolean
  retry_label?: string
  manual_otp_required?: boolean
}

export interface Account extends Dictionary {
  id: number
  email: string
  user_name?: string
  email_source?: string
  created_at?: string
  note?: string
  archived?: boolean
  plan_type?: string
  current_plan_type?: string
  plus_trial_eligible?: boolean
  plan_check_status?: string
  codex_status?: string
  live_check_status?: string
  has_access_token?: boolean
  totp_enabled?: boolean
}

export interface EmailPoolRow extends Dictionary {
  id?: number
  email: string
  source?: string
  pool_source?: string
  status?: string
  imported_at?: string
  used_at?: string
  note?: string
}

export interface CodexCredential extends Dictionary {
  filename: string
  email?: string
  plan_type?: string
  status?: string
  archived?: boolean
  created_at?: string
  updated_at?: string
  exported?: boolean
}

export type ConfigValue = string | number | boolean | string[] | null

export interface ConfigField {
  key: string
  file: string
  type: 'str' | 'bool' | 'int' | 'float' | 'list_str_multiline'
  group: string
  label: string
  help?: string
  secret?: boolean
  storage?: string
  value: ConfigValue
}

export interface ApiMutationResult extends Dictionary {
  ok: boolean
  error?: string
  warning?: string
  note?: string
}
