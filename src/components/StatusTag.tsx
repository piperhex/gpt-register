import { Tag } from 'antd'

const statusColors: Record<string, string> = {
  success: 'success',
  succeeded: 'success',
  completed: 'success',
  available: 'processing',
  running: 'processing',
  queued: 'processing',
  pending: 'warning',
  retrying: 'warning',
  stopping: 'warning',
  failed: 'error',
  error: 'error',
  stopped: 'default',
  cancelled: 'default',
  disabled: 'default',
  used: 'default',
}

const statusLabels: Record<string, string> = {
  success: '成功',
  succeeded: '成功',
  completed: '已完成',
  available: '可用',
  running: '运行中',
  queued: '排队中',
  pending: '等待中',
  retrying: '重试中',
  stopping: '停止中',
  failed: '失败',
  error: '异常',
  stopped: '已停止',
  cancelled: '已取消',
  disabled: '已停用',
  used: '已使用',
}

export function StatusTag({ value, label }: { value?: string; label?: string }) {
  const normalized = String(value || 'unknown').toLowerCase()
  return <Tag color={statusColors[normalized] ?? 'default'}>{label || statusLabels[normalized] || value || '未知'}</Tag>
}
