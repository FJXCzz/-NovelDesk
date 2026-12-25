import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Save, Trash2 } from 'lucide-react'
import { api } from '../../shared/api/client'
import { useDialog } from '../../shared/components/Dialogs'
import type { Skill, SkillInput, SkillSummary } from '../../shared/types'
import { Feedback } from '../../shared/components/ui'
import '../../shared/styles/capabilities.css'

const endpoint = '/settings/skills'
const emptySkill: SkillInput = { name: '', description: '', content: '' }

export function Skills() {
  const openDialog = useDialog()
  const client = useQueryClient()
  const [selected, setSelected] = useState<number | 'new'>('new')
  const catalog = useQuery({ queryKey: ['skills'], queryFn: () => api<SkillSummary[]>(endpoint) })
  const detail = useQuery({
    queryKey: ['skills', selected],
    queryFn: () => api<Skill>(endpoint + '/' + selected),
    enabled: selected !== 'new',
  })
  const action = useMutation({
    mutationFn: async (input: SkillInput | null) => {
      if (input === null) {
        await api<void>(endpoint + '/' + selected, 'DELETE')
        client.removeQueries({ queryKey: ['skills', selected], exact: true })
        setSelected('new')
        await client.invalidateQueries({ queryKey: ['skills'] })
        return 'Skill 已删除'
      }
      const saved = await api<Skill>(selected === 'new' ? endpoint : endpoint + '/' + selected,
        selected === 'new' ? 'POST' : 'PUT', input)
      client.setQueryData(['skills', saved.id], saved)
      setSelected(saved.id)
      await client.invalidateQueries({ queryKey: ['skills'] })
      return 'Skill 已保存'
    },
  })
  function choose(id: number | 'new') {
    action.reset()
    setSelected(id)
  }
  const current = selected === 'new' ? emptySkill : detail.data
  return <>
    <Feedback loading={catalog.isLoading} error={catalog.error} />
    <div className="settings-grid">
      <aside className="settings-sidebar" aria-label="已保存的 Skills">
        <button className="new-chat" disabled={action.isPending} onClick={() => choose('new')}><Plus size={16} />新建 Skill</button>
        {catalog.data?.map((skill) => <button type="button" key={skill.id} disabled={action.isPending}
          className={'settings-row' + (selected === skill.id ? ' active' : '')}
          aria-pressed={selected === skill.id} onClick={() => choose(skill.id)}>
          <span>{skill.name}</span>
        </button>)}
      </aside>
      <div>
        <Feedback loading={selected !== 'new' && detail.isLoading} error={detail.error || action.error}>
          {action.data && <span role="status">{action.data}</span>}
        </Feedback>
        {current && <SkillForm key={selected + ':' + ('updated_at' in current ? current.updated_at : '')}
          value={current} busy={action.isPending} save={(input) => action.mutate(input)}
          remove={selected !== 'new' ? async () => {
            const result = await openDialog({
              title: '删除 Skill', description: '删除「' + current.name + '」？', action: '删除', danger: true,
            })
            if (result !== null) action.mutate(null)
          } : undefined} />}
      </div>
    </div>
  </>
}

function SkillForm({ value, busy, save, remove }: {
  value: SkillInput
  busy: boolean
  save: (value: SkillInput) => void
  remove?: () => void
}) {
  const [form, setForm] = useState<SkillInput>({
    name: value.name, description: value.description, content: value.content,
  })
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!busy) save(form)
  }
  return <form className="form-card skill-form" onSubmit={submit}>
    <div className="form-heading"><h2>{remove ? '编辑 Skill' : '新建 Skill'}</h2></div>
    <label>名称<input required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
    <label>简介<textarea required rows={3} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></label>
    <p className="capability-hint">简介会在新会话的系统提示词中展示给模型。</p>
    <label>完整指南（Markdown）<textarea required rows={13} value={form.content} onChange={(event) => setForm({ ...form, content: event.target.value })} /></label>
    <div className="form-actions">
      <button className="primary" disabled={busy} type="submit"><Save size={15} />保存</button>
      {remove && <button type="button" disabled={busy} onClick={remove}><Trash2 size={15} />删除</button>}
    </div>
  </form>
}
