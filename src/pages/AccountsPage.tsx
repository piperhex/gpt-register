import { useCallback, useEffect, useState } from 'react'
import {
  App as AntApp,
  Alert,
  Button,
  Card,
  Drawer,
  Input,
  Modal,
  Select,
  Space,
  Table,
  Tag,
  Tooltip,
  Typography,
} from 'antd'
import type { ColumnsType, TableRowSelection } from 'antd/es/table/interface'
import {
  InboxOutlined,
  CheckCircleOutlined,
  CloudDownloadOutlined,
  CopyOutlined,
  DeleteOutlined,
  EditOutlined,
  EyeOutlined,
  FileTextOutlined,
  ReloadOutlined,
  SafetyOutlined,
} from '@ant-design/icons'
import { apiRequest, getErrorMessage } from '../api/client'
import type { Account, ApiMutationResult } from '../api/types'
import { PageHeader } from '../components/PageHeader'
import { StatusTag } from '../components/StatusTag'
import { useAppDispatch, useAppSelector } from '../store'
import { loadAccounts } from '../store/resourcesSlice'

export function AccountsPage() {
  const dispatch = useAppDispatch()
  const { message, modal } = AntApp.useApp()
  const accounts = useAppSelector((state) => state.accounts)
  const [query, setQuery] = useState('')
  const [archived, setArchived] = useState('0')
  const [plan, setPlan] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [selected, setSelected] = useState<React.Key[]>([])
  const [noteAccount, setNoteAccount] = useState<Account | null>(null)
  const [note, setNote] = useState('')
  const [bulkNoteOpen, setBulkNoteOpen] = useState(false)
  const [bulkNote, setBulkNote] = useState('')
  const [liveLogAccount, setLiveLogAccount] = useState<Account | null>(null)
  const [liveLog, setLiveLog] = useState('')

  const refresh = useCallback(
    (page = accounts.page, pageSize = accounts.pageSize) => dispatch(loadAccounts({ page, pageSize, q: query, archived, plan, dateFrom, dateTo })),
    [accounts.page, accounts.pageSize, archived, dateFrom, dateTo, dispatch, plan, query],
  )

  useEffect(() => {
    void dispatch(loadAccounts({ page: 1, pageSize: 30 }))
  }, [dispatch])

  const copySecret = async (account: Account, field: 'access_token' | 'copy_line') => {
    try {
      const result = await apiRequest<{ value: string }>(`/api/accounts/${account.id}/secret?field=${field}`)
      await navigator.clipboard.writeText(result.value)
      message.success(field === 'access_token' ? 'Token 已复制' : '账号整行已复制')
    } catch (error) {
      message.error(getErrorMessage(error))
    }
  }

  const singleMutation = async (path: string, body: unknown, success: string) => {
    try {
      await apiRequest<ApiMutationResult>(path, { method: 'POST', body })
      message.success(success)
      await refresh()
    } catch (error) {
      message.error(getErrorMessage(error))
    }
  }

  const bulkMutation = async (path: string, extra: Record<string, unknown>, success: string) => {
    if (!selected.length) {
      message.warning('请先选择账号')
      return
    }
    try {
      await apiRequest<ApiMutationResult>(path, { method: 'POST', body: { account_ids: selected, ...extra } })
      message.success(success)
      setSelected([])
      await refresh()
    } catch (error) {
      message.error(getErrorMessage(error))
    }
  }

  const saveNote = async () => {
    if (!noteAccount) return
    await singleMutation(`/api/accounts/${noteAccount.id}/note`, { note }, '备注已保存')
    setNoteAccount(null)
  }

  const copyBulkSecret = async (field: 'access_token' | 'copy_line') => {
    if (!selected.length) {
      message.warning('请先选择账号')
      return
    }
    try {
      const result = await apiRequest<{ values?: Array<{ value?: string }>; count?: number }>('/api/accounts/secret-bulk', {
        method: 'POST',
        body: { account_ids: selected, field },
      })
      const values = (result.values ?? []).map((item) => String(item.value ?? '')).filter(Boolean)
      if (!values.length) {
        message.warning('所选账号没有可复制的内容')
        return
      }
      await navigator.clipboard.writeText(values.join('\n'))
      message.success(`已复制 ${values.length} 条${field === 'access_token' ? ' Token' : '账号记录'}`)
    } catch (error) {
      message.error(getErrorMessage(error))
    }
  }

  const copySelectedEmails = async () => {
    const selectedSet = new Set(selected.map(Number))
    const emails = accounts.items.filter((account) => selectedSet.has(account.id)).map((account) => account.email).filter(Boolean)
    if (!emails.length) {
      message.warning('当前页没有可复制的所选邮箱')
      return
    }
    try {
      await navigator.clipboard.writeText(emails.join('\n'))
      message.success(`已复制 ${emails.length} 个邮箱`)
    } catch (error) {
      message.error(getErrorMessage(error))
    }
  }

  const downloadSelectedLines = async () => {
    if (!selected.length) {
      message.warning('请先选择账号')
      return
    }
    try {
      const result = await apiRequest<{ values?: Array<{ value?: string }> }>('/api/accounts/secret-bulk', {
        method: 'POST',
        body: { account_ids: selected, field: 'copy_line' },
      })
      const lines = (result.values ?? []).map((item) => String(item.value ?? '')).filter(Boolean)
      if (!lines.length) {
        message.warning('所选账号没有可下载的账号记录')
        return
      }
      const url = URL.createObjectURL(new Blob([`${lines.join('\n')}\n`], { type: 'text/plain;charset=utf-8' }))
      const link = document.createElement('a')
      link.href = url
      link.download = `accounts-${new Date().toISOString().replace(/[:.]/g, '-')}.txt`
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1_000)
      message.success(`已生成 ${lines.length} 条账号记录`)
    } catch (error) {
      message.error(getErrorMessage(error))
    }
  }

  const saveBulkNote = async () => {
    await bulkMutation('/api/accounts/note-bulk', { note: bulkNote }, '所选账号备注已更新')
    setBulkNoteOpen(false)
    setBulkNote('')
  }

  const showLiveLog = async (account: Account) => {
    setLiveLogAccount(account)
    setLiveLog('正在读取日志…')
    try {
      const result = await apiRequest<{ log?: string; running?: boolean }>(`/api/accounts/live-check-log?email=${encodeURIComponent(account.email)}`)
      setLiveLog(result.log || (result.running ? '查活任务正在启动…' : '暂无查活日志'))
    } catch (error) {
      setLiveLog(getErrorMessage(error))
    }
  }

  const columns: ColumnsType<Account> = [
    { title: 'ID', dataIndex: 'id', width: 72 },
    {
      title: '账号',
      dataIndex: 'email',
      width: 260,
      render: (value, row) => (
        <div className="primary-cell">
          <Typography.Text copyable={{ text: String(value) }}>{String(value)}</Typography.Text>
          <span>{row.user_name || row.email_source || '—'}</span>
        </div>
      ),
    },
    {
      title: '套餐',
      key: 'plan',
      width: 150,
      render: (_, row) => {
        const value = row.current_plan_type || row.plan_type || '未查询'
        return <Space size={4}><Tag color={String(value).toLowerCase().includes('plus') ? 'gold' : 'default'}>{value}</Tag>{row.plus_trial_eligible ? <Tag color="green">可试用</Tag> : null}</Space>
      },
    },
    { title: '套餐查询', dataIndex: 'plan_check_status', width: 120, render: (value) => value ? <StatusTag value={String(value)} /> : '—' },
    { title: '查活', dataIndex: 'live_check_status', width: 110, render: (value) => value ? <StatusTag value={String(value)} /> : '—' },
    { title: 'Codex', dataIndex: 'codex_status', width: 110, render: (value) => value ? <StatusTag value={String(value)} /> : '—' },
    { title: '2FA', dataIndex: 'totp_enabled', width: 80, render: (value) => value ? <Tag color="green">已启用</Tag> : <Tag>未启用</Tag> },
    { title: '备注', dataIndex: 'note', ellipsis: true, render: (value) => value || '—' },
    { title: '创建时间', dataIndex: 'created_at', width: 174, render: (value) => value || '—' },
    {
      title: '操作',
      key: 'actions',
      fixed: 'right',
      width: 300,
      render: (_, row) => (
        <Space size={1}>
          <Tooltip title="复制 Token"><Button type="text" icon={<CopyOutlined />} disabled={!row.has_access_token} onClick={() => void copySecret(row, 'access_token')} /></Tooltip>
          <Tooltip title="复制账号整行"><Button type="text" icon={<FileTextOutlined />} onClick={() => void copySecret(row, 'copy_line')} /></Tooltip>
          <Tooltip title="查询套餐"><Button type="text" icon={<SafetyOutlined />} disabled={!row.has_access_token} onClick={() => void singleMutation('/api/accounts/check-plan', { account_id: row.id }, '套餐查询已入队')} /></Tooltip>
          {row.live_check_status ? <Tooltip title="查看查活日志"><Button type="text" icon={<EyeOutlined />} onClick={() => void showLiveLog(row)} /></Tooltip> : null}
          <Tooltip title="编辑备注"><Button type="text" icon={<EditOutlined />} onClick={() => { setNoteAccount(row); setNote(row.note || '') }} /></Tooltip>
          <Tooltip title={row.archived ? '取消归档' : '归档'}><Button type="text" icon={<InboxOutlined />} onClick={() => void singleMutation(`/api/accounts/${row.id}/archive`, { archived: !row.archived }, row.archived ? '已取消归档' : '已归档')} /></Tooltip>
          <Tooltip title="删除"><Button type="text" danger icon={<DeleteOutlined />} onClick={() => modal.confirm({ title: `删除 ${row.email}？`, content: '此操作会删除本地账号记录。', okButtonProps: { danger: true }, onOk: () => singleMutation(`/api/accounts/${row.id}/delete`, {}, '账号已删除') })} /></Tooltip>
        </Space>
      ),
    },
  ]

  const rowSelection: TableRowSelection<Account> = {
    selectedRowKeys: selected,
    onChange: setSelected,
    preserveSelectedRowKeys: true,
  }

  return (
    <div className="page-shell">
      <PageHeader
        eyebrow="ACCOUNT VAULT"
        title="账号"
        description="管理已注册账号、按需读取敏感凭据，并执行套餐与存活检查。"
        actions={<Button icon={<ReloadOutlined />} loading={accounts.loading} onClick={() => void refresh()}>刷新</Button>}
      />

      <Card className="filter-card">
        <Space wrap>
          <Input.Search allowClear placeholder="搜索邮箱、备注或来源" value={query} onChange={(event) => setQuery(event.target.value)} onSearch={() => void refresh(1)} style={{ width: 320 }} />
          <Select value={plan} onChange={(value) => { setPlan(value); void dispatch(loadAccounts({ page: 1, pageSize: accounts.pageSize, q: query, archived, plan: value, dateFrom, dateTo })) }} style={{ width: 150 }} options={[{ label: '全部套餐', value: '' }, { label: 'Plus / Pro', value: 'plus' }, { label: 'Free', value: 'free' }, { label: '未查询', value: 'unknown' }]} />
          <Select value={archived} onChange={(value) => { setArchived(value); void dispatch(loadAccounts({ page: 1, pageSize: accounts.pageSize, q: query, archived: value, plan, dateFrom, dateTo })) }} style={{ width: 130 }} options={[{ label: '未归档', value: '0' }, { label: '已归档', value: '1' }, { label: '全部', value: 'all' }]} />
          <Input type="date" aria-label="注册日期起" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} style={{ width: 150 }} />
          <Input type="date" aria-label="注册日期止" value={dateTo} onChange={(event) => setDateTo(event.target.value)} style={{ width: 150 }} />
        </Space>
      </Card>

      {selected.length ? (
        <Card className="selection-bar">
          <Space wrap>
            <Typography.Text strong>已选择 {selected.length} 个账号</Typography.Text>
            <Button icon={<CopyOutlined />} onClick={() => void copyBulkSecret('access_token')}>复制 Token</Button>
            <Button icon={<FileTextOutlined />} onClick={() => void copyBulkSecret('copy_line')}>复制整行</Button>
            <Button icon={<CopyOutlined />} onClick={() => void copySelectedEmails()}>复制邮箱</Button>
            <Button icon={<CloudDownloadOutlined />} onClick={() => void downloadSelectedLines()}>下载 TXT</Button>
            <Button icon={<SafetyOutlined />} onClick={() => void bulkMutation('/api/accounts/check-plan-bulk', {}, '套餐查询已批量入队')}>查套餐</Button>
            <Button icon={<CheckCircleOutlined />} onClick={() => void bulkMutation('/api/accounts/check-live-bulk', {}, '查活任务已批量入队')}>查活</Button>
            <Button icon={<EditOutlined />} onClick={() => setBulkNoteOpen(true)}>备注</Button>
            <Button icon={<InboxOutlined />} onClick={() => void bulkMutation('/api/accounts/archive-bulk', { archived: true }, '所选账号已归档')}>归档</Button>
            <Button onClick={() => void bulkMutation('/api/accounts/archive-bulk', { archived: false }, '所选账号已取消归档')}>取消归档</Button>
            <Button danger icon={<DeleteOutlined />} onClick={() => modal.confirm({ title: `删除所选 ${selected.length} 个账号？`, okButtonProps: { danger: true }, onOk: () => bulkMutation('/api/accounts/delete-bulk', {}, '所选账号已删除') })}>删除</Button>
          </Space>
        </Card>
      ) : null}

      {accounts.error ? <Alert type="error" showIcon message={accounts.error} /> : null}
      <Card className="table-card" title="账号列表" extra={<Typography.Text type="secondary">共 {accounts.total} 个</Typography.Text>}>
        <Table<Account>
          rowKey="id"
          rowSelection={rowSelection}
          columns={columns}
          dataSource={accounts.items}
          loading={accounts.loading}
          scroll={{ x: 1450 }}
          pagination={{ current: accounts.page, pageSize: accounts.pageSize, total: accounts.total, showSizeChanger: true, onChange: (pageValue, pageSize) => void refresh(pageValue, pageSize) }}
        />
      </Card>

      <Modal title={`编辑备注 · ${noteAccount?.email || ''}`} open={Boolean(noteAccount)} onCancel={() => setNoteAccount(null)} onOk={() => void saveNote()} okText="保存">
        <Input.TextArea value={note} onChange={(event) => setNote(event.target.value)} rows={4} maxLength={500} showCount />
      </Modal>
      <Modal title={`批量备注 · ${selected.length} 个账号`} open={bulkNoteOpen} onCancel={() => setBulkNoteOpen(false)} onOk={() => void saveBulkNote()} okText="保存">
        <Input.TextArea value={bulkNote} onChange={(event) => setBulkNote(event.target.value)} rows={4} maxLength={2000} showCount placeholder="留空可清除所选账号备注" />
      </Modal>
      <Drawer width={760} title={`查活日志 · ${liveLogAccount?.email || ''}`} open={Boolean(liveLogAccount)} onClose={() => setLiveLogAccount(null)}>
        <pre className="log-viewer">{liveLog}</pre>
      </Drawer>
    </div>
  )
}
