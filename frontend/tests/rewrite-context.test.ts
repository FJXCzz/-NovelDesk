import { expect, it } from 'vitest'
import { rewriteContext } from '../src/features/canvas/rewriteContext'

it('正文改写只取选区两侧各 1200 字符', () => {
  const content = '前'.repeat(1400) + '原句' + '后'.repeat(1300)
  expect(rewriteContext('prose', { content }, { start: 1400, end: 1402 }))
    .toBe('前文\n' + '前'.repeat(1200) + '\n\n后文\n' + '后'.repeat(1200))
})

it('章纲改写保留标题和整份大纲', () => {
  expect(rewriteContext('chapter_outline', { title: '相遇', outline: '雨夜入城' }, { start: 0, end: 2 }))
    .toBe('相遇\n\n雨夜入城')
})
