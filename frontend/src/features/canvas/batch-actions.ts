import { errorText } from '../../shared/api/client'
import type { Draft, DraftData, Kind } from '../../shared/types'
import { draftTitle, officialId, saveDraft, saveOptions, type EditHistory } from './canvas-drafts'

type Entry = { draft: Draft; data: DraftData; options: ReturnType<typeof saveOptions> }

// 用编辑后的序号和用户选定的保存目标判断冲突。同名新卡允许独立建档。
function targets({ draft, data, options }: Entry) {
  if (draft.kind === 'overview') return ['overview']
  const id = options.cardId ?? officialId(draft)
  const keys = id ? ['id:' + id] : []
  if ((draft.kind === 'volume_outline' || draft.kind === 'chapter_outline') && data.position) {
    keys.push('position:' + data.position)
  }
  return keys
}

export function planBatch(kind: Kind, drafts: Draft[], edits: Pick<EditHistory, 'snapshot' | 'targetChoices' | 'saving'>) {
  const clean: string[] = []
  const pending: Entry[] = []
  const counts = new Map<string, number>()
  for (const draft of drafts) {
    if (draft.kind !== kind || edits.saving.has(draft.key)) continue
    if (draft.status !== 'ready' && draft.status !== 'saved') continue
    const { data, dirty } = edits.snapshot(draft)
    if (draft.status === 'saved' && !dirty) {
      clean.push(draft.key)
      continue
    }
    const entry = { draft, data, options: saveOptions(edits.targetChoices(draft.key)) }
    pending.push(entry)
    for (const key of targets(entry)) counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const conflicts: Entry[] = []
  const queue: Entry[] = []
  for (const item of pending) {
    const duplicate = targets(item).some((key) => (counts.get(key) ?? 0) > 1)
    if (duplicate) conflicts.push(item)
    else queue.push(item)
  }
  return { queue, conflicts, clean }
}

export async function saveBatch(novelId: number, queue: Entry[], onSaved: (saved: Draft) => void) {
  const failures: string[] = []
  for (const { draft, data, options } of queue) {
    let saved: Draft
    try {
      saved = await saveDraft(novelId, draft, data, options)
    } catch (error) {
      failures.push(draftTitle(draft, data) + '：' + errorText(error))
      continue
    }
    onSaved(saved)
  }
  return failures
}
