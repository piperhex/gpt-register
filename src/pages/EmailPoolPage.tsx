import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  App as AntApp,
  Alert,
  Button,
  Card,
  Checkbox,
  Form,
  Input,
  Modal,
  Select,
  Space,
  Table,
  Tooltip,
  Typography,
} from 'antd'
import type { ColumnsType, TableRowSelection } from 'antd/es/table/interface'
import {
  CloseCircleOutlined,
  CloudServerOutlined,
  CopyOutlined,
  DeleteOutlined,
  ImportOutlined,
  ReloadOutlined,
  StopOutlined,
  UndoOutlined,
} from '@ant-design/icons'
import { apiRequest, getErrorMessage } from '../api/client'
import type { ApiMutationResult, ConfigField, EmailPoolRow } from '../api/types'
import { PageHeader } from '../components/PageHeader'
import { StatusTag } from '../components/StatusTag'
import { useAppDispatch, useAppSelector } from '../store'
import { loadEmailPool } from '../store/resourcesSlice'
import { loadSettings } from '../store/settingsSlice'

interface ImportValues {
  source: 'outlook' | 'generic_api'
  text: string
  as_registered?: boolean
}

interface EmailPoolDetails extends EmailPoolRow {
  access_token?: string
  account_copy_line?: string
  copy_line?: string
  created_at?: string
}

interface PoolItem {
  email: string
  source: string
}

interface BulkMutationResult extends ApiMutationResult {
  updated_count?: number
  deleted_count?: number
  skipped?: unknown[]
}

interface CloudMailValues {
  api_base: string
  admin_email: string
  password: string
  path: string
  token: string
}

interface CloudMailResult extends ApiMutationResult {
  token?: string
  domains?: string[]
  count?: number
  message?: string
}

type CloudMailAction = 'load' | 'token' | 'domains' | null

function sourceOf(row: EmailPoolRow): string {
  return String(row.pool_source || row.source || 'outlook')
}

function detailsOf(row: EmailPoolRow): EmailPoolDetails {
  return row as EmailPoolDetails
}

function materialOf(row: EmailPoolRow): string {
  return String(detailsOf(row).copy_line || row.email || '').trim()
}

function tokenOf(row: EmailPoolRow): string {
  return String(detailsOf(row).access_token || '').trim()
}

function accountLineOf(row: EmailPoolRow): string {
  return String(detailsOf(row).account_copy_line || '').trim()
}

function configText(fields: ConfigField[], key: string): string {
  const value = fields.find((field) => field.key === key)?.value
  return Array.isArray(value) ? value.join('\n') : String(value ?? '')
}

function configList(fields: ConfigField[], key: string): string[] {
  const value = fields.find((field) => field.key === key)?.value
  if (Array.isArray(value)) return value.map(String).map((item) => item.trim()).filter(Boolean)
  return String(value ?? '').split(/[,\r\n]+/).map((item) => item.trim()).filter(Boolean)
}

async function writeClipboard(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text)
    return
  }
  const area = document.createElement('textarea')
  area.value = text
  area.style.position = 'fixed'
  area.style.opacity = '0'
  document.body.appendChild(area)
  area.select()
  const copied = document.execCommand('copy')
  area.remove()
  if (!copied) throw new Error('系统剪贴板不可用')
}

export function EmailPoolPage() {
  const dispatch = useAppDispatch()
  const { message, modal } = AntApp.useApp()
  const pool = useAppSelector((state) => state.emailPool)
  const [source, setSource] = useState('all')
  const [status, setStatus] = useState('')
  const [query, setQuery] = useState('')
  const [importOpen, setImportOpen] = useState(false)
  const [cloudMailOpen, setCloudMailOpen] = useState(false)
  const [cloudMailAction, setCloudMailAction] = useState<CloudMailAction>(null)
  const [cloudMailStatus, setCloudMailStatus] = useState<{ type: 'success' | 'error'; message: string } | null>(null)
  const [cloudMailDomains, setCloudMailDomains] = useState<string[]>([])
  const [selectedKeys, setSelectedKeys] = useState<React.Key[]>([])
  const [importForm] = Form.useForm<ImportValues>()
  const [cloudMailForm] = Form.useForm<CloudMailValues>()

  const refresh = useCallback(
    (page = pool.page, pageSize = pool.pageSize) => dispatch(loadEmailPool({ page, pageSize, source, status, q: query })),
    [dispatch, pool.page, pool.pageSize, query, source, status],
  )

  useEffect(() => {
    void dispatch(loadEmailPool({ page: 1, pageSize: 30, source: 'all' }))
  }, [dispatch])

  const selectedRows = useMemo(() => {
    const selected = new Set(selectedKeys.map(String))
    return pool.items.filter((row) => selected.has(`${sourceOf(row)}:${row.email}`))
  }, [pool.items, selectedKeys])

  const selectedItems = useMemo<PoolItem[]>(
    () => selectedRows.map((row) => ({ email: row.email, source: sourceOf(row) })),
    [selectedRows],
  )

  const copyRows = async (
    rows: EmailPoolRow[],
    valueOf: (row: EmailPoolRow) => string,
    label: string,
  ) => {
    const values = rows.map(valueOf).filter(Boolean)
    if (!values.length) {
      message.warning(`当前选择没有可复制的${label}`)
      return
    }
    try {
      await writeClipboard(values.join('\n'))
      message.success(`已复制 ${values.length} 条${label}`)
    } catch (error) {
      message.error(getErrorMessage(error))
    }
  }

  const importEmails = async (values: ImportValues) => {
    try {
      const result = await apiRequest<ApiMutationResult & { inserted?: number; parsed?: number; skipped?: number; as_registered?: boolean }>('/api/outlook/import', {
        method: 'POST',
        body: values,
      })
      const mode = result.as_registered ? '已注册账号' : '邮箱池素材'
      message.success(`按${mode}导入：解析 ${result.parsed ?? 0} 条，新增 ${result.inserted ?? 0} 条，跳过 ${result.skipped ?? 0} 条`)
      setImportOpen(false)
      importForm.resetFields()
      await refresh(1)
    } catch (error) {
      message.error(getErrorMessage(error))
    }
  }

  const updateOne = async (row: EmailPoolRow, nextStatus: string) => {
    const statusLabels: Record<string, string> = { available: '恢复可用', failed: '标记失败', disabled: '停用' }
    try {
      await apiRequest<ApiMutationResult>('/api/outlook/status', {
        method: 'POST',
        body: {
          email: row.email,
          source: sourceOf(row),
          status: nextStatus,
          note: `手动${statusLabels[nextStatus] || '修改状态'}`,
        },
      })
      message.success(`邮箱已${statusLabels[nextStatus] || '更新'}`)
      await refresh()
    } catch (error) {
      message.error(getErrorMessage(error))
    }
  }

  const bulkStatus = async (nextStatus: string, label: string) => {
    if (!selectedItems.length) {
      message.warning('请先选择邮箱')
      return
    }
    try {
      const result = await apiRequest<BulkMutationResult>('/api/outlook/status-bulk', {
        method: 'POST',
        body: { items: selectedItems, status: nextStatus, source, note: `批量标记${label}` },
      })
      const skipped = result.skipped?.length ?? 0
      message.success(`已更新 ${result.updated_count ?? selectedItems.length} 个${skipped ? `，跳过 ${skipped} 个` : ''}`)
      setSelectedKeys([])
      await refresh()
    } catch (error) {
      message.error(getErrorMessage(error))
    }
  }

  const confirmBulkStatus = (nextStatus: string, label: string) => {
    if (!selectedItems.length) {
      message.warning('请先选择邮箱')
      return
    }
    modal.confirm({
      title: `将所选 ${selectedItems.length} 个邮箱标记为${label}？`,
      onOk: () => bulkStatus(nextStatus, label),
    })
  }

  const deleteItems = async (items: PoolItem[]) => {
    try {
      const result = await apiRequest<BulkMutationResult>('/api/outlook/delete-bulk', {
        method: 'POST',
        body: { items, source },
      })
      const skipped = result.skipped?.length ?? 0
      message.success(`已删除 ${result.deleted_count ?? items.length} 个${skipped ? `，跳过 ${skipped} 个` : ''}`)
      setSelectedKeys([])
      await refresh()
    } catch (error) {
      message.error(getErrorMessage(error))
    }
  }

  const openCloudMailTools = async () => {
    setCloudMailOpen(true)
    setCloudMailStatus(null)
    setCloudMailAction('load')
    try {
      const fields = await dispatch(loadSettings()).unwrap()
      cloudMailForm.setFieldsValue({
        api_base: configText(fields, 'CLOUDMAIL_API_BASE'),
        admin_email: configText(fields, 'CLOUDMAIL_ADMIN_EMAIL'),
        password: configText(fields, 'CLOUDMAIL_PASSWORD'),
        path: configText(fields, 'CLOUDMAIL_TOKEN_PATH') || '/api/public/genToken',
        token: configText(fields, 'CLOUDMAIL_AUTH_TOKEN'),
      })
      setCloudMailDomains(configList(fields, 'CLOUDMAIL_DOMAINS'))
    } catch (error) {
      setCloudMailStatus({ type: 'error', message: `读取 CloudMail 设置失败：${getErrorMessage(error)}` })
    } finally {
      setCloudMailAction(null)
    }
  }

  const generateCloudMailToken = async () => {
    setCloudMailStatus(null)
    try {
      const values = await cloudMailForm.validateFields(['api_base', 'admin_email', 'password', 'path'])
      setCloudMailAction('token')
      const result = await apiRequest<CloudMailResult>('/api/cloudmail/gen-token', {
        method: 'POST',
        body: {
          api_base: values.api_base.trim(),
          admin_email: values.admin_email.trim(),
          password: values.password,
          path: values.path.trim() || '/api/public/genToken',
        },
      })
      if (result.token) cloudMailForm.setFieldValue('token', result.token)
      setCloudMailStatus({ type: 'success', message: result.message || 'CloudMail Token 已生成并保存' })
      message.success('CloudMail Token 已生成')
      await dispatch(loadSettings()).unwrap()
    } catch (error) {
      setCloudMailStatus({ type: 'error', message: `生成 Token 失败：${getErrorMessage(error)}` })
    } finally {
      setCloudMailAction(null)
    }
  }

  const loadCloudMailDomains = async () => {
    setCloudMailStatus(null)
    try {
      const values = cloudMailForm.getFieldsValue()
      if (!values.api_base?.trim()) {
        cloudMailForm.setFields([{ name: 'api_base', errors: ['请填写 CloudMail API 地址'] }])
        return
      }
      if (!values.token?.trim()) {
        cloudMailForm.setFields([{ name: 'token', errors: ['请先生成或填写 CloudMail Token'] }])
        return
      }
      setCloudMailAction('domains')
      const result = await apiRequest<CloudMailResult>('/api/cloudmail/domains', {
        method: 'POST',
        body: {
          api_base: values.api_base.trim(),
          admin_email: values.admin_email?.trim() || '',
          password: values.password || '',
          token: values.token.trim(),
        },
      })
      const domains = Array.isArray(result.domains) ? result.domains : []
      setCloudMailDomains(domains)
      setCloudMailStatus({ type: 'success', message: result.message || `已获取 ${result.count ?? domains.length} 个 CloudMail 域名并保存` })
      message.success(`已获取 ${domains.length} 个 CloudMail 域名`)
      await dispatch(loadSettings()).unwrap()
    } catch (error) {
      setCloudMailStatus({ type: 'error', message: `获取域名失败：${getErrorMessage(error)}` })
    } finally {
      setCloudMailAction(null)
    }
  }

  const columns: ColumnsType<EmailPoolRow> = [
    {
      title: '邮箱 / 素材',
      dataIndex: 'email',
      width: 340,
      render: (value, row) => {
        const material = materialOf(row)
        return (
          <Space direction="vertical" size={0} style={{ maxWidth: 315 }}>
            <Typography.Text copyable={{ text: material }}>{String(value)}</Typography.Text>
            <Typography.Text type="secondary" ellipsis={{ tooltip: material }}>{material}</Typography.Text>
          </Space>
        )
      },
    },
    { title: '来源', key: 'source', width: 130, render: (_, row) => sourceOf(row) },
    { title: '状态', dataIndex: 'status', width: 105, render: (value) => <StatusTag value={String(value || 'available')} /> },
    {
      title: 'Token',
      key: 'token',
      width: 115,
      render: (_, row) => tokenOf(row)
        ? <Button type="link" size="small" icon={<CopyOutlined />} onClick={() => void copyRows([row], tokenOf, 'Token')}>复制</Button>
        : <Typography.Text type="secondary">无</Typography.Text>,
    },
    { title: '导入时间', key: 'imported_at', width: 175, render: (_, row) => row.imported_at || detailsOf(row).created_at || '—' },
    { title: '使用时间', dataIndex: 'used_at', width: 175, render: (value) => value || '—' },
    { title: '备注', dataIndex: 'note', width: 170, ellipsis: true, render: (value) => value || '—' },
    {
      title: '操作',
      key: 'actions',
      fixed: 'right',
      width: 185,
      render: (_, row) => (
        <Space size={1}>
          {row.status !== 'available' ? <Tooltip title="恢复可用"><Button type="text" icon={<UndoOutlined />} onClick={() => void updateOne(row, 'available')} /></Tooltip> : null}
          {row.status !== 'failed' ? <Tooltip title="标记失败"><Button type="text" icon={<CloseCircleOutlined />} onClick={() => void updateOne(row, 'failed')} /></Tooltip> : null}
          {row.status !== 'disabled' ? <Tooltip title="停用"><Button type="text" icon={<StopOutlined />} onClick={() => void updateOne(row, 'disabled')} /></Tooltip> : null}
          <Tooltip title="删除"><Button type="text" danger icon={<DeleteOutlined />} onClick={() => modal.confirm({ title: `删除 ${row.email}？`, content: '此操作不可撤销。', okButtonProps: { danger: true }, onOk: () => deleteItems([{ email: row.email, source: sourceOf(row) }]) })} /></Tooltip>
        </Space>
      ),
    },
  ]

  const rowSelection: TableRowSelection<EmailPoolRow> = {
    selectedRowKeys: selectedKeys,
    onChange: setSelectedKeys,
  }

  return (
    <div className="page-shell">
      <PageHeader
        eyebrow="MAIL SOURCES"
        title="邮箱池"
        description="统一管理 Outlook、通用取码 API 与 Cloudflare 域名邮箱素材，并提供 CloudMail 配置辅助。"
        actions={(
          <Space wrap>
            <Button icon={<CloudServerOutlined />} onClick={() => void openCloudMailTools()}>CloudMail 工具</Button>
            <Button icon={<CopyOutlined />} onClick={() => void copyRows(pool.items, materialOf, '邮箱素材')}>复制本页素材</Button>
            <Button icon={<ImportOutlined />} type="primary" onClick={() => setImportOpen(true)}>导入邮箱</Button>
            <Button icon={<ReloadOutlined />} loading={pool.loading} onClick={() => void refresh()}>刷新</Button>
          </Space>
        )}
      />
      <Card className="filter-card">
        <Space wrap>
          <Input.Search allowClear value={query} onChange={(event) => setQuery(event.target.value)} onSearch={() => { setSelectedKeys([]); void refresh(1) }} placeholder="搜索邮箱或备注" style={{ width: 320 }} />
          <Select value={source} onChange={(value) => { setSource(value); setSelectedKeys([]); void dispatch(loadEmailPool({ page: 1, pageSize: pool.pageSize, source: value, status, q: query })) }} style={{ width: 170 }} options={[{ value: 'all', label: '全部来源' }, { value: 'outlook', label: 'Outlook' }, { value: 'generic_api', label: '通用 API' }, { value: 'cloudflare_domain', label: 'Cloudflare 域名' }]} />
          <Select value={status} onChange={(value) => { setStatus(value); setSelectedKeys([]); void dispatch(loadEmailPool({ page: 1, pageSize: pool.pageSize, source, status: value, q: query })) }} style={{ width: 140 }} options={[{ value: '', label: '全部状态' }, { value: 'available', label: '可用' }, { value: 'used', label: '已使用' }, { value: 'failed', label: '失败' }, { value: 'disabled', label: '已停用' }]} />
        </Space>
      </Card>
      {selectedItems.length ? (
        <Card className="selection-bar">
          <Space wrap>
            <Typography.Text strong>已选择 {selectedItems.length} 条</Typography.Text>
            <Button icon={<CopyOutlined />} onClick={() => void copyRows(selectedRows, materialOf, '邮箱素材')}>复制素材</Button>
            <Button icon={<CopyOutlined />} onClick={() => void copyRows(selectedRows, tokenOf, 'Token')}>复制 Token</Button>
            <Button icon={<CopyOutlined />} onClick={() => void copyRows(selectedRows, accountLineOf, '账号整行')}>复制账号整行</Button>
            <Button onClick={() => confirmBulkStatus('available', '未使用/可用')}>恢复可用</Button>
            <Button onClick={() => confirmBulkStatus('failed', '失败')}>标记失败</Button>
            <Button onClick={() => confirmBulkStatus('disabled', '停用')}>停用</Button>
            <Button danger onClick={() => modal.confirm({ title: `删除所选 ${selectedItems.length} 个邮箱？`, content: '此操作不可撤销。', okButtonProps: { danger: true }, onOk: () => deleteItems(selectedItems) })}>删除</Button>
          </Space>
        </Card>
      ) : null}
      {pool.error ? <Alert type="error" showIcon message={pool.error} /> : null}
      <Card className="table-card" title="邮箱素材" extra={<Typography.Text type="secondary">共 {pool.total} 条</Typography.Text>}>
        <Table<EmailPoolRow>
          rowKey={(row) => `${sourceOf(row)}:${row.email}`}
          rowSelection={rowSelection}
          columns={columns}
          dataSource={pool.items}
          loading={pool.loading}
          scroll={{ x: 1400 }}
          pagination={{
            current: pool.page,
            pageSize: pool.pageSize,
            total: pool.total,
            showSizeChanger: true,
            onChange: (page, pageSize) => { setSelectedKeys([]); void refresh(page, pageSize) },
          }}
        />
      </Card>

      <Modal title="导入邮箱素材" width={720} open={importOpen} onCancel={() => setImportOpen(false)} onOk={() => importForm.submit()} okText="开始导入">
        <Form<ImportValues> form={importForm} layout="vertical" initialValues={{ source: 'outlook', as_registered: true }} onFinish={(values) => void importEmails(values)}>
          <Form.Item name="source" label="邮箱类型" rules={[{ required: true }]}><Select options={[{ value: 'outlook', label: 'Outlook（4 段）' }, { value: 'generic_api', label: '通用 API（2 段）' }]} /></Form.Item>
          <Form.Item shouldUpdate noStyle>{({ getFieldValue }) => <Alert type="info" showIcon message={getFieldValue('source') === 'generic_api' ? '每行：email----code_url，可选追加 accessToken----totpSecret' : '每行：email----password----clientId----refreshToken，可选追加 accessToken----totpSecret'} style={{ marginBottom: 16 }} />}</Form.Item>
          <Form.Item name="text" label="邮箱数据" rules={[{ required: true, message: '请粘贴邮箱数据' }]}><Input.TextArea rows={10} placeholder="一行一个邮箱，支持 ---- 或 ==== 分隔" /></Form.Item>
          <Form.Item name="as_registered" valuePropName="checked"><Checkbox>按已注册成功账号导入（邮箱标记已用，并同步到账号页）</Checkbox></Form.Item>
        </Form>
      </Modal>

      <Modal title="CloudMail Token 与域名" width={720} open={cloudMailOpen} onCancel={() => setCloudMailOpen(false)} footer={null}>
        <Alert
          type="info"
          showIcon
          message="这里调用现有 CloudMail 接口并同步保存设置"
          description="先填写 API 地址、管理员邮箱和密码生成 Token，再获取域名。生成结果会写入设置 Tab，无需重复保存。"
          style={{ marginBottom: 18 }}
        />
        <Form<CloudMailValues> form={cloudMailForm} layout="vertical" disabled={cloudMailAction === 'load'}>
          <Form.Item name="api_base" label="CloudMail API 地址" rules={[{ required: true, message: '请填写 CloudMail API 地址' }]}><Input placeholder="https://mail.example.com" /></Form.Item>
          <Space align="start" size="middle" style={{ width: '100%' }}>
            <Form.Item name="admin_email" label="管理员邮箱" rules={[{ required: true, message: '请填写管理员邮箱' }]} style={{ minWidth: 300 }}><Input autoComplete="username" /></Form.Item>
            <Form.Item name="password" label="登录密码" rules={[{ required: true, message: '请填写登录密码' }]} style={{ minWidth: 300 }}><Input.Password autoComplete="current-password" /></Form.Item>
          </Space>
          <Form.Item name="path" label="Token 接口路径" rules={[{ required: true, message: '请填写 Token 接口路径' }]}><Input placeholder="/api/public/genToken" /></Form.Item>
          <Form.Item name="token" label="Authorization Token"><Input.Password placeholder="生成后自动回填，也可粘贴已有 Token" /></Form.Item>
          <Space wrap>
            <Button type="primary" loading={cloudMailAction === 'token'} disabled={cloudMailAction !== null && cloudMailAction !== 'token'} onClick={() => void generateCloudMailToken()}>生成并保存 Token</Button>
            <Button loading={cloudMailAction === 'domains'} disabled={cloudMailAction !== null && cloudMailAction !== 'domains'} onClick={() => void loadCloudMailDomains()}>获取并保存域名</Button>
            {cloudMailForm.getFieldValue('token') ? <Button icon={<CopyOutlined />} onClick={() => void writeClipboard(String(cloudMailForm.getFieldValue('token'))).then(() => message.success('Token 已复制')).catch((error) => message.error(getErrorMessage(error)))}>复制 Token</Button> : null}
          </Space>
        </Form>
        {cloudMailStatus ? <Alert showIcon type={cloudMailStatus.type} message={cloudMailStatus.message} style={{ marginTop: 18 }} /> : null}
        {cloudMailDomains.length ? (
          <Card size="small" title={`CloudMail 域名（${cloudMailDomains.length}）`} style={{ marginTop: 18 }}>
            <Typography.Paragraph copyable={{ text: cloudMailDomains.join('\n') }} style={{ marginBottom: 0 }}>{cloudMailDomains.join(', ')}</Typography.Paragraph>
          </Card>
        ) : null}
      </Modal>
    </div>
  )
}
