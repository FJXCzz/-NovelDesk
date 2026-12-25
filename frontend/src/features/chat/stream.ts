import { checkResponse } from '../../shared/api/client'
import { type DraftData, type Kind, type Target, type Message, type ToolFields, type ToolRecord } from '../../shared/types'

type Item = { item_index: number; data: DraftData; target?: Target }
type Proposal = { type: 'canvas_proposal'; kind: Kind; proposal_id: string }
export type ProposalEvent = Proposal & (
  { phase: 'start' } | { phase: 'ready'; items: Item[] } | { phase: 'failed'; message: string } |
  { phase: 'delta'; item_index: number; update:
    { op: 'append_text'; field: 'overview' | 'outline' | 'content'; text: string } |
    { op: 'preview_item'; data: DraftData }
  }
)
export type ToolEvent = ToolFields & { type: 'tool_call'; phase: 'generating' | 'start' | 'completed' | 'failed' }
export type ChatEvent = ToolEvent | ProposalEvent | { type: 'conversation'; conversation_id: string } |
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

// 文本只合并到相邻的助手消息。并行工具按调用位置展示，回执顺序不影响排列。
export function appendChatEvent(messages: Message[], event: ToolEvent | { type: 'text'; text: string }): Message[] {
  const last = messages.at(-1)
  if (event.type === 'text') {
    if (last?.role === 'assistant') return [...messages.slice(0, -1), { ...last, text: last.text + event.text }]
    return [...messages, { role: 'assistant', text: event.text }]
  }
  const next = last?.role === 'assistant' && !last.text ? messages.slice(0, -1) : [...messages]
  let index = next.length - 1
  while (index >= 0) {
    const row = next[index]
    if (row.role === 'user') { index = -1; break }
    if (row.role === 'tool' && row.call_id === event.call_id) break
    index--
  }
  const previous = next[index]
  const { type, phase, ...fields } = event
  const record: ToolRecord = {
    ...(previous?.role === 'tool' ? previous : {}), ...fields,
    name: fields.name || (previous?.role === 'tool' ? previous.name : ''),
    role: 'tool', status: phase === 'start' ? 'running' : phase,
  }
  if (index >= 0) next[index] = record
  else next.push(record)
  return next
}

export function finishChat(messages: Message[]): Message[] {
  return messages.filter((item) => item.role === 'tool' || item.text).map((item) =>
    item.role === 'tool' && (item.status === 'running' || item.status === 'generating')
      ? { ...item, status: 'interrupted' } : item)
}
