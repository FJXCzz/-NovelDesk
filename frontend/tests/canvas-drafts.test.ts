import { describe, expect, it, vi, afterEach } from 'vitest'
import { draftAttachment, saveDraft, updateAfterSave } from '../src/features/canvas/canvas-drafts'
import type { Draft } from '../src/shared/types'

const draft: Draft = {
  key: 'proposal:0', kind: 'chapter_outline', label: '第一章',
  data: { position: 1, outline: '起始' }, proposalId: 'proposal', itemIndex: 0,
  status: 'ready', target: { volume_id: 7 },
}

afterEach(() => vi.unstubAllGlobals())

describe('canvas persistence', () => {
  it('uses the proposed volume only when building a new chapter and keeps other candidates linked', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ id: 13, volume_id: 7 }), { status: 201 }))
    vi.stubGlobal('fetch', fetch)
    const saved = await saveDraft(2, draft, draft.data, {})
    const [path, init] = fetch.mock.calls[0]
    expect(path).toBe('/api/novels/2/chapters')
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body)).toEqual({ position: 1, outline: '起始', title: '', volume_id: 7 })
    const other = { ...draft, key: 'next:0', proposalId: 'next' }
    expect(updateAfterSave([draft, other], saved).map((candidate) => candidate.target)).toEqual([
      { chapter_id: 13, volume_id: 7 }, { chapter_id: 13, volume_id: 7 },
    ])
  })

  it('keeps a previously filed chapter in its own volume on an ordinary patch', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ id: 13, volume_id: 12 })))
    vi.stubGlobal('fetch', fetch)
    const existing = { ...draft, target: { chapter_id: 13, volume_id: 7 } }
    const saved = await saveDraft(2, existing, draft.data, {})
    const [path, init] = fetch.mock.calls[0]
    expect(path).toBe('/api/novels/2/chapters/13')
    expect(init.method).toBe('PATCH')
    expect(JSON.parse(init.body)).not.toHaveProperty('volume_id')
    expect(saved.target?.volume_id).toBe(12)
  })

  it('includes current text on an unsaved draft reference', () => {
    expect(draftAttachment(draft, { ...draft.data, outline: '新草稿' })).toMatchObject({
      kind: 'chapter_outline', draft: { proposal_id: 'proposal', item_index: 0 }, content: '新草稿',
    })
  })
})
