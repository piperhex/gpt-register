import { useEffect, useMemo, useRef, useState } from 'react'
import {
  App as AntApp,
  Badge,
  Button,
  ConfigProvider,
  Input,
  Layout,
  Menu,
  Result,
  Space,
  Tag,
  Tooltip,
  Typography,
  theme,
  type MenuProps,
} from 'antd'
import {
  ApiOutlined,
  ControlOutlined,
  DatabaseOutlined,
  KeyOutlined,
  LinkOutlined,
  MailOutlined,
  PlayCircleOutlined,
  SearchOutlined,
  SettingOutlined,
  UserOutlined,
} from '@ant-design/icons'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { isTauriRuntime } from './api/client'
import { AccountsPage } from './pages/AccountsPage'
import { CodexPage } from './pages/CodexPage'
import { EmailPoolPage } from './pages/EmailPoolPage'
import { JobsPage } from './pages/JobsPage'
import { ExtractLinksPage } from './pages/ExtractLinksPage'
import { SettingsPage } from './pages/SettingsPage'
import { filterSettingsGroups, getSettingsGroups, menuTextMatches, normalizeMenuSearch } from './menuSearch'
import { useAppDispatch, useAppSelector } from './store'
import {
  appendBackendLog,
  bootApplication,
  setActivePage,
  setActiveSettingsGroup,
  type PageKey,
} from './store/appSlice'
import { loadSettings, validateConfiguration } from './store/settingsSlice'

const { Header, Sider, Content } = Layout

type PrimaryPageKey = Exclude<PageKey, 'settings'>

const navigation: Array<{ key: PrimaryPageKey; icon: React.ReactNode; label: string }> = [
  { key: 'jobs', icon: <PlayCircleOutlined />, label: '注册任务' },
  { key: 'accounts', icon: <UserOutlined />, label: '账号' },
  { key: 'extract', icon: <LinkOutlined />, label: '提链' },
  { key: 'codex', icon: <KeyOutlined />, label: 'Codex 授权' },
  { key: 'email', icon: <MailOutlined />, label: '邮箱池' },
]

const pages: Record<PrimaryPageKey, React.ReactNode> = {
  jobs: <JobsPage />,
  accounts: <AccountsPage />,
  extract: <ExtractLinksPage />,
  codex: <CodexPage />,
  email: <EmailPoolPage />,
}

let bootRequested = false

function DesktopApp() {
  const dispatch = useAppDispatch()
  const app = useAppSelector((state) => state.app)
  const settings = useAppSelector((state) => state.settings)
  const routedAfterBootstrap = useRef(false)
  const contentRef = useRef<HTMLElement | null>(null)
  const [menuSearch, setMenuSearch] = useState('')
  const [openMenuKeys, setOpenMenuKeys] = useState<string[]>([])

  const issues = useMemo(() => validateConfiguration(settings.fields), [settings.fields])
  const issueKeys = useMemo(() => new Set(issues.map((issue) => issue.key)), [issues])
  const settingsGroups = useMemo(() => getSettingsGroups(settings.fields), [settings.fields])
  const firstIssueGroup = useMemo(
    () => settings.fields.find((field) => issueKeys.has(field.key))?.group,
    [issueKeys, settings.fields],
  )
  const selectedSettingsGroup = settingsGroups.includes(app.activeSettingsGroup)
    ? app.activeSettingsGroup
    : (firstIssueGroup || settingsGroups[0] || '')
  const settingsGroupEntries = useMemo(
    () => settingsGroups.map((group, index) => ({ group, key: `settings-group-${index}` })),
    [settingsGroups],
  )
  const settingsGroupByKey = useMemo(
    () => new Map(settingsGroupEntries.map(({ group, key }) => [key, group])),
    [settingsGroupEntries],
  )
  const settingsKeyByGroup = useMemo(
    () => new Map(settingsGroupEntries.map(({ group, key }) => [group, key])),
    [settingsGroupEntries],
  )

  useEffect(() => {
    if (!bootRequested) {
      bootRequested = true
      void dispatch(bootApplication())
    }
  }, [dispatch])

  useEffect(() => {
    if (app.bootStatus === 'ready' && !settings.loaded && !settings.loading) void dispatch(loadSettings())
  }, [app.bootStatus, dispatch, settings.loaded, settings.loading])

  useEffect(() => {
    if (!settings.loaded || routedAfterBootstrap.current) return
    routedAfterBootstrap.current = true
    if (validateConfiguration(settings.fields).length) dispatch(setActivePage('settings'))
  }, [dispatch, settings.fields, settings.loaded])

  useEffect(() => {
    if (!settings.loaded || !selectedSettingsGroup || app.activeSettingsGroup === selectedSettingsGroup) return
    dispatch(setActiveSettingsGroup(selectedSettingsGroup))
  }, [app.activeSettingsGroup, dispatch, selectedSettingsGroup, settings.loaded])

  useEffect(() => {
    if (app.activePage !== 'settings') return
    setOpenMenuKeys((current) => current.includes('settings') ? current : [...current, 'settings'])
  }, [app.activePage])

  useEffect(() => {
    if (!isTauriRuntime()) return undefined
    let unlisten: UnlistenFn | undefined
    void listen<{ stream: string; message: string }>('backend-log', (event) => {
      dispatch(appendBackendLog(`[${event.payload.stream}] ${event.payload.message}`))
    }).then((dispose) => { unlisten = dispose })
    return () => unlisten?.()
  }, [dispatch])

  const driver = settings.fields.find((field) => field.key === 'REGISTRATION_DRIVER')?.value
  const normalizedMenuSearch = normalizeMenuSearch(menuSearch)
  const settingsLabelMatches = menuTextMatches(menuSearch, '设置', '配置')
  const matchedSettingsGroups = settingsLabelMatches
    ? settingsGroups
    : filterSettingsGroups(settings.fields, menuSearch)
  const visibleGroupSet = new Set(matchedSettingsGroups)
  const visibleSettingsEntries = settingsGroupEntries.filter(({ group }) => visibleGroupSet.has(group))
  const showSettingsItem = !normalizedMenuSearch || settingsLabelMatches || visibleSettingsEntries.length > 0

  const menuItems = useMemo<MenuProps['items']>(() => {
    const items: NonNullable<MenuProps['items']> = navigation
      .filter((item) => menuTextMatches(menuSearch, item.label))
      .map((item) => ({ key: item.key, icon: item.icon, label: item.label }))

    if (showSettingsItem) {
      const settingsLabel = issues.length
        ? <span className="menu-label-with-badge"><span>设置</span><Badge count={issues.length} size="small" /></span>
        : '设置'
      const children = visibleSettingsEntries.map(({ group, key }) => ({
        key,
        label: (
          <span className="settings-menu-label">
            <span>{group}</span>
            {settings.fields.some((field) => field.group === group && issueKeys.has(field.key)) ? <span className="issue-dot" /> : null}
          </span>
        ),
      }))

      items.push({
        key: 'settings',
        icon: <SettingOutlined />,
        label: settingsLabel,
        children: children.length ? children : undefined,
      })
    }

    return items
  }, [issueKeys, issues.length, menuSearch, settings.fields, showSettingsItem, visibleSettingsEntries])

  const settingsHasVisibleChildren = showSettingsItem && visibleSettingsEntries.length > 0
  const effectiveOpenKeys = settingsHasVisibleChildren && normalizedMenuSearch
    ? Array.from(new Set([...openMenuKeys, 'settings']))
    : openMenuKeys
  const selectedMenuKey = app.activePage === 'settings'
    ? (settingsKeyByGroup.get(selectedSettingsGroup) || 'settings')
    : app.activePage

  const navigateToSettings = (group = selectedSettingsGroup) => {
    if (group) dispatch(setActiveSettingsGroup(group))
    dispatch(setActivePage('settings'))
    setOpenMenuKeys((current) => current.includes('settings') ? current : [...current, 'settings'])
    contentRef.current?.scrollTo({ top: 0 })
  }

  const handleMenuSelect: MenuProps['onSelect'] = ({ key }) => {
    const group = settingsGroupByKey.get(key)
    if (group) {
      navigateToSettings(group)
      return
    }
    if (key === 'settings') {
      navigateToSettings()
      return
    }
    dispatch(setActivePage(key as PrimaryPageKey))
    contentRef.current?.scrollTo({ top: 0 })
  }

  if (app.bootStatus === 'idle' || app.bootStatus === 'loading') {
    return (
      <div className="boot-screen">
        <div className="boot-orbit"><ApiOutlined /></div>
        <Typography.Title level={2}>正在启动本地服务</Typography.Title>
        <Typography.Paragraph type="secondary">初始化应用数据目录与跨平台业务 sidecar…</Typography.Paragraph>
      </div>
    )
  }

  if (app.bootStatus === 'failed') {
    return (
      <div className="boot-screen">
        <Result
          status="error"
          title="本地服务启动失败"
          subTitle={app.bootError}
          extra={<Button type="primary" onClick={() => { bootRequested = false; void dispatch(bootApplication()) }}>重试启动</Button>}
        />
      </div>
    )
  }

  return (
    <Layout className="app-layout">
      <Sider width={236} className="app-sider">
        <div className="brand-block">
          <div className="brand-mark"><ControlOutlined /></div>
          <div><strong>GPT Register</strong><span>DESKTOP CONTROL</span></div>
        </div>
        <div className="sider-search">
          <Input
            aria-label="搜索菜单"
            allowClear
            prefix={<SearchOutlined />}
            placeholder="搜索页面或设置"
            value={menuSearch}
            onChange={(event) => setMenuSearch(event.target.value)}
          />
        </div>
        <div className="sider-menu-scroll">
          {menuItems?.length ? (
            <Menu
              className="app-navigation-menu"
              mode="inline"
              theme="dark"
              selectedKeys={[selectedMenuKey]}
              openKeys={effectiveOpenKeys}
              onOpenChange={setOpenMenuKeys}
              onSelect={handleMenuSelect}
              items={menuItems}
            />
          ) : <div className="sider-menu-empty">没有匹配的菜单</div>}
        </div>
        <div className="sider-foot">
          <DatabaseOutlined />
          <div><span>本地数据</span><Tooltip title={app.backend?.dataDir}><strong>{app.backend?.dataDir.split(/[\\/]/).at(-1) || 'AppData'}</strong></Tooltip></div>
        </div>
      </Sider>
      <Layout>
        <Header className="app-header">
          <Space size="middle">
            <Badge status="processing" />
            <Typography.Text strong>本地服务已连接</Typography.Text>
            {driver ? <Tag bordered={false} color="geekblue">{String(driver)}</Tag> : null}
          </Space>
          <Space>
            {issues.length ? <Button type="text" danger icon={<SettingOutlined />} onClick={() => navigateToSettings(firstIssueGroup)}>{issues.length} 项待配置</Button> : <Tag color="success">配置就绪</Tag>}
          </Space>
        </Header>
        <Content ref={contentRef} className="app-content">
          {app.activePage === 'settings'
            ? <SettingsPage selectedGroup={selectedSettingsGroup} />
            : pages[app.activePage]}
        </Content>
      </Layout>
    </Layout>
  )
}

export default function App() {
  return (
    <ConfigProvider
      theme={{
        algorithm: theme.defaultAlgorithm,
        token: {
          colorPrimary: '#2867d7',
          colorInfo: '#2867d7',
          borderRadius: 10,
          fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
          colorBgLayout: '#f3f6fa',
          colorBorderSecondary: '#e7ebf1',
        },
        components: {
          Layout: { siderBg: '#111827', headerBg: '#ffffff' },
          Menu: { darkItemBg: '#111827', darkItemSelectedBg: '#245bc0', darkItemHoverBg: '#1d293d', itemBorderRadius: 9 },
          Table: { headerBg: '#f7f9fc', headerColor: '#506077' },
        },
      }}
    >
      <AntApp><DesktopApp /></AntApp>
    </ConfigProvider>
  )
}
