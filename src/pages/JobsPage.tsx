import { useCallback, useEffect, useState } from 'react'
import {
  App as AntApp,
  Alert,
  Button,
  Card,
  Descriptions,
  Drawer,
  Form,
  Input,
  InputNumber,
  Modal,
  Space,
  Statistic,
  Table,
  Tooltip,
  Typography,
} from 'antd'
import type { ColumnsType } from 'antd/es/table'
import type { TableRowSelection } from 'antd/es/table/interface'
import {
  DeleteOutlined,
  EyeOutlined,
  PauseCircleOutlined,
  PlayCircleOutlined,
  RedoOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons'
import { apiRequest, getErrorMessage } from '../api/client'
import type { ApiMutationResult, Job } from '../api/types'
import { PageHeader } from '../components/PageHeader'
import { StatusTag } from '../components/StatusTag'
import { useAppDispatch, useAppSelector } from '../store'
import { loadJobs } from '../store/resourcesSlice'
import { useJobsRefresh } from './useJobsRefresh'

interface StartFormValues {
  count: number
  workers: number
}

export function JobsPage() {
  const dispatch = useAppDispatch()
  const { message, modal } = AntApp.useApp()
  const jobs = useAppSelector((state) => state.jobs)
  const [submitting, setSubmitting] = useState(false)
  const [logOpen, setLogOpen] = useState(false)
  const [logText, setLogText] = useState('')
  const [logJob, setLogJob] = useState<Job | null>(null)
  const [otpJob, setOtpJob] = useState<Job | null>(null)
  const [otpCode, setOtpCode] = useState('')
  const [selected, setSelected] = useState<React.Key[]>([])

  const loadJobsPage = useCallback(
    (request: { page: number; pageSize: number }) => dispatch(loadJobs(request)),
    [dispatch],
  )
  const refresh = useJobsRefresh(loadJobsPage)

  useEffect(() => {
    void refresh()
    const timer = window.setInterval(() => void refresh(), 3_000)
    return () => window.clearInterval(timer)
  }, [refresh])

  const start = async (values: StartFormValues) => {
    setSubmitting(true)
    try {
      const result = await apiRequest<ApiMutationResult>('/api/jobs', { method: 'POST', body: values })
      if (result.warning) message.warning(result.warning)
      else message.success('注册任务已提交')
      await refresh(1, jobs.pageSize)
    } catch (error) {
      message.error(getErrorMessage(error))
    } finally {
      setSubmitting(false)
    }
  }

  const mutateJob = async (job: Job, action: 'stop' | 'retry' | 'delete') => {
    try {
      await apiRequest<ApiMutationResult>(`/api/jobs/${job.id}/${action}`, {
        method: 'POST',
        body: action === 'retry' ? { workers: 3 } : {},
      })
      message.success(action === 'stop' ? '已发送停止请求' : action === 'retry' ? '已开始重试' : '任务已删除')
      await refresh()
    } catch (error) {
      message.error(getErrorMessage(error))
    }
  }

  const bulkMutation = async (action: 'retry' | 'delete') => {
    if (!selected.length) {
      message.warning('请先选择任务')
      return
    }
    try {
      const result = await apiRequest<ApiMutationResult>(`/api/jobs/${action}-bulk`, {
        method: 'POST',
        body: { job_ids: selected, ...(action === 'retry' ? { workers: 3 } : {}) },
      })
      const completed = action === 'retry'
        ? Number(result.started_count ?? 0) + Number(result.reused_count ?? 0)
        : Number(result.deleted_count ?? 0)
      const skipped = Number(result.skipped_count ?? (Array.isArray(result.skipped) ? result.skipped.length : 0))
      message.success(`${action === 'retry' ? '已处理重试' : '已删除'} ${completed} 个任务${skipped ? `，跳过 ${skipped} 个` : ''}`)
      setSelected([])
      await refresh()
    } catch (error) {
      message.error(getErrorMessage(error))
    }
  }

  const showLog = async (job: Job) => {
    setLogJob(job)
    setLogText('正在读取日志…')
    setLogOpen(true)
    try {
      const result = await apiRequest<{ log: string }>(`/api/jobs/${job.id}/log`)
      setLogText(result.log || '暂无日志')
    } catch (error) {
      setLogText(getErrorMessage(error))
    }
  }

  const submitOtp = async () => {
    if (!otpJob || !/^\d{6}$/.test(otpCode.trim())) {
      message.warning('请输入 6 位验证码')
      return
    }
    try {
      await apiRequest<ApiMutationResult>('/api/manual-otp', {
        method: 'POST',
        body: { job_id: otpJob.id, code: otpCode.trim() },
      })
      message.success('验证码已提交')
      setOtpJob(null)
      setOtpCode('')
    } catch (error) {
      message.error(getErrorMessage(error))
    }
  }

  const columns: ColumnsType<Job> = [
    { title: '任务', dataIndex: 'id', width: 84, render: (value) => <Typography.Text code>#{value}</Typography.Text> },
    { title: '状态', dataIndex: 'status', width: 110, render: (value, row) => <StatusTag value={value} label={row.display_status} /> },
    { title: '邮箱', dataIndex: 'email', ellipsis: true, render: (value) => value || <Typography.Text type="secondary">领取中</Typography.Text> },
    { title: '开始时间', dataIndex: 'started_at', width: 174, render: (value) => value || '—' },
    { title: '完成时间', dataIndex: 'completed_at', width: 174, render: (value) => value || '—' },
    {
      title: '结果',
      dataIndex: 'error_message',
      ellipsis: true,
      render: (value) => value ? <Typography.Text type="danger">{String(value)}</Typography.Text> : <Typography.Text type="secondary">—</Typography.Text>,
    },
    {
      title: '操作',
      key: 'actions',
      fixed: 'right',
      width: 210,
      render: (_, row) => (
        <Space size={2}>
          <Tooltip title="查看完整日志"><Button type="text" icon={<EyeOutlined />} onClick={() => void showLog(row)} /></Tooltip>
          {row.manual_otp_required && row.status === 'running' ? (
            <Tooltip title="提交邮箱验证码"><Button type="text" icon={<SafetyCertificateOutlined />} onClick={() => setOtpJob(row)} /></Tooltip>
          ) : null}
          {['pending', 'running', 'stopping'].includes(row.status) ? (
            <Tooltip title="停止任务"><Button type="text" danger icon={<PauseCircleOutlined />} onClick={() => void mutateJob(row, 'stop')} /></Tooltip>
          ) : null}
          {row.retryable ? (
            <Tooltip title={row.retry_label || '重试'}><Button type="text" icon={<RedoOutlined />} onClick={() => void mutateJob(row, 'retry')} /></Tooltip>
          ) : null}
          {!['running', 'stopping'].includes(row.status) ? (
            <Tooltip title="删除记录"><Button type="text" danger icon={<DeleteOutlined />} onClick={() => modal.confirm({ title: `删除任务 #${row.id}？`, content: '任务日志也会一并删除。', okButtonProps: { danger: true }, onOk: () => mutateJob(row, 'delete') })} /></Tooltip>
          ) : null}
        </Space>
      ),
    },
  ]

  const rowSelection: TableRowSelection<Job> = {
    selectedRowKeys: selected,
    onChange: setSelected,
    preserveSelectedRowKeys: true,
  }

  const summary = jobs.summary
  return (
    <div className="page-shell">
      <PageHeader
        eyebrow="AUTOMATION QUEUE"
        title="注册任务"
        description="提交批量注册、观察实时状态，并在需要时手动补充 OTP。"
        actions={<Button icon={<ReloadOutlined />} onClick={() => void refresh()} loading={jobs.loading}>刷新</Button>}
      />

      <div className="stats-grid">
        <Card><Statistic title="已注册账号" value={summary?.accounts ?? 0} /></Card>
        <Card><Statistic title="可用邮箱" value={summary?.outlook_available ?? 0} /></Card>
        <Card><Statistic title="进行中" value={jobs.statusCounts.active ?? 0} /></Card>
        <Card><Statistic title="失败任务" value={jobs.statusCounts.failed ?? 0} valueStyle={{ color: jobs.statusCounts.failed ? '#d84a4a' : undefined }} /></Card>
      </div>

      <Card className="launch-card">
        <div className="launch-card-copy">
          <div className="section-kicker">NEW BATCH</div>
          <h2>启动一批注册</h2>
          <p>并发数对本次新任务立即生效；任务运行期间可继续调整下一批。</p>
        </div>
        <Form<StartFormValues> layout="inline" initialValues={{ count: 1, workers: 3 }} onFinish={(values) => void start(values)}>
          <Form.Item name="count" label="数量" rules={[{ required: true }]}><InputNumber min={1} max={200} /></Form.Item>
          <Form.Item name="workers" label="并发" rules={[{ required: true }]}><InputNumber min={1} max={16} /></Form.Item>
          <Form.Item><Button type="primary" htmlType="submit" icon={<PlayCircleOutlined />} loading={submitting}>开始注册</Button></Form.Item>
          <Form.Item>
            <Button danger onClick={() => void apiRequest<ApiMutationResult>('/api/jobs/cancel-pending', { method: 'POST', body: {} }).then(() => refresh()).catch((error) => message.error(getErrorMessage(error)))}>取消排队</Button>
          </Form.Item>
        </Form>
      </Card>

      {jobs.error ? <Alert type="error" showIcon message={jobs.error} /> : null}
      {selected.length ? (
        <Card className="selection-bar">
          <Space wrap>
            <Typography.Text strong>已选择 {selected.length} 个任务</Typography.Text>
            <Button icon={<RedoOutlined />} onClick={() => void bulkMutation('retry')}>批量重试</Button>
            <Button danger icon={<DeleteOutlined />} onClick={() => modal.confirm({ title: `删除所选 ${selected.length} 个任务？`, content: '运行中的任务会自动跳过；其余任务的日志也会删除。', okButtonProps: { danger: true }, onOk: () => bulkMutation('delete') })}>批量删除</Button>
          </Space>
        </Card>
      ) : null}
      <Card className="table-card" title="最近任务" extra={<Typography.Text type="secondary">共 {jobs.total} 条</Typography.Text>}>
        <Table<Job>
          rowKey="id"
          rowSelection={rowSelection}
          columns={columns}
          dataSource={jobs.items}
          loading={jobs.loading}
          scroll={{ x: 1120 }}
          pagination={{ current: jobs.page, pageSize: jobs.pageSize, total: jobs.total, showSizeChanger: true, onChange: (page, pageSize) => void refresh(page, pageSize) }}
        />
      </Card>

      <Drawer width={760} title={logJob ? `任务 #${logJob.id} 日志` : '任务日志'} open={logOpen} onClose={() => setLogOpen(false)}>
        {logJob ? <Descriptions size="small" column={2} items={[{ key: 'status', label: '状态', children: <StatusTag value={logJob.status} /> }, { key: 'email', label: '邮箱', children: logJob.email || '—' }]} /> : null}
        <pre className="log-viewer">{logText}</pre>
      </Drawer>

      <Modal title={`提交任务 #${otpJob?.id ?? ''} 验证码`} open={Boolean(otpJob)} onCancel={() => setOtpJob(null)} onOk={() => void submitOtp()} okText="提交 OTP">
        <Input value={otpCode} onChange={(event) => setOtpCode(event.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="6 位邮箱验证码" size="large" autoFocus />
      </Modal>
    </div>
  )
}
