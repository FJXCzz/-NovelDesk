import { expect, it } from 'vitest'
import { closeTab, openTab } from '../src/features/workspace/editorTabs'
import { finishProposals } from '../src/features/canvas/proposals'
import type { Draft } from '../src/shared/types'

it('重复打开标签不复制，关闭活动标签后选中相邻稿件', () => {
  const view = { id: 1, tabs: ['a', 'b'], active: 'a' }
  const next = openTab(view, 'b')
  expect(next.tabs).toEqual(['a', 'b'])
  expect(closeTab(next, 'b')).toEqual({ ...view, tabs: ['a'] })
  expect(view.active).toBe('a')
})

it('流结束只影响本次尚未完成的稿件', () => {
  const drafts: Draft[] = ['a', 'b', 'c'].map((key) => ({
    key, proposalId: key, kind: 'overview', label: key, data: {}, status: key === 'c' ? 'ready' : 'streaming',
  }))
  const next = finishProposals(drafts, new Set(['a', 'c']))
  expect(next.map((draft) => draft.status)).toEqual(['failed', 'streaming', 'ready'])
  expect(drafts[0].status).toBe('streaming')
})
