import { afterEach, describe, expect, it, vi } from 'vitest'
import { updateProposals } from '../src/features/canvas/proposals'
import { extractEvents, streamChat, type ChatEvent, type ProposalEvent } from '../src/features/chat/stream'

const signal = new AbortController().signal
const body = { text: '写一章' }
const conversation = { type: 'conversation', conversation_id: 'thread' } as const

function frame(event: ChatEvent) {
  return 'data: ' + JSON.stringify(event) + '\n\n'
}

function mockResponse(contents: string, chunkSize: number) {
  const encoded = new TextEncoder().encode(contents)
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (let cursor = 0; cursor < encoded.length; cursor += chunkSize) {
        controller.enqueue(encoded.slice(cursor, cursor + chunkSize))
      }
      controller.close()
    },
  })
  vi.stubGlobal('fetch', vi.fn(async () => new Response(stream, {
    headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
  })))
}

afterEach(() => vi.unstubAllGlobals())

describe('聊天 SSE', () => {
  it('解析多条记录并保留末尾未完成的 CRLF 记录', () => {
    const firstHalf = 'data: {"type":"text","text":"未'
    const initial = extractEvents(
      ': heartbeat\r\n\r\n' + frame(conversation).replaceAll('\n', '\r\n') + firstHalf,
    )
    expect(initial.events).toEqual([conversation])
    expect(initial.rest).toBe(firstHalf)
    const final = extractEvents(initial.rest + '完"}\r\n\r\n' + frame({ type: 'done' }))
    expect(final.events).toEqual([{ type: 'text', text: '未完' }, { type: 'done' }])
    expect(final.rest).toBe('')
  })

  it('在中文 UTF-8 字符被网络分块切开时保留完整文本', async () => {
    const events: ChatEvent[] = [conversation, { type: 'text', text: '第一章' }, { type: 'done' }]
    mockResponse(events.map(frame).join(''), 1)
    const receive = vi.fn()
    await streamChat('/novels/1/conversations', body, receive, signal)
    expect(receive.mock.calls.map(([event]) => event)).toEqual(events)
    expect(fetch).toHaveBeenCalledWith('/api/novels/1/conversations', expect.objectContaining({
      method: 'POST', body: JSON.stringify(body),
    }))
  })

  it('将后端 error 与连接提前中断区别处理', async () => {
    mockResponse(frame(conversation) + frame({ type: 'error', message: '生成失败' }), 19)
    const receive = vi.fn()
    await expect(streamChat('/chat', body, receive, signal)).rejects.toThrow('生成失败')
    expect(receive).toHaveBeenLastCalledWith({ type: 'error', message: '生成失败' })
    mockResponse(frame(conversation) + 'data: {"type":', 7)
    await expect(streamChat('/chat', body, receive, signal)).rejects.toThrow('连接在回复完成前中断')
  })
})

describe('流式候选稿', () => {
  const candidate = { type: 'canvas_proposal', kind: 'chapter_outline', proposal_id: 'a' } as const

  it('用 ready 校准同一标签的分块预览且保留对应的章节 ID', () => {
    const events: ProposalEvent[] = [
      { ...candidate, phase: 'start' },
      { ...candidate, phase: 'delta', item_index: 0, update: { op: 'append_text', field: 'outline', text: '旧预览' } },
      { ...candidate, phase: 'start', proposal_id: 'b' },
      { ...candidate, phase: 'ready', items: [
        { item_index: 0, data: { position: 13, outline: '新稿' }, target: { chapter_id: 44 } },
        { item_index: 1, data: { position: 14, outline: '下一章' } },
      ] },
    ]
    const drafts = events.reduce(updateProposals, [])
    expect(drafts.map(({ key, status }) => [key, status])).toEqual([
      ['a:0', 'ready'], ['a:1', 'ready'], ['b:0', 'streaming'],
    ])
    expect(drafts[0]).toMatchObject({ data: { outline: '新稿' }, target: { chapter_id: 44 } })
  })

  it('单批失败只会结束仍在生成的预览', () => {
    const drafts = updateProposals([], { ...candidate, phase: 'start' })
    const error = { ...candidate, phase: 'failed', message: '失败' } as const
    expect(updateProposals(drafts, error)[0]).toMatchObject({ status: 'failed', error: '失败' })
    const finished = updateProposals(drafts, { ...candidate, phase: 'ready', items: [{ item_index: 0, data: {} }] })
    expect(updateProposals(finished, error)).toEqual(finished)
  })
})
