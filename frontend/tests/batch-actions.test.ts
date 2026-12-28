import { afterEach, expect, it, vi } from 'vitest'
import { planBatch, saveBatch } from '../src/features/canvas/batch-actions'
import { removeTabs } from '../src/features/workspace/editorTabs'
import type { Draft } from '../src/shared/types'

function chapter(position: number, patch: Partial<Draft> = {}): Draft {
  return { key: String(position), kind: 'chapter_outline', data: { position }, label: '章纲', status: 'ready', ...patch }
}

const edits = {
  saving: new Set(['7']),
  snapshot: (draft: Draft) => ({
    data: draft.key === '2' ? { position: 8, outline: '编辑后' } : draft.data,
    past: [], future: [], revision: 0, dirty: draft.key === '2',
  }),
  targetChoices: (key: string) => ({ card: key === 'select' ? '13' : '', volume: key === '2' ? 'none' : '' }),
}

afterEach(() => vi.unstubAllGlobals())

it('按类别划分可保存和可清除的草稿，保留修改、失败、生成中和保存中的内容', () => {
  const { clean, queue } = planBatch('chapter_outline', [
    chapter(1, { status: 'saved' }), chapter(2, { status: 'saved' }), chapter(3),
    chapter(4, { kind: 'prose', status: 'saved' }), chapter(5, { status: 'failed' }),
    chapter(6, { status: 'streaming' }), chapter(7, { status: 'saved' }), chapter(9, { kind: 'volume_outline' }),
  ], edits)
  expect(clean).toEqual(['1'])
  expect(queue.map((entry) => entry.draft.key)).toEqual(['2', '3'])
  expect(queue[0]).toMatchObject({ data: { position: 8, outline: '编辑后' }, options: { volumeId: null } })
})

it('按修改后的序号和已有主键跳过所有冲突版本', () => {
  const target = { chapter_id: 11 }
  const plan = planBatch('chapter_outline', [chapter(2), chapter(8), chapter(3, { target }), chapter(4, { target }), chapter(5)], edits)
  expect(plan.conflicts).toHaveLength(4)
  expect(plan.queue.map((item) => item.draft.key)).toEqual(['5'])
  const versions = [chapter(1, { kind: 'prose', target }), chapter(3, { kind: 'prose', target })]
  expect(planBatch('prose', versions, edits).queue).toHaveLength(0)
})

it('识别手动选中的覆盖目标，允许新建同名卡', () => {
  const card = chapter(1, { kind: 'setting_card', data: { name: '林舟' } })
  const plan = planBatch('setting_card', [
    card, { ...card, key: 'new' }, { ...card, key: 'select' }, { ...card, key: 'existing', target: { card_id: 13 } },
  ], edits)
  expect(plan.conflicts.map((item) => item.draft.key)).toEqual(['select', 'existing'])
  expect(plan.queue).toHaveLength(2)
})

it('串行请求，中间一份失败时仍保存后续稿件', async () => {
  let active = 0
  let peak = 0
  const calls: number[] = []
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    const { position } = JSON.parse(String(init.body))
    calls.push(position)
    peak = Math.max(peak, ++active)
    await Promise.resolve()
    active--
    return position === 4 ? new Response('{"detail":"章序冲突"}', { status: 409 }) : Response.json({ id: position })
  })
  const { queue } = planBatch('chapter_outline', [chapter(1), chapter(4), chapter(6)], edits)
  const saved: string[] = []
  const errors = await saveBatch(10, queue, (draft) => saved.push(draft.key))
  expect(peak).toBe(1)
  expect(calls).toEqual([1, 4, 6])
  expect(errors).toEqual([expect.stringContaining('章序冲突')])
  expect(saved).toEqual(['1', '6'])
})

it('多视图清除相同标签后保留相邻稿件，空视图取消选中', () => {
  expect(removeTabs([
    { id: 1, tabs: ['a', 'b', 'c'], active: 'b' },
    { id: 2, tabs: ['b'], active: 'b' },
  ], new Set(['a', 'b']))).toEqual([
    { id: 1, tabs: ['c'], active: 'c' },
    { id: 2, tabs: [], active: null },
  ])
})
