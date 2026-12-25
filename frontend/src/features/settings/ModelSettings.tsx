import { useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Plus, RotateCw, Trash2 } from 'lucide-react'
import { api } from '../../shared/api/client'
import { useDialog } from '../../shared/components/Dialogs'
import { type Profile, type ProfileCatalog, type ProfileInput } from '../../shared/types'
import { Feedback, IconButton } from '../../shared/components/ui'
import { parseReasoningEfforts, reasoningPresets } from './reasoning-presets'
import { useSettingsAction } from './useSettingsAction'

const profileEndpoint = '/settings/model-profiles'
const profilesKey = ['profiles'] as const
const emptyProfile: Profile = {
  name: '',
  has_api_key: false,
  config: { model: '', model_provider: 'openai' },
  supported_reasoning_efforts: [],
  default_reasoning_effort: null,
}

const numberFields = [
  { key: 'temperature', label: '温度', step: 'any' },
  { key: 'max_tokens', label: '最大输出 token', step: 1, min: 1 },
  { key: 'timeout', label: '超时秒数', step: 'any', min: 0.001 },
  { key: 'max_retries', label: '最大重试次数', step: 1, min: 0 },
] as const

type NumberField = (typeof numberFields)[number]['key']
export function ModelSettings() {
  const openDialog = useDialog()
  const client = useQueryClient()
  const query = useQuery({ queryKey: profilesKey, queryFn: () => api<ProfileCatalog>(profileEndpoint) })
  const action = useSettingsAction()
  const [selected, setSelected] = useState<number | 'new' | null>(null)
  const entries = Object.entries(query.data?.profiles ?? {})
  const defaultId = query.data?.default_profile_id
  const chosen = selected ?? defaultId ?? (entries.length ? Number(entries[0][0]) : 'new')
  const profile = chosen === 'new' ? emptyProfile : query.data?.profiles[chosen]

  function choose(value: number | 'new') {
    action.reset()
    setSelected(value)
  }

  function save(value: ProfileInput) {
    if (chosen === 'new') {
      const request = api<{ id: number }>(profileEndpoint, 'POST', value)
      action.mutate(async () => {
        const { id } = await request
        // 从后端读取已经过滤了凭据的配置，供设置页和聊天复用。
        await client.invalidateQueries({ queryKey: profilesKey })
        setSelected(id)
        return '模型配置已创建'
      })
      return
    }
    const request = api<ProfileCatalog>(`${profileEndpoint}/${chosen}`, 'PUT', value)
    action.mutate(async () => {
      client.setQueryData(profilesKey, await request)
      return '模型配置已保存'
    })
  }

  function setDefault(id: number) {
    action.mutate(async () => {
      client.setQueryData(profilesKey, await api<ProfileCatalog>(`${profileEndpoint}/${id}/default`, 'PUT'))
      return '已设为全局默认'
    })
  }

  async function remove(id: number, name: string) {
    const result = await openDialog({
      title: '删除模型配置', description: `删除「${name}」？`, action: '删除', danger: true,
    })
    if (result === null) return
    action.mutate(async () => {
      client.setQueryData(profilesKey, await api<ProfileCatalog>(`${profileEndpoint}/${id}`, 'DELETE'))
      setSelected(null)
      return '模型配置已删除'
    })
  }

  return <>
    <Feedback loading={query.isLoading} error={query.error} />
    {!!query.error && <button onClick={() => void query.refetch()}><RotateCw size={16} />重新读取</button>}
    {query.data && <div className="settings-grid">
      <aside className="settings-sidebar" aria-label="已保存的模型配置">
        <button className="new-chat" disabled={action.isPending} onClick={() => choose('new')}><Plus size={16} />添加模型配置</button>
        {entries.map(([id, item]) => <button className={`settings-row ${chosen === Number(id) ? 'active' : ''}`}
          aria-pressed={chosen === Number(id)} disabled={action.isPending} key={id} onClick={() => choose(Number(id))}>
          <span>{item.name}</span>{defaultId === Number(id) && <small>默认</small>}
        </button>)}
      </aside>
      <div>
        <Feedback error={action.error}>{action.data && <span role="status">{action.data}</span>}</Feedback>
        {profile && <ProfileForm key={`${chosen}:${JSON.stringify(profile)}`} profile={profile}
          busy={action.isPending} isNew={chosen === 'new'} isDefault={chosen === defaultId} save={save}
          chooseDefault={typeof chosen === 'number' && defaultId !== chosen ? () => setDefault(chosen) : undefined}
          remove={typeof chosen === 'number' && defaultId !== chosen ? () => remove(chosen, profile.name) : undefined} />}
      </div>
    </div>}
  </>
}

function ProfileForm({ profile, busy, isNew, isDefault, save, chooseDefault, remove }: {
  profile: Profile; busy: boolean; isNew: boolean; isDefault: boolean
  save: (profile: ProfileInput) => void; chooseDefault?: () => void; remove?: () => void
}) {
  const [name, setName] = useState(profile.name)
  const [model, setModel] = useState(profile.config.model)
  const [provider, setProvider] = useState(profile.config.model_provider)
  const [baseUrl, setBaseUrl] = useState(profile.config.base_url ?? '')
  const [apiKey, setApiKey] = useState('')
  const [clearApiKey, setClearApiKey] = useState(false)
  const [values, setValues] = useState<Record<NumberField, string>>(() => ({
    temperature: String(profile.config.temperature ?? ''),
    max_tokens: String(profile.config.max_tokens ?? ''),
    timeout: String(profile.config.timeout ?? ''),
    max_retries: String(profile.config.max_retries ?? ''),
  }))
  const [extras, setExtras] = useState(() => JSON.stringify(profile.config.extra_options ?? {}, null, 2))
  const [efforts, setEfforts] = useState(profile.supported_reasoning_efforts.join(', '))
  const [defaultEffort, setDefaultEffort] = useState(profile.default_reasoning_effort ?? '')
  const [reasoningPreset, setReasoningPreset] = useState(() => reasoningPresets.find((preset) =>
    preset.efforts.join(', ') === profile.supported_reasoning_efforts.join(', ')
    && preset.defaultEffort === (profile.default_reasoning_effort ?? '')
  )?.id ?? '')
  const [error, setError] = useState<unknown>(null)
  const choices = parseReasoningEfforts(efforts)

  function applyReasoningPreset(id: string) {
    setReasoningPreset(id)
    const preset = reasoningPresets.find((item) => item.id === id)
    // 选择自定义时保留当前值；其他预设只替换思考强度选项和默认强度。
    if (preset) {
      setEfforts(preset.efforts.join(', '))
      setDefaultEffort(preset.defaultEffort)
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setError(null)
    try {
      if (!name.trim() || !model.trim() || !provider.trim()) throw new Error('请填写配置名、模型和模型适配器。')
      let parsed: unknown
      try {
        parsed = JSON.parse(extras.trim() || '{}')
      } catch {
        throw new Error('额外模型参数需要是有效的 JSON 对象。')
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('额外模型参数需要是 JSON 对象。')
      if (choices.some((effort) => !/^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/.test(effort))) {
        throw new Error('思考程度须以字母或数字开头，可包含下划线和连字符，最多 32 个字符。')
      }
      const config: Profile['config'] = { model: model.trim(), model_provider: provider.trim() }
      if (baseUrl.trim()) config.base_url = baseUrl.trim()
      for (const { key } of numberFields) {
        if (values[key] !== '') config[key] = Number(values[key])
      }
      if (Object.keys(parsed).length) config.extra_options = parsed
      save({
        name: name.trim(),
        config,
        ...(clearApiKey ? { api_key: null } : apiKey.trim() ? { api_key: apiKey.trim() } : {}),
        supported_reasoning_efforts: choices,
        default_reasoning_effort: choices.includes(defaultEffort) ? defaultEffort : null,
      })
      setApiKey('')
    } catch (error) { setError(error) }
  }

  return <form className="form-card" onSubmit={submit}>
    <div className="form-heading"><h2>{isNew ? '新建模型配置' : profile.name}</h2>{isDefault && <span className="status saved"><Check size={13} />全局默认</span>}</div>
    <fieldset disabled={busy}>
      <div className="form-fields">
        <label>配置名称<input required value={name} onChange={(event) => setName(event.target.value)} placeholder="例如 写作模型" /></label>
        <label>模型名<input required value={model} onChange={(event) => setModel(event.target.value)} placeholder="供应商提供的模型标识" /></label>
        <label>API 地址<input type="url" value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} placeholder="使用供应商默认地址" /></label>
        <label>API Key<input type="password" autoComplete="new-password" spellCheck={false} value={apiKey}
          disabled={clearApiKey} onChange={(event) => setApiKey(event.target.value)}
          placeholder={profile.has_api_key ? '已配置，留空保留原值' : '填写模型供应商的 API Key'} /></label>
      </div>
      {profile.has_api_key && <p className="form-hint">
        <label><input type="checkbox" checked={clearApiKey} onChange={(event) => {
          setClearApiKey(event.target.checked)
          if (event.target.checked) setApiKey('')
        }} />清除已保存的 Key</label>
      </p>}
      <p className="form-hint">Key 以明文保存在本机数据库，保存后只显示配置状态。</p>
      <label>思考强度预设<select value={reasoningPreset} onChange={(event) => applyReasoningPreset(event.target.value)}>
        <option value="">自定义（手动填写）</option>
        {reasoningPresets.map((preset) => <option key={preset.id} value={preset.id}>{preset.label}</option>)}
      </select></label>
      <div className="form-fields">
        <label>支持的思考程度<input value={efforts} onChange={(event) => {
          setEfforts(event.target.value)
          setReasoningPreset('')
        }} placeholder="例如 low, high" /></label>
        <label>默认思考程度<select value={choices.includes(defaultEffort) ? defaultEffort : ''} onChange={(event) => {
          setDefaultEffort(event.target.value)
          setReasoningPreset('')
        }}>
          <option value="">未指定</option>{choices.map((effort) => <option key={effort}>{effort}</option>)}
        </select></label>
      </div>
      <p className="form-hint">预设仅填充思考强度，模型名和 API 地址不变。请根据实际 API 平台选择，也可用逗号或空格手动填写。留空时不传入思考强度参数。</p>
      <details>
        <summary>高级设置</summary>
        <label>模型适配器<input required value={provider} onChange={(event) => setProvider(event.target.value)} placeholder="openai" /></label>
        <p className="form-hint">当前使用 LangChain 的 OpenAI 适配器。国内 OpenAI 兼容 API 同样填写 openai，并在上方填写对应的 API 地址。</p>
        <div className="form-fields">
          {numberFields.map((item) => <label key={item.key}>{item.label}
            <input type="number" step={item.step} min={'min' in item ? item.min : undefined} value={values[item.key]}
              onChange={(event) => setValues({ ...values, [item.key]: event.target.value })}
              placeholder={item.key === 'timeout' || item.key === 'max_retries' ? '留空使用客户端设置' : '供应商默认'} />
          </label>)}
        </div>
        <label>额外模型参数<textarea className="code-input" rows={4} spellCheck={false} value={extras} onChange={(event) => setExtras(event.target.value)} /></label>
      </details>
      <Feedback error={error} />
      <div className="inline-actions form-actions">
        <button className="primary" type="submit">{isNew ? '创建配置' : '保存配置'}</button>
        {chooseDefault && <button type="button" onClick={chooseDefault}>设为全局默认</button>}
        {remove && <IconButton label="删除模型配置" onClick={remove}><Trash2 size={16} /></IconButton>}
      </div>
    </fieldset>
  </form>
}
