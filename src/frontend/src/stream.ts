import { checkResponse } from './api'
import { kinds, type Draft, type DraftData, type Kind, type Target } from './types'

type Item = { item_index: number; data: DraftData; target?: Target }
type Proposal = { type: 'canvas_proposal'; kind: Kind; proposal_id: string }
export type ProposalEvent = Proposal & (
  { phase: 'start' } | { phase: 'ready'; items: Item[] } | { phase: 'failed'; message: string } |
  { phase: 'delta'; item_index: number; update:
    { op: 'append_text'; field: 'overview' | 'outline' | 'content'; text: string } |
    { op: 'preview_item'; data: DraftData }
  }
)
export type ChatEvent = ProposalEvent | { type: 'conversation'; conversation_id: string } |
  { type: 'text'; text: string } | { type: 'done' } | { type: 'error'; message: string }

export function extractEvents(input: string): { events: ChatEvent[]; rest: string } {
  const events: ChatEvent[] = []
  let start = 0
  for (const match of input.matchAll(/\r?\n\r?\n/g)) {
    const data = input.slice(start, match.index).split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).replace(/^ /, ''))
      .join('\n')
    if (data) events.push(JSON.parse(data) as ChatEvent)
    start = match.index + match[0].length
  }
  return { events, rest: input.slice(start) }
}

export async function streamChat(
  path: string,
  body: unknown,
  onEvent: (event: ChatEvent) => void,
  signal: AbortSignal,
) {
  const response = await checkResponse(await fetch('/api' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    body: JSON.stringify(body),
    signal,
  }))
  if (!response.body || !response.headers.get('content-type')?.includes('text/event-stream')) {
    throw new Error('没有收到聊天事件流。')
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  let started = false
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      const { events, rest } = extractEvents(buffer + value)
      buffer = rest
      for (const event of events) {
        if (event.type === 'error') {
          onEvent(event)
          throw new Error(event.message)
        }
        if (!started) {
          if (event.type !== 'conversation' || !event.conversation_id) throw new Error('聊天流缺少会话信息。')
          started = true
        } else if (event.type === 'conversation') {
          throw new Error('聊天流重复发送了会话信息。')
        }
        onEvent(event)
        if (event.type === 'done') return
      }
    }
    throw new Error('连接在回复完成前中断。')
  } finally {
    await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
}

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
