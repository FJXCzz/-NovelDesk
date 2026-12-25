import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, FileText, Plus, RotateCw, Trash2 } from 'lucide-react'
import { api } from '../../shared/api/client'
import { useDialog } from '../../shared/components/Dialogs'
import { presets, type Preset, type PromptCatalog, type PromptVersion } from '../../shared/types'
import { Feedback, IconButton } from '../../shared/components/ui'
import { useSettingsAction } from './useSettingsAction'

export function PromptSettings() {
  const [preset, setPreset] = useState<Preset>('brainstorm')
  return <>
    <nav className="segmented settings-tabs" aria-label="写作预设">{Object.entries(presets).map(([id, title]) =>
      <button key={id} aria-pressed={id === preset} onClick={() => setPreset(id as Preset)}>{title}</button>)}</nav>
    <PromptVersions key={preset} preset={preset} />
  </>
}

function PromptVersions({ preset }: { preset: Preset }) {
  const openDialog = useDialog()
  const client = useQueryClient()
  const endpoint = `/settings/prompts/${preset}`
  const key = ['prompts', preset]
  const query = useQuery({ queryKey: key, queryFn: () => api<PromptCatalog>(endpoint) })
  const action = useSettingsAction()
  const [selected, setSelected] = useState<string | null>(null)
  const [isNew, setIsNew] = useState(false)
  const active = isNew ? null : selected ?? query.data?.default_version
  const version = active ? query.data?.versions[active] : undefined
  const isDefault = active != null && query.data?.default_version === active

  function choose(id: string | null) {
    action.reset()
    setSelected(id)
    setIsNew(id === null)
  }

  function save(id: string, value: PromptVersion) {
    action.mutate(async () => {
      if (isNew && query.data?.versions[id]) throw new Error('版本 ID 已存在，请换一个 ID。')
      client.setQueryData(key, await api<PromptCatalog>(`${endpoint}/${encodeURIComponent(id)}`, 'PUT', value))
      setSelected(id)
      setIsNew(false)
      return '提示词已保存'
    })
  }

  function setDefault(id: string) {
    action.mutate(async () => {
      client.setQueryData(key, await api<PromptCatalog>(`${endpoint}/${encodeURIComponent(id)}/default`, 'PUT'))
      return '已设为默认版本'
    })
  }

  async function remove(id: string) {
    const result = await openDialog({
      title: '删除提示词版本', description: `删除版本「${id}」？`, action: '删除', danger: true,
    })
    if (result === null) return
    action.mutate(async () => {
      client.setQueryData(key, await api<PromptCatalog>(`${endpoint}/${encodeURIComponent(id)}`, 'DELETE'))
      setSelected(null)
      return '提示词已删除'
    })
  }

  return <>
    <Feedback loading={query.isLoading} error={query.error} />
    {!!query.error && <button onClick={() => void query.refetch()}><RotateCw size={16} />重新读取</button>}
    {query.data && <div className="settings-grid">
      <aside className="settings-sidebar" aria-label="提示词版本">
        <button className="new-chat" disabled={action.isPending} onClick={() => choose(null)}><Plus size={16} />新建版本</button>
        {Object.entries(query.data.versions).map(([id, item]) => <button
          className={`settings-row ${active === id ? 'active' : ''}`} aria-pressed={active === id} disabled={action.isPending}
          key={id} onClick={() => choose(id)}>
          <FileText size={15} /><span>{item.name}</span><small>{query.data.default_version === id ? '默认' : id}</small>
        </button>)}
      </aside>
      <div>
        <Feedback error={action.error}>{action.data && <span role="status">{action.data}</span>}</Feedback>
        {(version || isNew) && <PromptForm key={`${active ?? ''}:${JSON.stringify(version)}`} versionId={active ?? ''}
          version={version} busy={action.isPending} defaultVersion={isDefault} save={save}
          chooseDefault={active && !isDefault ? () => setDefault(active) : undefined}
          remove={active && !isDefault ? () => remove(active) : undefined} />}
      </div>
    </div>}
  </>
}

function PromptForm({ versionId, version, busy, defaultVersion, save, chooseDefault, remove }: {
  versionId: string; version?: PromptVersion; busy: boolean; defaultVersion: boolean
  save: (id: string, prompt: PromptVersion) => void; chooseDefault?: () => void; remove?: () => void
}) {
  const [id, setId] = useState(versionId)
  const [name, setName] = useState(version?.name ?? '')
  const [content, setContent] = useState(version?.content ?? '')
  const validId = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id)
  return <form className="form-card" onSubmit={(event) => {
    event.preventDefault()
    if (!busy && validId && name.trim() && content.trim()) save(id, { name: name.trim(), content })
  }}>
    <div className="form-heading"><h2>{version ? '编辑提示词' : '新建提示词版本'}</h2>{defaultVersion && <span className="status saved"><Check size={13} />默认版本</span>}</div>
    <fieldset disabled={busy}>
      <div className="form-fields">
        <label>版本 ID<input value={id} onChange={(event) => setId(event.target.value)} readOnly={!!version}
          required maxLength={64} pattern={'[A-Za-z0-9][A-Za-z0-9_\\-]*'} placeholder="例如 v1" /></label>
        <label>显示名称<input required value={name} onChange={(event) => setName(event.target.value)} /></label>
      </div>
      <label>提示词正文<textarea rows={11} required value={content} onChange={(event) => setContent(event.target.value)} /></label>
      <p className="form-hint">默认提示词用于之后新建的会话。</p>
      <div className="inline-actions form-actions">
        <button type="submit" className="primary" disabled={!validId || !name.trim() || !content.trim()}>保存版本</button>
        {chooseDefault && <button type="button" onClick={chooseDefault}>设为默认</button>}
        {remove && <IconButton label="删除提示词版本" onClick={remove}><Trash2 size={16} /></IconButton>}
      </div>
    </fieldset>
  </form>
}
