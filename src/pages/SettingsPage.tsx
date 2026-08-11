import { useEffect, useMemo } from 'react'
import {
  App as AntApp,
  Alert,
  Button,
  Card,
  Form,
  Input,
  InputNumber,
  Select,
  Space,
  Spin,
  Switch,
  Tag,
  Typography,
} from 'antd'
import { CloudServerOutlined, ReloadOutlined, SaveOutlined } from '@ant-design/icons'
import { apiRequest, getErrorMessage } from '../api/client'
import type { ConfigField, ConfigValue } from '../api/types'
import { PageHeader } from '../components/PageHeader'
import { useAppDispatch, useAppSelector } from '../store'
import { loadSettings, saveSettings, validateConfiguration } from '../store/settingsSlice'
import { settingsFormValues, useHydrateSettingsForm } from './settingsForm'

const selectOptions: Record<string, Array<{ label: string; value: string }>> = {
  REGISTRATION_DRIVER: [
    { label: 'RoxyBrowser', value: 'roxy' },
    { label: 'CloakBrowser', value: 'cloak' },
    { label: 'Browser Use Cloud', value: 'browser_use' },
    { label: 'Skyvern Cloud', value: 'skyvern' },
    { label: '协议模式', value: 'protocol' },
  ],
  CODEX_OAUTH_DRIVER: [
    { label: '跟随注册驱动', value: 'same_as_registration' },
    { label: 'RoxyBrowser', value: 'roxy' },
    { label: 'CloakBrowser', value: 'cloak' },
    { label: 'Browser Use', value: 'browser_use' },
    { label: 'Skyvern', value: 'skyvern' },
    { label: '协议模式', value: 'protocol' },
  ],
  CODEX_AUTH_URL_SOURCE: [
    { label: 'CPA', value: 'cpa' },
    { label: 'sub2api', value: 'sub2' },
    { label: '本地 OAuth', value: 'local' },
  ],
  SMS_PROVIDER: [
    { label: '本地 L 服务', value: 'l' },
    { label: '本地 H 服务', value: 'h' },
    { label: 'GrizzlySMS', value: 'grizzly' },
  ],
  CLOUDFLARE_AUTH_MODE: [
    { label: '无鉴权', value: 'none' },
    { label: 'x-admin-auth', value: 'x-admin-auth' },
    { label: 'Bearer', value: 'bearer' },
    { label: 'x-api-key', value: 'x-api-key' },
    { label: 'Query Key', value: 'query-key' },
  ],
  PLAN_CHECK_PROXY_MODE: [
    { label: '自动', value: 'auto' },
    { label: '强制代理', value: 'proxy' },
    { label: '直连', value: 'direct' },
  ],
  OUTLOOK_FETCH_MODE: [
    { label: '自动', value: 'auto' },
    { label: 'Microsoft Graph', value: 'graph' },
    { label: 'IMAP', value: 'imap' },
  ],
  SUB2_CODEX_CALLBACK_PAYLOAD_MODE: [
    { label: 'Create from OAuth', value: 'create_from_oauth' },
    { label: 'Exchange code', value: 'exchange_code' },
    { label: 'Callback URL', value: 'callback_url' },
    { label: 'Redirect URL', value: 'redirect_url' },
  ],
}

function normalizeValue(field: ConfigField, value: ConfigValue): ConfigValue {
  if (field.type === 'list_str_multiline') {
    return String(value ?? '').split(/\r?\n/).map((item) => item.trim()).filter(Boolean)
  }
  return value
}

interface SettingsPageProps {
  selectedGroup: string
}

export function SettingsPage({ selectedGroup }: SettingsPageProps) {
  const dispatch = useAppDispatch()
  const { message, modal } = AntApp.useApp()
  const settings = useAppSelector((state) => state.settings)
  const backend = useAppSelector((state) => state.app.backend)
  const [form] = Form.useForm<Record<string, ConfigValue>>()

  useEffect(() => {
    if (!settings.loaded && !settings.loading) void dispatch(loadSettings())
  }, [dispatch, settings.loaded, settings.loading])

  useHydrateSettingsForm(form, settings.fields)

  const groups = useMemo(() => Array.from(new Set(settings.fields.map((field) => field.group))), [settings.fields])
  const activeGroup = groups.includes(selectedGroup) ? selectedGroup : (groups[0] || '')
  const issues = useMemo(() => validateConfiguration(settings.fields), [settings.fields])
  const issueKeys = useMemo(() => new Set(issues.map((issue) => issue.key)), [issues])
  const visibleFields = useMemo(
    () => settings.fields.filter((field) => field.group === activeGroup),
    [activeGroup, settings.fields],
  )

  const submit = async () => {
    try {
      await form.validateFields()
      const rawValues = form.getFieldsValue(true)
      const updates = Object.fromEntries(settings.fields.map((field) => [field.key, normalizeValue(field, rawValues[field.key])]))
      const result = await dispatch(saveSettings(updates)).unwrap()
      message.success(result.note || '设置已保存并热加载')
      await dispatch(loadSettings()).unwrap()
    } catch (error) {
      message.error(getErrorMessage(error))
    }
  }

  const reload = async () => {
    try {
      const fields = await dispatch(loadSettings()).unwrap()
      form.setFieldsValue(settingsFormValues(fields))
      message.success('已重新读取磁盘设置')
    } catch (error) {
      message.error(getErrorMessage(error))
    }
  }

  const showRoxyWorkspaces = async () => {
    try {
      const result = await apiRequest<unknown>('/api/roxy/workspaces')
      modal.info({ title: 'Roxy 团队 / 项目', width: 760, content: <pre className="json-viewer">{JSON.stringify(result, null, 2)}</pre> })
    } catch (error) {
      message.error(getErrorMessage(error))
    }
  }

  const renderInput = (field: ConfigField) => {
    if (field.type === 'bool') return <Switch />
    if (field.type === 'int') return <InputNumber precision={0} style={{ width: '100%' }} />
    if (field.type === 'float') return <InputNumber step={0.1} style={{ width: '100%' }} />
    if (field.type === 'list_str_multiline') return <Input.TextArea rows={5} placeholder="每行一个值" />
    if (selectOptions[field.key]) return <Select allowClear showSearch options={selectOptions[field.key]} />
    if (field.secret) return <Input.Password autoComplete="new-password" placeholder="未配置" />
    return <Input allowClear />
  }

  return (
    <div className="page-shell settings-page">
      <PageHeader
        eyebrow="LOCAL CONFIGURATION"
        title="设置"
        description="运行配置保存在系统应用数据目录，首次启动自动补齐安全默认值，不再读取项目 .env。"
        actions={<Space><Button icon={<CloudServerOutlined />} onClick={() => void showRoxyWorkspaces()}>获取 Roxy 团队</Button><Button icon={<ReloadOutlined />} onClick={() => void reload()}>重新读取</Button><Button type="primary" icon={<SaveOutlined />} loading={settings.saving} onClick={() => void submit()}>保存设置</Button></Space>}
      />

      {issues.length ? (
        <Alert
          type="warning"
          showIcon
          message={`当前配置还有 ${issues.length} 个启动前必填项`}
          description={<Space wrap>{issues.map((issue) => <Tag color="orange" key={issue.key}>{issue.message}</Tag>)}</Space>}
        />
      ) : <Alert type="success" showIcon message="当前注册与邮箱配置已通过基础检查" />}

      <Card className="settings-path-card" size="small">
        <Typography.Text type="secondary">设置文件</Typography.Text>
        <Typography.Text code copyable>{backend?.settingsFile || '正在初始化…'}</Typography.Text>
      </Card>

      <Spin spinning={settings.loading}>
        <Card
          className="settings-form-card"
          title={activeGroup}
          extra={<Typography.Text type="secondary">{visibleFields.length} 项</Typography.Text>}
        >
          {settings.error ? <Alert type="error" showIcon message={settings.error} style={{ marginBottom: 16 }} /> : null}
          {!visibleFields.length ? <div className="empty-settings">没有匹配的设置</div> : (
            <Form form={form} layout="vertical" requiredMark={false}>
              <div className="settings-form-grid">
                {visibleFields.map((field) => (
                  <Form.Item
                    key={field.key}
                    name={field.key}
                    label={<Space size={6}><span>{field.label}</span>{field.secret ? <Tag bordered={false}>敏感</Tag> : null}{issueKeys.has(field.key) ? <Tag color="orange">必填</Tag> : null}</Space>}
                    valuePropName={field.type === 'bool' ? 'checked' : 'value'}
                    help={<span><code>{field.key}</code>{field.help ? ` · ${field.help}` : ''}</span>}
                    className={field.type === 'list_str_multiline' ? 'span-two' : undefined}
                  >
                    {renderInput(field)}
                  </Form.Item>
                ))}
              </div>
            </Form>
          )}
        </Card>
      </Spin>
    </div>
  )
}
