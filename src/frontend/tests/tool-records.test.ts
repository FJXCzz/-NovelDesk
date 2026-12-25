import { expect, it } from 'vitest'
import { appendChatEvent, finishChat } from '../src/features/chat/stream'
import type { Message } from '../src/shared/types'

const start = { type: 'tool_call', phase: 'start', call_id: 'a', name: 'load_skill', args: { skill_id: 1 } } as const
const done = { type: 'tool_call', phase: 'completed', call_id: 'a', name: 'load_skill', result: '指南' } as const
const initial: Message[] = [{ role: 'user', text: '问题' }, { role: 'assistant', text: '' }]

it('merges progress and out-of-order results without losing assistant text', () => {
  let rows = appendChatEvent(initial, { type: 'text', text: '先看' })
  rows = appendChatEvent(rows, { ...start, phase: 'generating' })
  rows = appendChatEvent(rows, start)
  rows = appendChatEvent(rows, { ...start, call_id: 'b' })
  rows = appendChatEvent(rows, { ...done, call_id: 'b', phase: 'failed' })
  rows = appendChatEvent(rows, done)
  rows = appendChatEvent(rows, { type: 'text', text: '完成' })
  expect(rows.map((row) => row.role)).toEqual(['user', 'assistant', 'tool', 'tool', 'assistant'])
  expect(rows[2]).toMatchObject({ status: 'completed', args: start.args, result: '指南' })
  expect(rows[3]).toMatchObject({ status: 'failed', call_id: 'b' })
})

it('settles incomplete calls and keeps previous turns intact when IDs repeat', () => {
  const first = finishChat(appendChatEvent(initial, start))
  const next = appendChatEvent([...first, ...initial], start)
  expect(next).toHaveLength(4)
  expect(next[1]).toMatchObject({ status: 'interrupted' })
  expect(next[3]).toMatchObject({ status: 'running' })
})
