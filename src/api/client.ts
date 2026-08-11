import { invoke } from '@tauri-apps/api/core'
import type { BackendDownload, BackendInfo, BackendProxyResponse } from './types'

interface RequestOptions {
  method?: 'GET' | 'POST'
  body?: unknown
}

export class ApiError extends Error {
  readonly status: number

  constructor(message: string, status = 0) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

function errorMessage(body: unknown, fallback: string): string {
  if (body && typeof body === 'object' && 'error' in body) {
    const value = (body as { error?: unknown }).error
    if (typeof value === 'string' && value.trim()) return value
  }
  return fallback
}

export async function startBackend(): Promise<BackendInfo> {
  if (isTauriRuntime()) return invoke<BackendInfo>('start_backend')
  return {
    ready: true,
    dataDir: '浏览器开发模式',
    settingsFile: '由 VITE_BACKEND_URL 指向的后端管理',
  }
}

export async function stopBackend(): Promise<boolean> {
  if (!isTauriRuntime()) return false
  return invoke<boolean>('stop_backend')
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method ?? 'GET'
  if (isTauriRuntime()) {
    const response = await invoke<BackendProxyResponse<T>>('backend_request', {
      request: { method, path, body: options.body ?? null },
    })
    if (response.status >= 400) {
      throw new ApiError(errorMessage(response.body, `请求失败（${response.status}）`), response.status)
    }
    return response.body
  }

  const baseUrl = String(import.meta.env.VITE_BACKEND_URL ?? 'http://127.0.0.1:5000').replace(/\/$/, '')
  const authCode = String(import.meta.env.VITE_BACKEND_AUTH_CODE ?? '')
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      Accept: 'application/json',
      ...(authCode ? { 'X-Auth-Code': authCode } : {}),
      ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  })
  const body = (await response.json()) as T
  if (!response.ok) throw new ApiError(errorMessage(body, `请求失败（${response.status}）`), response.status)
  return body
}

function decodeBase64(value: string): Uint8Array {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

export async function downloadRequest(path: string, options: RequestOptions = {}): Promise<void> {
  if (isTauriRuntime()) {
    const download = await invoke<BackendDownload>('backend_download', {
      request: { method: options.method ?? 'GET', path, body: options.body ?? null },
    })
    saveBlob(new Blob([decodeBase64(download.bodyBase64) as BlobPart], { type: download.contentType }), download.filename)
    return
  }
  const baseUrl = String(import.meta.env.VITE_BACKEND_URL ?? 'http://127.0.0.1:5000').replace(/\/$/, '')
  const authCode = String(import.meta.env.VITE_BACKEND_AUTH_CODE ?? '')
  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? 'GET',
    headers: {
      ...(authCode ? { 'X-Auth-Code': authCode } : {}),
      ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  })
  if (!response.ok) throw new ApiError(`下载失败（${response.status}）`, response.status)
  const disposition = response.headers.get('content-disposition') ?? ''
  const filename = disposition.match(/filename="?([^";]+)"?/i)?.[1] ?? 'download.bin'
  saveBlob(await response.blob(), filename)
}

function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1_000)
}

export function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error || '未知错误')
}
