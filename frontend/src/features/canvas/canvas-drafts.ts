import { useRef, useState } from 'react'
import { api, novelPath } from '../../shared/api/client'
import { fieldFor, kinds, type Attachment, type Draft, type DraftData, type Target } from '../../shared/types'

const HISTORY_LIMIT = 40

type History = {
  past: DraftData[]
  data: DraftData
  future: DraftData[]
  revision: number
}

export type DraftSnapshot = History & { dirty: boolean }
type SaveChoices = { card: string; volume: string }
const NO_TARGET_OVERRIDE: SaveChoices = { card: '', volume: '' }

export function useDraftEdits() {
  const [histories, setHistories] = useState<Record<string, History>>({})
  const [choices, setChoices] = useState<Record<string, SaveChoices>>({})
  const [saving, setSaving] = useState<ReadonlySet<string>>(new Set())
  const savingRef = useRef(new Set<string>())

  function snapshot(draft: Draft): DraftSnapshot {
    const history = histories[draft.key] ?? { past: [], data: draft.data, future: [], revision: 0 }
    return { ...history, dirty: history.data !== draft.data || !!choices[draft.key]?.volume }
  }

  function change(draft: Draft, patch: Partial<DraftData>) {
    if (savingRef.current.has(draft.key)) return
    setHistories((current) => {
      const prior = current[draft.key] ?? { past: [], data: draft.data, future: [], revision: 0 }
      if (Object.entries(patch).every(([key, value]) => prior.data[key as keyof DraftData] === value)) return current
      const data = { ...prior.data, ...patch }
      const past = [...prior.past, prior.data].slice(-HISTORY_LIMIT)
      return { ...current, [draft.key]: { past, data, future: [], revision: prior.revision + 1 } }
    })
  }

  function travel(draft: Draft, direction: 'undo' | 'redo') {
    if (savingRef.current.has(draft.key)) return
    setHistories((current) => {
      const prior = current[draft.key]
      const backward = direction === 'undo'
      const data = prior && (backward ? prior.past.at(-1) : prior.future.at(-1))
      if (!prior || !data) return current
      const past = backward ? prior.past.slice(0, -1) : [...prior.past, prior.data]
      const future = backward ? [...prior.future, prior.data] : prior.future.slice(0, -1)
      return { ...current, [draft.key]: { past, data, future, revision: prior.revision + 1 } }
    })
  }

  function targetChoices(key: string) {
    return choices[key] ?? NO_TARGET_OVERRIDE
  }

  function chooseTarget(key: string, patch: Partial<SaveChoices>) {
    if (savingRef.current.has(key)) return
    setChoices((current) => ({ ...current, [key]: { ...NO_TARGET_OVERRIDE, ...current[key], ...patch } }))
  }

  function clearTargets(key: string) {
    setChoices((current) => {
      if (!(key in current)) return current
      const next = { ...current }
      delete next[key]
      return next
    })
  }

  function remove(keys: ReadonlySet<string>) {
    function withoutRemoved<T>(current: Record<string, T>) {
      const next = { ...current }
      for (const key of keys) delete next[key]
      return next
    }
    setChoices(withoutRemoved)
    setHistories(withoutRemoved)
  }

  // 所有视图共用这把锁，队列中尚未开始请求的草稿也要保护。
  const batching = useRef(false)
  function startBatch(keys: string[]) {
    if (batching.current || savingRef.current.size || !keys.length) return false
    batching.current = true
    savingRef.current = new Set(keys)
    setSaving(new Set(keys))
    return true
  }

  function finishBatch() {
    batching.current = false
    savingRef.current.clear()
    setSaving(new Set())
  }

  function startSave(key: string) {
    if (batching.current) return false
    if (savingRef.current.has(key)) return false
    savingRef.current.add(key)
    setSaving(new Set(savingRef.current))
    return true
  }

  function finishSave(key: string) {
    savingRef.current.delete(key)
    setSaving(new Set(savingRef.current))
  }

  return { snapshot, change, travel, remove, targetChoices, chooseTarget, clearTargets, startSave, finishSave, startBatch, finishBatch, saving }
}

export function saveOptions({ card, volume }: SaveChoices) {
  return {
    cardId: card ? Number(card) : undefined,
    volumeId: volume === 'none' ? null : volume ? Number(volume) : undefined,
  }
}

export function officialId(draft: Draft): number | undefined {
  if (draft.kind === 'setting_card') return draft.target?.card_id
  if (draft.kind === 'volume_outline') return draft.target?.volume_id
  if (draft.kind === 'overview') return draft.target?.novel_id
  return draft.target?.chapter_id
}

export function groupKey(draft: Draft): string {
  const id = officialId(draft)
  if (draft.kind === 'overview') return 'overview'
  if (draft.kind !== 'setting_card' && draft.data.position) return `${draft.kind}:position:${draft.data.position}`
  if (id) return `${draft.kind}:id:${id}`
  return draft.key
}

export function draftTitle(draft: Draft, data = draft.data) {
  if (draft.kind === 'overview') return kinds.overview
  if (draft.kind === 'setting_card') return data.name || draft.label
  if (!data.position) return data.title || draft.label
  const unit = draft.kind === 'volume_outline' ? '卷' : '章'
  return [`第 ${data.position} ${unit}`, data.title, kinds[draft.kind]].filter(Boolean).join(' · ')
}

export function updateAfterSave(drafts: Draft[], saved: Draft): Draft[] {
  return drafts.map((draft) => {
    if (draft.key === saved.key) return saved
    // 同一章或卷的其他候选在首次建档后可以更新这份正式资料。
    if (!draft.proposalId || !saved.data.position || !officialId(saved) || officialId(draft) ||
      !['chapter_outline', 'volume_outline'].includes(saved.kind) || groupKey(draft) !== groupKey(saved)) return draft
    return { ...draft, target: { ...draft.target, ...saved.target } }
  })
}

export async function saveDraft(novelId: number, draft: Draft, data: DraftData, options: {
  cardId?: number
  volumeId?: number | null
}): Promise<Draft> {
  const root = novelPath(novelId)
  const target: Target = { ...draft.target }

  if (draft.kind === 'overview') {
    await api(root, 'PATCH', { overview: data.overview ?? '' })
    target.novel_id = novelId
  } else if (draft.kind === 'prose') {
    if (!target.chapter_id) throw new Error('请先在资料栏创建目标章节。')
    await api(`${root}/chapters/${target.chapter_id}`, 'PATCH', { content: data.content ?? '' })
  } else if (draft.kind === 'setting_card') {
    const name = data.name?.trim()
    if (!name) throw new Error('请填写设定卡名称。')
    const id = options.cardId ?? target.card_id
    const payload = { name, default_load: data.default_load ?? false, kind: data.kind ?? 'other', description: data.description ?? '', current_state: data.current_state ?? {} }
    const saved = await api<{ id: number }>(id ? `${root}/setting-cards/${id}` : `${root}/setting-cards`, id ? 'PATCH' : 'POST', payload)
    target.card_id = saved.id
  } else {
    if (!Number.isInteger(data.position) || (data.position ?? 0) < 1) throw new Error('请填写大于 0 的整数序号。')
    const body = { position: data.position, title: data.title ?? '', outline: data.outline ?? '' }
    if (draft.kind === 'volume_outline') {
      const id = target.volume_id
      const saved = await api<{ id: number }>(id ? `${root}/volumes/${id}` : `${root}/volumes`, id ? 'PATCH' : 'POST', body)
      target.volume_id = saved.id
    } else {
      const id = target.chapter_id
      const volumeId = options.volumeId !== undefined ? options.volumeId : id ? undefined : target.volume_id
      const payload = volumeId === undefined ? body : { ...body, volume_id: volumeId }
      const saved = await api<{ id: number; volume_id: number | null }>(id ? `${root}/chapters/${id}` : `${root}/chapters`, id ? 'PATCH' : 'POST', payload)
      target.chapter_id = saved.id
      target.volume_id = saved.volume_id ?? undefined
    }
  }

  return { ...draft, data, target, label: draftTitle(draft, data), status: 'saved', error: undefined }
}

export function draftAttachment(draft: Draft, data: DraftData, selectedText?: string): Attachment {
  const primary = data[fieldFor(draft.kind)] ?? ''
  const content = selectedText ?? (draft.kind === 'setting_card'
    ? [
      data.name,
      primary,
      ...Object.entries(data.current_state ?? {}).map(([key, value]) => `${key}：${value}`),
    ].filter(Boolean).join('\n')
    : primary)
  const label = draftTitle(draft, data).slice(0, 200)
  if ([...content].length > 11_750) throw new Error('这份资料较长，请选中需要的片段后再引用。')
  const savedId = officialId(draft)
  if (draft.status === 'saved' && savedId) {
    return {
      kind: draft.kind, label,
      ...(draft.kind === 'overview' ? {} : { resource_id: savedId }),
      ...((selectedText || data !== draft.data) ? { content } : {}),
    }
  }
  return {
    kind: draft.kind, label,
    draft: { proposal_id: draft.proposalId ?? draft.key, item_index: draft.itemIndex ?? 0 },
    content,
  }
}

export type EditHistory = ReturnType<typeof useDraftEdits>
export const stateLabel = { streaming: '生成中', ready: '待保存', failed: '生成中断', saved: '已保存' }
