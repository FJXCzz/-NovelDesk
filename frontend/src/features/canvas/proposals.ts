import { kinds, type Draft, type DraftData, type Kind } from '../../shared/types'
import { type ProposalEvent } from '../chat/stream'

function draftLabel(kind: Kind, data: DraftData) {
  if (data.name) return data.name
  const ordinal = data.position ? '第 ' + data.position + (kind === 'volume_outline' ? ' 卷' : ' 章') : ''
  return [ordinal, data.title, kinds[kind]].filter(Boolean).join(' · ')
}

export function updateProposals(drafts: Draft[], event: ProposalEvent): Draft[] {
  const { proposal_id: proposalId, kind } = event
  const candidate = (itemIndex: number, data: DraftData = {}, status: Draft['status'] = 'streaming'): Draft => ({
    key: proposalId + ':' + itemIndex,
    kind,
    proposalId,
    itemIndex,
    data,
    status,
    label: draftLabel(kind, data),
  })
  const batch = drafts.filter((draft) => draft.proposalId === proposalId)
  if (event.phase === 'start') return batch.length ? drafts : [...drafts, candidate(0)]
  if (event.phase === 'failed') {
    return drafts.map((draft) => draft.proposalId === proposalId && draft.status === 'streaming'
      ? { ...draft, status: 'failed', error: event.message } : draft)
  }
  if (batch.some((draft) => draft.status !== 'streaming')) return drafts

  if (event.phase === 'ready') {
    // 让正式结果覆盖预览文本，同时保留打开中的标签键。
    const complete = event.items.map((item) => ({
      ...candidate(item.item_index, item.data, 'ready'),
      target: item.target,
    }))
    const first = drafts.findIndex((draft) => draft.proposalId === proposalId)
    const others = drafts.filter((draft) => draft.proposalId !== proposalId)
    return first < 0 ? [...others, ...complete] : [...others.slice(0, first), ...complete, ...others.slice(first)]
  }

  const index = drafts.findIndex((draft) => draft.proposalId === proposalId && draft.itemIndex === event.item_index)
  const previous = drafts[index] ?? candidate(event.item_index)
  const { update } = event
  const data = update.op === 'append_text'
    ? { ...previous.data, [update.field]: (previous.data[update.field] ?? '') + update.text }
    : update.data
  const next = { ...previous, data, label: draftLabel(kind, data) }
  return index < 0 ? [...drafts, next] : drafts.map((draft, i) => i === index ? next : draft)
}


// 一次连接可能产生多份候选，只结束本次仍在生成的稿件。
export function finishProposals(drafts: Draft[], ids: Set<string>): Draft[] {
  return drafts.map((draft) =>
    draft.status === 'streaming' && draft.proposalId && ids.has(draft.proposalId)
      ? { ...draft, status: 'failed', error: '生成连接已中断。' } : draft)
}
