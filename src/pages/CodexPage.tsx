import { useCallback, useEffect, useMemo, useState, type Key } from 'react'
import {
  App as AntApp,
  Alert,
  Button,
  Card,
  Drawer,
  Input,
  InputNumber,
  Select,
  Space,
  Table,
  Tabs,
  Tag,
  Tooltip,
  Typography,
} from 'antd'
import type { ColumnsType, TableRowSelection } from 'antd/es/table/interface'
import {
  CloudDownloadOutlined,
  CloudUploadOutlined,
  CopyOutlined,
  DeleteOutlined,
  FileZipOutlined,
  EyeOutlined,
  InboxOutlined,
  KeyOutlined,
  RedoOutlined,
  ReloadOutlined,
  StopOutlined,
  UndoOutlined,
} from '@ant-design/icons'
import { apiRequest, downloadRequest, getErrorMessage } from '../api/client'
import type { Account, ApiMutationResult, CodexCredential } from '../api/types'
import { PageHeader } from '../components/PageHeader'
import { StatusTag } from '../components/StatusTag'
import { useAppDispatch, useAppSelector } from '../store'
import { loadAccounts, loadCodex } from '../store/resourcesSlice'

interface CodexAccount extends Account {
  codex_agent_status?: string
  codex_agent_has_token?: boolean
  codex_agent_message?: string
  codex_agent_runtime_id?: string
  codex_agent_sub2api_url?: string
  codex_agent_sub2api_mode?: string
  codex_agent_sub2api_total?: number
  codex_error?: string
}

interface CodexRow extends CodexCredential {
  plan?: string
  account_id?: string | number
  mtime?: string
  expired?: string
  exported_count?: number
  exported_at?: string
}

interface ActionResult extends ApiMutationResult {
  message?: string
  started_count?: number
  busy_count?: number
  failed_count?: number
  skipped_count?: number
  uploaded_count?: number
  stopped_count?: number
  updated_count?: number
  deleted_count?: number
  skipped?: unknown[]
}

function countSkipped(result: ActionResult): number {
  return result.skipped_count ?? result.skipped?.length ?? 0
}

function isRunningStatus(value: unknown): boolean {
  return ['queued', 'running', 'retrying', 'stopping'].includes(String(value || '').toLowerCase())
}

export function CodexPage() {
  const dispatch = useAppDispatch()
  const { message, modal } = AntApp.useApp()
  const accounts = useAppSelector((state) => state.accounts)
  const codex = useAppSelector((state) => state.codex)

  const [accountQuery, setAccountQuery] = useState('')
  const [accountArchived, setAccountArchived] = useState('0')
  const [accountSelected, setAccountSelected] = useState<Key[]>([])
  const [workers, setWorkers] = useState(3)

  const [localQuery, setLocalQuery] = useState('')
  const [localArchived, setLocalArchived] = useState('0')
  const [localDateFrom, setLocalDateFrom] = useState('')
  const [localDateTo, setLocalDateTo] = useState('')
  const [localSelected, setLocalSelected] = useState<Key[]>([])
  const [busyAction, setBusyAction] = useState<string | null>(null)
  const [retryLogAccount, setRetryLogAccount] = useState<CodexAccount | null>(null)
  const [retryLog, setRetryLog] = useState('')

  const accountItems = accounts.items as CodexAccount[]
  const localItems = codex.items as CodexRow[]
  const selectedAccountIds = useMemo(
    () => accountSelected.map((key) => Number(key)).filter((value) => Number.isFinite(value)),
    [accountSelected],
  )
  const selectedFilenames = useMemo(() => localSelected.map(String), [localSelected])
  const hasActiveAccountTasks = accountItems.some(
    (item) => isRunningStatus(item.codex_agent_status) || isRunningStatus(item.codex_status),
  )
  const actionBusy = busyAction !== null

  const refreshAccounts = useCallback(
    (page = accounts.page, pageSize = accounts.pageSize) =>
      dispatch(loadAccounts({ page, pageSize, q: accountQuery, archived: accountArchived })),
    [accountArchived, accountQuery, accounts.page, accounts.pageSize, dispatch],
  )

  const refreshCodex = useCallback(
    (page = codex.page, pageSize = codex.pageSize) =>
      dispatch(loadCodex({ page, pageSize, q: localQuery, archived: localArchived, dateFrom: localDateFrom, dateTo: localDateTo })),
    [codex.page, codex.pageSize, dispatch, localArchived, localDateFrom, localDateTo, localQuery],
  )

  useEffect(() => {
    void dispatch(loadAccounts({ page: 1, pageSize: 30 }))
    void dispatch(loadCodex({ page: 1, pageSize: 30 }))
  }, [dispatch])

  useEffect(() => {
    if (!hasActiveAccountTasks) return
    const timer = window.setInterval(() => void refreshAccounts(), 4_000)
    return () => window.clearInterval(timer)
  }, [hasActiveAccountTasks, refreshAccounts])

  const postAction = async (
    key: string,
    path: string,
    body: unknown,
    success: string | ((result: ActionResult) => string),
    after?: () => unknown | Promise<unknown>,
  ) => {
    setBusyAction(key)
    try {
      const result = await apiRequest<ActionResult>(path, { method: 'POST', body })
      if (result.ok === false) throw new Error(result.error || '操作失败')
      message.success(typeof success === 'function' ? success(result) : success)
      if (after) await after()
    } catch (error) {
      message.error(getErrorMessage(error))
    } finally {
      setBusyAction(null)
    }
  }

  const runDownload = async (
    key: string,
    path: string,
    success: string,
    body?: unknown,
    after?: () => unknown | Promise<unknown>,
  ) => {
    setBusyAction(key)
    try {
      if (body === undefined) await downloadRequest(path)
      else await downloadRequest(path, { method: 'POST', body })
      message.success(success)
      if (after) await after()
    } catch (error) {
      message.error(getErrorMessage(error))
    } finally {
      setBusyAction(null)
    }
  }

  const copyAgentToken = async (account: CodexAccount) => {
    const key = `agent-copy-${account.id}`
    setBusyAction(key)
    try {
      const result = await apiRequest<{ value?: string }>(
        `/api/accounts/${account.id}/secret?field=codex_agent_token`,
      )
      if (!result.value) {
        message.warning('该账号没有可复制的 Agent Token')
        return
      }
      await navigator.clipboard.writeText(result.value)
      message.success('Agent Token 已复制')
    } catch (error) {
      message.error(getErrorMessage(error))
    } finally {
      setBusyAction(null)
    }
  }

  const showRetryLog = async (account: CodexAccount) => {
    setRetryLogAccount(account)
    setRetryLog('正在读取日志…')
    try {
      const result = await apiRequest<{ log?: string; running?: boolean }>(`/api/codex/retry-log?email=${encodeURIComponent(account.email)}`)
      setRetryLog(result.log || (result.running ? 'Codex 补跑正在启动…' : '暂无补跑日志'))
    } catch (error) {
      setRetryLog(getErrorMessage(error))
    }
  }

  const generateAgent = (account: CodexAccount) =>
    postAction(
      `agent-generate-${account.id}`,
      '/api/accounts/codex-agent',
      { account_id: account.id, verify_task: true },
      'Agent Token 生成任务已入队',
      refreshAccounts,
    )

  const generateSelectedAgents = () => {
    if (!selectedAccountIds.length) {
      message.warning('请先选择账号')
      return
    }
    modal.confirm({
      title: `批量生成 ${selectedAccountIds.length} 个 Agent Token？`,
      content: '缺少 access_token 或正在生成的账号会由后端自动跳过。',
      okText: '开始生成',
      onOk: () =>
        postAction(
          'agent-generate-bulk',
          '/api/accounts/codex-agent-bulk',
          { account_ids: selectedAccountIds, verify_task: true },
          (result) => {
            const skipped = countSkipped(result) + (result.busy_count ?? 0) + (result.failed_count ?? 0)
            return `已入队 ${result.started_count ?? 0} 个${skipped ? `，跳过或失败 ${skipped} 个` : ''}`
          },
          refreshAccounts,
        ),
    })
  }

  const uploadSelectedAgents = () => {
    if (!selectedAccountIds.length) {
      message.warning('请先选择账号')
      return
    }
    modal.confirm({
      title: `上传选中的 Agent Token 到 sub2api？`,
      content: '尚未生成 Agent Token 的账号会自动跳过。请先在设置中完成 sub2api 配置。',
      okText: '确认上传',
      onOk: () =>
        postAction(
          'agent-upload-bulk',
          '/api/accounts/codex-agent/upload-sub2-bulk',
          { account_ids: selectedAccountIds },
          (result) => {
            const skipped = countSkipped(result) + (result.failed_count ?? 0)
            return `已上传 ${result.uploaded_count ?? 0} 个${skipped ? `，跳过或失败 ${skipped} 个` : ''}`
          },
          refreshAccounts,
        ),
    })
  }

  const downloadSelectedAgents = () => {
    if (!selectedAccountIds.length) {
      message.warning('请先选择账号')
      return
    }
    modal.confirm({
      title: `下载选中的 Agent Token？`,
      content: '已生成的凭证会打包为 ZIP，失败详情会写入 manifest.json。',
      okText: '下载 ZIP',
      onOk: () =>
        runDownload(
          'agent-download-bulk',
          '/api/accounts/codex-agent/download-bulk',
          'Agent Token ZIP 已下载',
          { account_ids: selectedAccountIds },
        ),
    })
  }

  const downloadSelectedAccountCpa = () => {
    if (!selectedAccountIds.length) {
      message.warning('请先选择账号')
      return
    }
    modal.confirm({
      title: `从 CPA 下载 ${selectedAccountIds.length} 个账号的凭证？`,
      content: '系统会按邮箱匹配 CPA auth-files 并生成 ZIP；未匹配项会记录在 manifest.json。',
      okText: '下载 CPA ZIP',
      onOk: () =>
        runDownload(
          'account-cpa-download-bulk',
          '/api/accounts/download-cpa-bulk',
          'CPA 凭证 ZIP 已下载',
          { account_ids: selectedAccountIds },
          refreshCodex,
        ),
    })
  }

  const retrySelectedCodex = () => {
    if (!selectedAccountIds.length) {
      message.warning('请先选择账号')
      return
    }
    modal.confirm({
      title: `批量补跑 ${selectedAccountIds.length} 个账号的 Codex 授权？`,
      content: `并发线程数：${workers}。此操作可能消耗邮箱 OTP 和接码短信；补跑中或已废号的账号会跳过。`,
      okText: '开始补跑',
      onOk: () =>
        postAction(
          'codex-retry-bulk',
          '/api/codex/retry-bulk',
          { account_ids: selectedAccountIds, workers },
          (result) => {
            const skipped = countSkipped(result)
            return result.message || `已开始 ${result.started_count ?? 0} 个${skipped ? `，跳过 ${skipped} 个` : ''}`
          },
          refreshAccounts,
        ),
    })
  }

  const stopSelectedCodex = () => {
    if (!selectedAccountIds.length) {
      message.warning('请先选择账号')
      return
    }
    modal.confirm({
      title: '停止选中账号的 Codex 补跑？',
      content: '只有正在补跑的账号会收到停止信号，其他账号会自动跳过。',
      okButtonProps: { danger: true },
      okText: '停止补跑',
      onOk: () =>
        postAction(
          'codex-stop-bulk',
          '/api/codex/stop-bulk',
          { account_ids: selectedAccountIds },
          (result) => {
            const skipped = countSkipped(result)
            return `已停止 ${result.stopped_count ?? 0} 个${skipped ? `，跳过 ${skipped} 个` : ''}`
          },
          refreshAccounts,
        ),
    })
  }

  const downloadSelectedLocal = () => {
    if (!selectedFilenames.length) {
      message.warning('请先选择凭证')
      return
    }
    modal.confirm({
      title: `备份 ${selectedFilenames.length} 个本地凭证？`,
      content: '下载结果是一个聚合 JSON，仅适合备份或迁移，不能直接放入 CPA auth-dir。',
      okText: '下载聚合 JSON',
      onOk: () =>
        runDownload(
          'local-download-bulk',
          '/api/codex/download-bulk',
          `已打包下载 ${selectedFilenames.length} 个本地凭证`,
          { filenames: selectedFilenames },
          async () => {
            setLocalSelected([])
            await refreshCodex()
          },
        ),
    })
  }

  const downloadSelectedLocalCpa = () => {
    if (!selectedFilenames.length) {
      message.warning('请先选择凭证')
      return
    }
    modal.confirm({
      title: `从 CPA 下载 ${selectedFilenames.length} 个真实凭证？`,
      content: '结果会打包成 ZIP，每个 JSON 可直接用于 CPA；匹配失败详情位于 manifest.json。',
      okText: '下载 CPA ZIP',
      onOk: () =>
        runDownload(
          'local-cpa-download-bulk',
          '/api/codex/download-bulk-from-cpa',
          'CPA 凭证 ZIP 已下载',
          { filenames: selectedFilenames },
          async () => {
            setLocalSelected([])
            await refreshCodex()
          },
        ),
    })
  }

  const archiveSelectedLocal = (value: boolean) => {
    if (!selectedFilenames.length) {
      message.warning('请先选择凭证')
      return
    }
    modal.confirm({
      title: `${value ? '归档' : '恢复'}选中的 ${selectedFilenames.length} 个凭证？`,
      okText: value ? '归档' : '恢复',
      onOk: () =>
        postAction(
          `local-archive-bulk-${value}`,
          '/api/codex/archive-bulk',
          { filenames: selectedFilenames, archived: value },
          (result) => `${value ? '已归档' : '已恢复'} ${result.updated_count ?? 0} 个凭证`,
          async () => {
            setLocalSelected([])
            await refreshCodex(1)
          },
        ),
    })
  }

  const deleteSelectedLocal = () => {
    if (!selectedFilenames.length) {
      message.warning('请先选择凭证')
      return
    }
    modal.confirm({
      title: `删除选中的 ${selectedFilenames.length} 个凭证？`,
      content: '这会删除本地 JSON 文件并清理导出标记，操作不可撤销。',
      okButtonProps: { danger: true },
      okText: '删除',
      onOk: () =>
        postAction(
          'local-delete-bulk',
          '/api/codex/delete-bulk',
          { filenames: selectedFilenames },
          (result) => {
            const skipped = countSkipped(result)
            return `已删除 ${result.deleted_count ?? 0} 个${skipped ? `，跳过 ${skipped} 个` : ''}`
          },
          async () => {
            setLocalSelected([])
            await refreshCodex(1)
          },
        ),
    })
  }

  const accountColumns: ColumnsType<CodexAccount> = [
    { title: 'ID', dataIndex: 'id', width: 72 },
    {
      title: '账号',
      dataIndex: 'email',
      width: 270,
      render: (value, row) => (
        <div className="primary-cell">
          <Typography.Text copyable={{ text: String(value || '') }}>{String(value || '未知邮箱')}</Typography.Text>
          <span>{row.user_name || row.email_source || '—'}</span>
        </div>
      ),
    },
    {
      title: '套餐',
      key: 'plan',
      width: 120,
      render: (_, row) => {
        const value = row.current_plan_type || row.plan_type || '未知'
        return <Tag color={String(value).toLowerCase().includes('plus') ? 'gold' : 'default'}>{value}</Tag>
      },
    },
    {
      title: 'Codex OAuth',
      dataIndex: 'codex_status',
      width: 125,
      render: (value, row) => (
        <Tooltip title={row.codex_error || undefined}>
          <span>{value ? <StatusTag value={String(value)} /> : <Tag>未运行</Tag>}</span>
        </Tooltip>
      ),
    },
    {
      title: 'Agent Token',
      key: 'agent_status',
      width: 150,
      render: (_, row) => {
        const status = row.codex_agent_status || (row.codex_agent_has_token ? 'success' : '')
        return (
          <Tooltip title={row.codex_agent_message || undefined}>
            <Space size={4}>
              {status ? <StatusTag value={status} /> : <Tag>未生成</Tag>}
              {row.codex_agent_has_token ? <Tag color="cyan">已保存</Tag> : null}
            </Space>
          </Tooltip>
        )
      },
    },
    {
      title: 'sub2api',
      key: 'sub2api',
      width: 120,
      render: (_, row) =>
        row.codex_agent_sub2api_url ? (
          <Tooltip title={row.codex_agent_sub2api_url}>
            <Tag color="green">已同步</Tag>
          </Tooltip>
        ) : (
          <Tag>未同步</Tag>
        ),
    },
    {
      title: '说明',
      key: 'message',
      width: 240,
      ellipsis: true,
      render: (_, row) => row.codex_agent_message || row.codex_error || row.codex_agent_runtime_id || '—',
    },
    {
      title: '操作',
      key: 'actions',
      fixed: 'right',
      width: 336,
      render: (_, row) => {
        const agentReady = Boolean(row.codex_agent_has_token || row.codex_agent_status === 'success')
        const generating = isRunningStatus(row.codex_agent_status)
        const retrying = String(row.codex_status || '').toLowerCase() === 'retrying'
        const generateKey = `agent-generate-${row.id}`
        const uploadKey = `agent-upload-${row.id}`
        const copyKey = `agent-copy-${row.id}`
        const downloadKey = `agent-download-${row.id}`
        const cpaKey = `account-cpa-download-${row.id}`
        const retryKey = `codex-retry-${row.id}`
        const stopKey = `codex-stop-${row.id}`
        return (
          <Space size={1}>
            <Tooltip title={agentReady ? '重新生成 Agent Token' : '生成 Agent Token'}>
              <Button
                type="text"
                icon={<KeyOutlined />}
                loading={busyAction === generateKey}
                disabled={!row.has_access_token || generating || Boolean(busyAction && busyAction !== generateKey)}
                onClick={() =>
                  modal.confirm({
                    title: `为 ${row.email} 生成 Agent Token？`,
                    content: '会调用 auth.openai.com 注册 agent_identity，并保存到本地账号记录。',
                    okText: '开始生成',
                    onOk: () => generateAgent(row),
                  })
                }
              />
            </Tooltip>
            <Tooltip title="上传 Agent Token 到 sub2api">
              <Button
                type="text"
                icon={<CloudUploadOutlined />}
                loading={busyAction === uploadKey}
                disabled={!agentReady || Boolean(busyAction && busyAction !== uploadKey)}
                onClick={() =>
                  modal.confirm({
                    title: `上传 ${row.email} 的 Agent Token？`,
                    content: '请确认已在设置中完成 sub2api 配置。',
                    okText: '确认上传',
                    onOk: () =>
                      postAction(
                        uploadKey,
                        `/api/accounts/${row.id}/codex-agent/upload-sub2`,
                        {},
                        'Agent Token 已上传到 sub2api',
                        refreshAccounts,
                      ),
                  })
                }
              />
            </Tooltip>
            <Tooltip title="复制 Agent Token">
              <Button
                type="text"
                icon={<CopyOutlined />}
                loading={busyAction === copyKey}
                disabled={!agentReady || Boolean(busyAction && busyAction !== copyKey)}
                onClick={() => void copyAgentToken(row)}
              />
            </Tooltip>
            <Tooltip title="下载 Agent Token JSON">
              <Button
                type="text"
                icon={<CloudDownloadOutlined />}
                loading={busyAction === downloadKey}
                disabled={!agentReady || Boolean(busyAction && busyAction !== downloadKey)}
                onClick={() =>
                  void runDownload(
                    downloadKey,
                    `/api/accounts/${row.id}/codex-agent/download`,
                    'Agent Token 已下载',
                  )
                }
              />
            </Tooltip>
            <Tooltip title="从 CPA 下载凭证 ZIP">
              <Button
                type="text"
                icon={<FileZipOutlined />}
                loading={busyAction === cpaKey}
                disabled={Boolean(busyAction && busyAction !== cpaKey)}
                onClick={() =>
                  void runDownload(
                    cpaKey,
                    '/api/accounts/download-cpa-bulk',
                    'CPA 凭证 ZIP 已下载',
                    { account_ids: [row.id] },
                    refreshCodex,
                  )
                }
              />
            </Tooltip>
            {retrying ? (
              <Tooltip title="停止 Codex 补跑">
                <Button
                  type="text"
                  danger
                  icon={<StopOutlined />}
                  loading={busyAction === stopKey}
                  disabled={Boolean(busyAction && busyAction !== stopKey)}
                  onClick={() =>
                    modal.confirm({
                      title: `停止 ${row.email} 的 Codex 补跑？`,
                      okButtonProps: { danger: true },
                      onOk: () =>
                        postAction(stopKey, '/api/codex/stop', { email: row.email }, '已发送停止信号', refreshAccounts),
                    })
                  }
                />
              </Tooltip>
            ) : (
              <Tooltip title="补跑 Codex OAuth">
                <Button
                  type="text"
                  icon={<RedoOutlined />}
                  loading={busyAction === retryKey}
                  disabled={row.codex_status === 'deactivated' || Boolean(busyAction && busyAction !== retryKey)}
                  onClick={() =>
                    modal.confirm({
                      title: `补跑 ${row.email} 的 Codex OAuth？`,
                      content: '此操作可能消耗邮箱 OTP 和接码短信。',
                      onOk: () =>
                        postAction(retryKey, '/api/codex/retry', { email: row.email }, 'Codex 补跑已开始', refreshAccounts),
                    })
                  }
                />
              </Tooltip>
            )}
            {row.codex_status ? (
              <Tooltip title="查看 Codex 补跑日志">
                <Button type="text" icon={<EyeOutlined />} onClick={() => void showRetryLog(row)} />
              </Tooltip>
            ) : null}
          </Space>
        )
      },
    },
  ]

  const localColumns: ColumnsType<CodexRow> = [
    {
      title: '账号',
      dataIndex: 'email',
      width: 280,
      render: (value, row) => (
        <div className="primary-cell">
          <Typography.Text>{String(value || '未知邮箱')}</Typography.Text>
          <span>{row.filename}</span>
        </div>
      ),
    },
    {
      title: '套餐',
      key: 'plan',
      width: 110,
      render: (_, row) => {
        const value = row.plan || row.plan_type || 'unknown'
        return <Tag color={String(value).toLowerCase().includes('plus') ? 'gold' : 'default'}>{value}</Tag>
      },
    },
    { title: 'Account ID', dataIndex: 'account_id', width: 180, ellipsis: true, render: (value) => value || '—' },
    {
      title: '导出',
      key: 'exported',
      width: 110,
      render: (_, row) => {
        const count = row.exported_count ?? (row.exported ? 1 : 0)
        return (
          <Tooltip title={row.exported_at ? `最近导出：${row.exported_at}` : undefined}>
            {count > 0 ? <Tag color="green">已导出 {count} 次</Tag> : <Tag>未导出</Tag>}
          </Tooltip>
        )
      },
    },
    { title: '修改时间', key: 'mtime', width: 180, render: (_, row) => row.mtime || row.updated_at || row.created_at || '—' },
    { title: '过期时间', dataIndex: 'expired', width: 180, render: (value) => value || '—' },
    {
      title: '操作',
      key: 'actions',
      fixed: 'right',
      width: 280,
      render: (_, row) => {
        const localKey = `local-download-${row.filename}`
        const cpaKey = `local-cpa-download-${row.filename}`
        const resetKey = `local-reset-${row.filename}`
        const archiveKey = `local-archive-${row.filename}`
        const retryKey = `local-retry-${row.filename}`
        const deleteKey = `local-delete-${row.filename}`
        const exported = (row.exported_count ?? (row.exported ? 1 : 0)) > 0
        return (
          <Space size={1}>
            <Tooltip title="下载本地 JSON">
              <Button
                type="text"
                icon={<CloudDownloadOutlined />}
                loading={busyAction === localKey}
                disabled={Boolean(busyAction && busyAction !== localKey)}
                onClick={() =>
                  void runDownload(
                    localKey,
                    `/api/codex/download/${encodeURIComponent(row.filename)}`,
                    '本地凭证已下载并标记为已导出',
                    undefined,
                    refreshCodex,
                  )
                }
              />
            </Tooltip>
            <Tooltip title="从 CPA 下载真实 JSON">
              <Button
                type="text"
                icon={<FileZipOutlined />}
                loading={busyAction === cpaKey}
                disabled={Boolean(busyAction && busyAction !== cpaKey)}
                onClick={() =>
                  void runDownload(
                    cpaKey,
                    `/api/codex/download-from-cpa/${encodeURIComponent(row.filename)}`,
                    '已从 CPA 下载凭证',
                    undefined,
                    refreshCodex,
                  )
                }
              />
            </Tooltip>
            {exported ? (
              <Tooltip title="重置为未导出">
                <Button
                  type="text"
                  icon={<UndoOutlined />}
                  loading={busyAction === resetKey}
                  disabled={Boolean(busyAction && busyAction !== resetKey)}
                  onClick={() =>
                    modal.confirm({
                      title: `重置 ${row.filename} 的导出标记？`,
                      onOk: () =>
                        postAction(resetKey, '/api/codex/reset-export', { filename: row.filename }, '导出标记已重置', refreshCodex),
                    })
                  }
                />
              </Tooltip>
            ) : null}
            {row.email ? (
              <Tooltip title="补跑 Codex OAuth">
                <Button
                  type="text"
                  icon={<RedoOutlined />}
                  loading={busyAction === retryKey}
                  disabled={Boolean(busyAction && busyAction !== retryKey)}
                  onClick={() =>
                    modal.confirm({
                      title: `补跑 ${row.email} 的 Codex OAuth？`,
                      content: '此操作可能消耗邮箱 OTP 和接码短信。',
                      onOk: () =>
                        postAction(retryKey, '/api/codex/retry', { email: row.email }, 'Codex 补跑已开始', refreshAccounts),
                    })
                  }
                />
              </Tooltip>
            ) : null}
            <Tooltip title={row.archived ? '恢复凭证' : '归档凭证'}>
              <Button
                type="text"
                icon={<InboxOutlined />}
                loading={busyAction === archiveKey}
                disabled={Boolean(busyAction && busyAction !== archiveKey)}
                onClick={() =>
                  void postAction(
                    archiveKey,
                    '/api/codex/archive',
                    { filename: row.filename, archived: !row.archived },
                    row.archived ? '凭证已恢复' : '凭证已归档',
                    async () => {
                      setLocalSelected((current) => current.filter((key) => key !== row.filename))
                      await refreshCodex()
                    },
                  )
                }
              />
            </Tooltip>
            <Tooltip title="删除本地凭证">
              <Button
                type="text"
                danger
                icon={<DeleteOutlined />}
                loading={busyAction === deleteKey}
                disabled={Boolean(busyAction && busyAction !== deleteKey)}
                onClick={() =>
                  modal.confirm({
                    title: `删除 ${row.filename}？`,
                    content: '这会删除本地 JSON 文件并清理导出标记，操作不可撤销。',
                    okButtonProps: { danger: true },
                    okText: '删除',
                    onOk: () =>
                      postAction(deleteKey, '/api/codex/delete', { filename: row.filename }, '凭证已删除', async () => {
                        setLocalSelected((current) => current.filter((key) => key !== row.filename))
                        await refreshCodex()
                      }),
                  })
                }
              />
            </Tooltip>
          </Space>
        )
      },
    },
  ]

  const accountRowSelection: TableRowSelection<CodexAccount> = {
    selectedRowKeys: accountSelected,
    onChange: setAccountSelected,
    preserveSelectedRowKeys: true,
  }

  const localRowSelection: TableRowSelection<CodexRow> = {
    selectedRowKeys: localSelected,
    onChange: setLocalSelected,
    preserveSelectedRowKeys: true,
  }

  const accountTab = (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <div className="stats-grid compact">
        <Card><Typography.Text type="secondary">账号总数</Typography.Text><div className="metric-value">{accounts.total}</div></Card>
        <Card><Typography.Text type="secondary">当前页 Agent Token</Typography.Text><div className="metric-value">{accountItems.filter((item) => item.codex_agent_has_token).length}</div></Card>
        <Card><Typography.Text type="secondary">当前页 Agent 任务</Typography.Text><div className="metric-value">{accountItems.filter((item) => isRunningStatus(item.codex_agent_status)).length}</div></Card>
        <Card><Typography.Text type="secondary">当前页 Codex 补跑</Typography.Text><div className="metric-value">{accountItems.filter((item) => item.codex_status === 'retrying').length}</div></Card>
      </div>

      <Card className="filter-card">
        <Space wrap>
          <Input.Search
            allowClear
            value={accountQuery}
            onChange={(event) => setAccountQuery(event.target.value)}
            onSearch={() => void refreshAccounts(1)}
            placeholder="搜索邮箱、备注或来源"
            style={{ width: 320 }}
          />
          <Select
            value={accountArchived}
            onChange={(value) => {
              setAccountArchived(value)
              setAccountSelected([])
              void dispatch(loadAccounts({ page: 1, pageSize: accounts.pageSize, q: accountQuery, archived: value }))
            }}
            style={{ width: 140 }}
            options={[
              { value: '0', label: '未归档' },
              { value: '1', label: '已归档' },
              { value: 'all', label: '全部' },
            ]}
          />
          <Typography.Text type="secondary">补跑并发</Typography.Text>
          <InputNumber min={1} max={16} value={workers} onChange={(value) => setWorkers(value ?? 1)} />
          <Button icon={<ReloadOutlined />} loading={accounts.loading} onClick={() => void refreshAccounts()}>刷新账号</Button>
        </Space>
      </Card>

      {accountSelected.length ? (
        <Card className="selection-bar">
          <Space wrap>
            <Typography.Text strong>已选择 {accountSelected.length} 个账号</Typography.Text>
            <Button icon={<KeyOutlined />} loading={busyAction === 'agent-generate-bulk'} disabled={actionBusy && busyAction !== 'agent-generate-bulk'} onClick={generateSelectedAgents}>生成 Agent</Button>
            <Button icon={<CloudUploadOutlined />} loading={busyAction === 'agent-upload-bulk'} disabled={actionBusy && busyAction !== 'agent-upload-bulk'} onClick={uploadSelectedAgents}>上传 sub2</Button>
            <Button icon={<FileZipOutlined />} loading={busyAction === 'agent-download-bulk'} disabled={actionBusy && busyAction !== 'agent-download-bulk'} onClick={downloadSelectedAgents}>Agent ZIP</Button>
            <Button icon={<CloudDownloadOutlined />} loading={busyAction === 'account-cpa-download-bulk'} disabled={actionBusy && busyAction !== 'account-cpa-download-bulk'} onClick={downloadSelectedAccountCpa}>CPA ZIP</Button>
            <Button icon={<RedoOutlined />} loading={busyAction === 'codex-retry-bulk'} disabled={actionBusy && busyAction !== 'codex-retry-bulk'} onClick={retrySelectedCodex}>批量补跑</Button>
            <Button danger icon={<StopOutlined />} loading={busyAction === 'codex-stop-bulk'} disabled={actionBusy && busyAction !== 'codex-stop-bulk'} onClick={stopSelectedCodex}>停止补跑</Button>
          </Space>
        </Card>
      ) : null}

      {accounts.error ? <Alert type="error" showIcon message={accounts.error} /> : null}
      <Card className="table-card" title="账号 Agent / Codex 能力" extra={<Typography.Text type="secondary">共 {accounts.total} 个</Typography.Text>}>
        <Table<CodexAccount>
          rowKey="id"
          rowSelection={accountRowSelection}
          columns={accountColumns}
          dataSource={accountItems}
          loading={accounts.loading}
          scroll={{ x: 1570 }}
          pagination={{
            current: accounts.page,
            pageSize: accounts.pageSize,
            total: accounts.total,
            showSizeChanger: true,
            onChange: (page, pageSize) => void refreshAccounts(page, pageSize),
          }}
        />
      </Card>
    </Space>
  )

  const localTab = (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <div className="stats-grid compact">
        <Card><Typography.Text type="secondary">本地凭证</Typography.Text><div className="metric-value">{codex.summary.total ?? codex.total}</div></Card>
        <Card><Typography.Text type="secondary">已导出</Typography.Text><div className="metric-value">{codex.summary.exported ?? 0}</div></Card>
        <Card><Typography.Text type="secondary">待导出</Typography.Text><div className="metric-value">{codex.summary.pending ?? 0}</div></Card>
        <Card><Typography.Text type="secondary">已选择</Typography.Text><div className="metric-value">{localSelected.length}</div></Card>
      </div>

      <Card className="filter-card">
        <Space wrap>
          <Input.Search
            allowClear
            value={localQuery}
            onChange={(event) => setLocalQuery(event.target.value)}
            onSearch={() => void refreshCodex(1)}
            placeholder="搜索邮箱或文件名"
            style={{ width: 340 }}
          />
          <Select
            value={localArchived}
            onChange={(value) => {
              setLocalArchived(value)
              setLocalSelected([])
              void dispatch(loadCodex({ page: 1, pageSize: codex.pageSize, q: localQuery, archived: value, dateFrom: localDateFrom, dateTo: localDateTo }))
            }}
            style={{ width: 140 }}
            options={[
              { value: '0', label: '未归档' },
              { value: '1', label: '已归档' },
              { value: 'all', label: '全部' },
            ]}
          />
          <Input type="date" aria-label="凭证日期起" value={localDateFrom} onChange={(event) => setLocalDateFrom(event.target.value)} style={{ width: 150 }} />
          <Input type="date" aria-label="凭证日期止" value={localDateTo} onChange={(event) => setLocalDateTo(event.target.value)} style={{ width: 150 }} />
          <Button icon={<ReloadOutlined />} loading={codex.loading} onClick={() => void refreshCodex()}>刷新凭证</Button>
        </Space>
      </Card>

      {localSelected.length ? (
        <Card className="selection-bar">
          <Space wrap>
            <Typography.Text strong>已选择 {localSelected.length} 个凭证</Typography.Text>
            <Button icon={<CloudDownloadOutlined />} loading={busyAction === 'local-download-bulk'} disabled={actionBusy && busyAction !== 'local-download-bulk'} onClick={downloadSelectedLocal}>备份 JSON</Button>
            <Button icon={<FileZipOutlined />} loading={busyAction === 'local-cpa-download-bulk'} disabled={actionBusy && busyAction !== 'local-cpa-download-bulk'} onClick={downloadSelectedLocalCpa}>CPA ZIP</Button>
            <Button icon={<InboxOutlined />} loading={busyAction === 'local-archive-bulk-true'} disabled={actionBusy && busyAction !== 'local-archive-bulk-true'} onClick={() => archiveSelectedLocal(true)}>归档</Button>
            <Button icon={<UndoOutlined />} loading={busyAction === 'local-archive-bulk-false'} disabled={actionBusy && busyAction !== 'local-archive-bulk-false'} onClick={() => archiveSelectedLocal(false)}>恢复</Button>
            <Button danger icon={<DeleteOutlined />} loading={busyAction === 'local-delete-bulk'} disabled={actionBusy && busyAction !== 'local-delete-bulk'} onClick={deleteSelectedLocal}>删除</Button>
          </Space>
        </Card>
      ) : null}

      {codex.error ? <Alert type="error" showIcon message={codex.error} /> : null}
      <Card className="table-card" title="本地 Codex 凭证" extra={<Typography.Text type="secondary">共 {codex.total} 个</Typography.Text>}>
        <Table<CodexRow>
          rowKey="filename"
          rowSelection={localRowSelection}
          columns={localColumns}
          dataSource={localItems}
          loading={codex.loading}
          scroll={{ x: 1300 }}
          pagination={{
            current: codex.page,
            pageSize: codex.pageSize,
            total: codex.total,
            showSizeChanger: true,
            onChange: (page, pageSize) => void refreshCodex(page, pageSize),
          }}
        />
      </Card>
    </Space>
  )

  return (
    <div className="page-shell">
      <PageHeader
        eyebrow="CODEX OPERATIONS"
        title="Codex 授权与 Agent"
        description="管理账号级 Agent Token、sub2api 同步、CPA 凭证以及本地 Codex OAuth 文件。"
        actions={
          <Button
            icon={<ReloadOutlined />}
            loading={accounts.loading || codex.loading}
            onClick={() => {
              void refreshAccounts()
              void refreshCodex()
            }}
          >
            全部刷新
          </Button>
        }
      />
      <Tabs
        defaultActiveKey="accounts"
        items={[
          { key: 'accounts', label: '账号与 Agent Token', children: accountTab },
          { key: 'local', label: '本地 Codex 凭证', children: localTab },
        ]}
      />
      <Drawer width={760} title={`Codex 补跑日志 · ${retryLogAccount?.email || ''}`} open={Boolean(retryLogAccount)} onClose={() => setRetryLogAccount(null)}>
        <pre className="log-viewer">{retryLog}</pre>
      </Drawer>
    </div>
  )
}
