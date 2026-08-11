import { useCallback, useEffect, useMemo, useRef, useState, type Key, type ReactNode } from 'react'
import {
  App as AntApp,
  Alert,
  Button,
  Card,
  Descriptions,
  Input,
  Select,
  Space,
  Table,
  Tag,
  Tooltip,
  Typography,
} from 'antd'
import type { ColumnsType, TableRowSelection } from 'antd/es/table/interface'
import {
  CopyOutlined,
  LinkOutlined,
  QrcodeOutlined,
  ReloadOutlined,
  SearchOutlined,
  ThunderboltOutlined,
  WalletOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import { apiRequest, getErrorMessage } from '../api/client'
import type { PagedResult } from '../api/types'
import { PageHeader } from '../components/PageHeader'
import { StatusTag } from '../components/StatusTag'

type ExtractLinkType = 'pix' | 'upi' | 'kakao_pay' | 'ideal'

interface ExtractAccount extends Record<string, unknown> {
  id: number
  email: string
  user_name?: string
  email_source?: string
  current_plan_type?: string
  plan_type?: string
  plus_trial_eligible?: boolean
  has_access_token?: boolean
  extract_link_status?: 'queued' | 'running' | 'success' | 'failed' | string
  extract_link_type?: string
  extract_link_message?: string
  extract_link_error?: string
  extract_link_long_url?: string
  extract_link_copy_paste?: string
  extract_link_image_url_png?: string
  extract_link_image_url_svg?: string
  extract_link_expires_at?: string
}

interface CdkResult extends Record<string, unknown> {
  ok: boolean
}

interface ExtractMutationResult extends Record<string, unknown> {
  ok: boolean
  started?: boolean
  accepted?: boolean
  message?: string
}

interface BulkExtractResult extends Record<string, unknown> {
  ok: boolean
  started_count?: number
  busy_count?: number
  failed_count?: number
  skipped_count?: number
}

const PAGE_SIZE = 30
const ACTIVE_STATUSES = new Set(['queued', 'running'])
const LINK_TYPE_OPTIONS: Array<{ label: string; value: ExtractLinkType }> = [
  { label: 'PIX', value: 'pix' },
  { label: 'UPI', value: 'upi' },
  { label: 'Kakao Pay', value: 'kakao_pay' },
  { label: 'iDEAL', value: 'ideal' },
]

const CDK_LABELS: Record<string, string> = {
  status: '状态',
  valid: '是否有效',
  remaining: '剩余次数',
  remaining_count: '剩余次数',
  balance: '余额',
  total: '总次数',
  used: '已使用',
  expires_at: '过期时间',
  expire_at: '过期时间',
  message: '说明',
}

function normalizedPlan(account: ExtractAccount): string {
  return String(account.current_plan_type || account.plan_type || '').trim().toLowerCase()
}

function isEligible(account: ExtractAccount): boolean {
  return normalizedPlan(account) === 'free' && account.plus_trial_eligible === true && account.has_access_token === true
}

function isActive(account: ExtractAccount): boolean {
  return ACTIVE_STATUSES.has(String(account.extract_link_status || '').toLowerCase())
}

function formatDate(value?: string): string {
  if (!value) return '—'
  const parsed = dayjs(value)
  return parsed.isValid() ? parsed.format('YYYY-MM-DD HH:mm:ss') : value
}

function cdkDisplayValue(key: string, value: unknown): ReactNode {
  if (/cdk|code|token|secret/i.test(key)) return '••••••••'
  if (typeof value === 'boolean') return <Tag color={value ? 'success' : 'error'}>{value ? '是' : '否'}</Tag>
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

async function copyToClipboard(value: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(value)
    return
  }
  const textarea = document.createElement('textarea')
  textarea.value = value
  textarea.style.position = 'fixed'
  textarea.style.opacity = '0'
  document.body.appendChild(textarea)
  textarea.select()
  const copied = document.execCommand('copy')
  textarea.remove()
  if (!copied) throw new Error('当前环境不支持复制，请手动复制链接')
}

export function ExtractLinksPage() {
  const { message, modal } = AntApp.useApp()
  const [accounts, setAccounts] = useState<ExtractAccount[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(PAGE_SIZE)
  const [query, setQuery] = useState('')
  const [appliedQuery, setAppliedQuery] = useState('')
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string>()
  const [selected, setSelected] = useState<Key[]>([])
  const [linkType, setLinkType] = useState<ExtractLinkType>('pix')
  const [cdk, setCdk] = useState('')
  const [cdkLoading, setCdkLoading] = useState(false)
  const [cdkResult, setCdkResult] = useState<CdkResult | null>(null)
  const [submittingIds, setSubmittingIds] = useState<Set<number>>(() => new Set())
  const [bulkSubmitting, setBulkSubmitting] = useState(false)
  const requestSequence = useRef(0)
  const foregroundLoading = useRef(false)

  const fetchAccounts = useCallback(async (
    nextPage: number,
    nextPageSize: number,
    search: string,
    silent = false,
  ) => {
    if (silent && foregroundLoading.current) return
    const requestId = ++requestSequence.current
    if (!silent) {
      foregroundLoading.current = true
      setLoading(true)
    }
    try {
      const params = new URLSearchParams({
        paged: '1',
        page: String(nextPage),
        page_size: String(nextPageSize),
        q: search,
        archived: '0',
      })
      const result = await apiRequest<PagedResult<ExtractAccount>>(`/api/accounts?${params.toString()}`)
      if (requestId !== requestSequence.current) return
      setAccounts(Array.isArray(result.items) ? result.items : [])
      setTotal(Number(result.total || 0))
      setPage(Number(result.page || nextPage))
      setPageSize(Number(result.page_size || nextPageSize))
      setLastUpdatedAt(dayjs().format('HH:mm:ss'))
      setLoadError('')
    } catch (error) {
      if (!silent && requestId === requestSequence.current) setLoadError(getErrorMessage(error))
    } finally {
      if (!silent) {
        foregroundLoading.current = false
        setLoading(false)
      }
    }
  }, [])

  useEffect(() => {
    void fetchAccounts(1, PAGE_SIZE, '')
  }, [fetchAccounts])

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void fetchAccounts(page, pageSize, appliedQuery, true)
    }, 3_000)
    return () => window.clearInterval(timer)
  }, [appliedQuery, fetchAccounts, page, pageSize])

  const selectedEligibleIds = useMemo(() => {
    const selectedSet = new Set(selected.map(Number))
    return accounts.filter((account) => selectedSet.has(account.id) && isEligible(account) && !isActive(account)).map((account) => account.id)
  }, [accounts, selected])

  const activeCount = useMemo(() => accounts.filter(isActive).length, [accounts])

  const cdkItems = useMemo(() => {
    if (!cdkResult) return []
    const entries = Object.entries(cdkResult).filter(([key, value]) => key !== 'ok' && value !== undefined)
    entries.sort(([left], [right]) => {
      const order = Object.keys(CDK_LABELS)
      const leftIndex = order.indexOf(left)
      const rightIndex = order.indexOf(right)
      return (leftIndex < 0 ? order.length : leftIndex) - (rightIndex < 0 ? order.length : rightIndex)
    })
    return entries.map(([key, value]) => ({
      key,
      label: CDK_LABELS[key] || key,
      children: cdkDisplayValue(key, value),
    }))
  }, [cdkResult])

  const queryCdk = async () => {
    setCdkLoading(true)
    try {
      const params = new URLSearchParams()
      if (cdk.trim()) params.set('code', cdk.trim())
      const suffix = params.size ? `?${params.toString()}` : ''
      const result = await apiRequest<CdkResult>(`/api/extract-link/cdk${suffix}`)
      setCdkResult(result)
      message.success('CDK 状态已更新')
    } catch (error) {
      setCdkResult(null)
      message.error(getErrorMessage(error))
    } finally {
      setCdkLoading(false)
    }
  }

  const refreshCurrentPage = (silent = false) => fetchAccounts(page, pageSize, appliedQuery, silent)

  const submitAccount = async (account: ExtractAccount) => {
    if (!isEligible(account)) {
      message.warning('仅支持有 Token 的 Free（可 Plus 试用）账号提链')
      return
    }
    setSubmittingIds((current) => new Set(current).add(account.id))
    try {
      const body: Record<string, unknown> = { account_id: account.id, link_type: linkType }
      if (cdk.trim()) body.cdk = cdk.trim()
      await apiRequest<ExtractMutationResult>('/api/accounts/extract-link', { method: 'POST', body })
      message.success(`${account.email} 已加入提链队列`)
      await refreshCurrentPage(true)
    } catch (error) {
      message.error(getErrorMessage(error))
    } finally {
      setSubmittingIds((current) => {
        const next = new Set(current)
        next.delete(account.id)
        return next
      })
    }
  }

  const confirmSubmitAccount = (account: ExtractAccount) => {
    const isRetry = account.extract_link_status === 'failed'
    modal.confirm({
      title: `${isRetry ? '重新' : ''}为 ${account.email} 提链？`,
      content: `将创建 ${linkType.toUpperCase()} 提链任务，成功后会消耗 1 次 CDK。`,
      okText: isRetry ? '重新提链' : '开始提链',
      onOk: () => submitAccount(account),
    })
  }

  const submitBulk = async () => {
    if (!selectedEligibleIds.length) {
      message.warning('请先选择可提链且当前未在运行的账号')
      return
    }
    setBulkSubmitting(true)
    try {
      const body: Record<string, unknown> = { account_ids: selectedEligibleIds, link_type: linkType }
      if (cdk.trim()) body.cdk = cdk.trim()
      const result = await apiRequest<BulkExtractResult>('/api/accounts/extract-link-bulk', { method: 'POST', body })
      const started = Number(result.started_count || 0)
      const busy = Number(result.busy_count || 0)
      const failed = Number(result.failed_count || 0)
      const skipped = Number(result.skipped_count || 0)
      message.success(`已入队 ${started} 个账号${busy || failed || skipped ? `，忙碌 ${busy}、失败 ${failed}、跳过 ${skipped}` : ''}`)
      setSelected([])
      await refreshCurrentPage(true)
    } catch (error) {
      message.error(getErrorMessage(error))
    } finally {
      setBulkSubmitting(false)
    }
  }

  const confirmSubmitBulk = () => {
    if (!selectedEligibleIds.length) {
      message.warning('请先选择可提链且当前未在运行的账号')
      return
    }
    modal.confirm({
      title: `批量提链 ${selectedEligibleIds.length} 个账号？`,
      content: `将为所选账号创建 ${linkType.toUpperCase()} 提链任务，每个成功结果会消耗 1 次 CDK。`,
      okText: '批量提链',
      onOk: submitBulk,
    })
  }

  const copyResult = async (value: string) => {
    try {
      await copyToClipboard(value)
      message.success('提链结果已复制')
    } catch (error) {
      message.error(getErrorMessage(error))
    }
  }

  const columns: ColumnsType<ExtractAccount> = [
    {
      title: '账号',
      dataIndex: 'email',
      width: 250,
      render: (value, account) => (
        <div className="primary-cell">
          <Typography.Text copyable={{ text: String(value) }}>{String(value)}</Typography.Text>
          <span>{account.user_name || account.email_source || `ID ${account.id}`}</span>
        </div>
      ),
    },
    {
      title: '套餐与资格',
      key: 'eligibility',
      width: 185,
      render: (_, account) => {
        const plan = account.current_plan_type || account.plan_type || '未查询'
        return (
          <Space size={[4, 4]} wrap>
            <Tag color={normalizedPlan(account) === 'free' ? 'blue' : 'default'}>{String(plan)}</Tag>
            {isEligible(account) ? <Tag color="success">可提链</Tag> : null}
            {!account.has_access_token ? <Tag color="warning">缺少 Token</Tag> : null}
            {normalizedPlan(account) === 'free' && !account.plus_trial_eligible ? <Tag>不可试用</Tag> : null}
          </Space>
        )
      },
    },
    {
      title: '类型',
      dataIndex: 'extract_link_type',
      width: 110,
      render: (value) => value ? <Tag>{String(value).toUpperCase()}</Tag> : '—',
    },
    {
      title: '状态',
      dataIndex: 'extract_link_status',
      width: 230,
      render: (value, account) => {
        const detail = account.extract_link_error || account.extract_link_message
        return (
          <div className="primary-cell">
            {value ? <StatusTag value={String(value)} /> : <Tag>未提链</Tag>}
            {detail ? (
              <Tooltip title={detail}>
                <Typography.Text type={account.extract_link_error ? 'danger' : 'secondary'} ellipsis style={{ maxWidth: 200 }}>
                  {detail}
                </Typography.Text>
              </Tooltip>
            ) : null}
          </div>
        )
      },
    },
    {
      title: '结果',
      key: 'result',
      width: 230,
      render: (_, account) => {
        const link = account.extract_link_copy_paste || account.extract_link_long_url
        const qr = account.extract_link_image_url_png || account.extract_link_image_url_svg
        if (!link && !qr) return '—'
        return (
          <Space size={4} wrap>
            {link ? (
              <Tooltip title={link}>
                <Button size="small" icon={<CopyOutlined />} onClick={() => void copyResult(link)}>复制链接</Button>
              </Tooltip>
            ) : null}
            {qr ? (
              <Button size="small" icon={<QrcodeOutlined />} href={qr} target="_blank" rel="noreferrer">二维码</Button>
            ) : null}
          </Space>
        )
      },
    },
    {
      title: '过期时间',
      dataIndex: 'extract_link_expires_at',
      width: 172,
      render: (value) => formatDate(typeof value === 'string' ? value : undefined),
    },
    {
      title: '操作',
      key: 'actions',
      fixed: 'right',
      width: 125,
      render: (_, account) => {
        const active = isActive(account)
        const submitting = submittingIds.has(account.id)
        const label = active ? '进行中' : account.extract_link_status === 'failed' ? '重试' : account.extract_link_status === 'success' ? '重新提链' : '提链'
        const reason = !account.has_access_token
          ? '账号缺少 access_token'
          : normalizedPlan(account) !== 'free' || !account.plus_trial_eligible
            ? '仅支持 Free（可 Plus 试用）账号'
            : active
              ? account.extract_link_message || '提链任务正在运行'
              : undefined
        return (
          <Tooltip title={reason}>
            <Button
              type={account.extract_link_status ? 'default' : 'primary'}
              size="small"
              icon={<LinkOutlined />}
              loading={submitting}
              disabled={!isEligible(account) || active}
              onClick={() => confirmSubmitAccount(account)}
            >
              {label}
            </Button>
          </Tooltip>
        )
      },
    },
  ]

  const rowSelection: TableRowSelection<ExtractAccount> = {
    selectedRowKeys: selected,
    onChange: (keys) => setSelected(keys),
    getCheckboxProps: (account) => ({
      disabled: !isEligible(account) || isActive(account),
      title: !isEligible(account) ? '该账号不符合提链条件' : isActive(account) ? '提链任务正在运行' : undefined,
    }),
  }

  return (
    <div className="page-shell">
      <PageHeader
        eyebrow="PAYMENT LINK"
        title="提链"
        description="为 Free（可 Plus 试用）账号创建支付链接，并跟踪队列状态与结果。"
        actions={(
          <Button icon={<ReloadOutlined />} loading={loading} onClick={() => void refreshCurrentPage()}>
            刷新
          </Button>
        )}
      />

      <Card
        title={<Space><WalletOutlined />CDK 与提链参数</Space>}
        extra={<Typography.Text type="secondary">留空时使用设置页配置</Typography.Text>}
      >
        <Space direction="vertical" size="middle" style={{ width: '100%' }}>
          <Space wrap>
            <Input.Password
              value={cdk}
              onChange={(event) => setCdk(event.target.value)}
              onPressEnter={() => void queryCdk()}
              placeholder="可选：临时指定 CDK"
              autoComplete="off"
              style={{ width: 290 }}
            />
            <Button icon={<WalletOutlined />} loading={cdkLoading} onClick={() => void queryCdk()}>查询余额</Button>
            <Select<ExtractLinkType>
              value={linkType}
              onChange={setLinkType}
              options={LINK_TYPE_OPTIONS}
              style={{ width: 160 }}
              aria-label="提链类型"
            />
            <Typography.Text type="secondary">临时值只用于本页，不会写入设置。</Typography.Text>
          </Space>
          {cdkResult ? (
            cdkItems.length ? <Descriptions size="small" bordered column={{ xs: 1, sm: 2, lg: 4 }} items={cdkItems} /> : <Alert type="success" showIcon message="CDK 可用" />
          ) : null}
        </Space>
      </Card>

      <Card className="filter-card">
        <Space wrap style={{ width: '100%', justifyContent: 'space-between' }}>
          <Space wrap>
            <Input.Search
              allowClear
              enterButton={<SearchOutlined />}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onSearch={(value) => {
                const nextQuery = value.trim()
                setAppliedQuery(nextQuery)
                setSelected([])
                void fetchAccounts(1, pageSize, nextQuery)
              }}
              placeholder="搜索邮箱、备注或来源"
              style={{ width: 330 }}
            />
            <Button
              type="primary"
              icon={<ThunderboltOutlined />}
              disabled={!selectedEligibleIds.length}
              loading={bulkSubmitting}
              onClick={confirmSubmitBulk}
            >
              批量提链{selectedEligibleIds.length ? `（${selectedEligibleIds.length}）` : ''}
            </Button>
          </Space>
          <Space>
            {activeCount ? <Tag color="processing">当前页 {activeCount} 个任务运行中</Tag> : null}
            <Typography.Text type="secondary">每 3 秒刷新{lastUpdatedAt ? ` · ${lastUpdatedAt}` : ''}</Typography.Text>
          </Space>
        </Space>
      </Card>

      {loadError ? <Alert type="error" showIcon message="账号列表加载失败" description={loadError} /> : null}

      <Card className="table-card" title="账号提链状态" extra={<Typography.Text type="secondary">共 {total} 个账号</Typography.Text>}>
        <Table<ExtractAccount>
          rowKey="id"
          rowSelection={rowSelection}
          columns={columns}
          dataSource={accounts}
          loading={loading}
          scroll={{ x: 1320 }}
          pagination={{
            current: page,
            pageSize,
            total,
            showSizeChanger: true,
            pageSizeOptions: [20, 30, 50, 100],
            showTotal: (count) => `共 ${count} 个`,
            onChange: (nextPage, nextPageSize) => {
              setSelected([])
              void fetchAccounts(nextPage, nextPageSize, appliedQuery)
            },
          }}
        />
      </Card>
    </div>
  )
}
