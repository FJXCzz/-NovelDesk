import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { MarkdownContent } from '../src/shared/components/MarkdownContent'

describe('共用 Markdown 渲染', () => {
  it('渲染标题、强调、引用、列表和普通换行', () => {
    const html = renderToStaticMarkup(<MarkdownContent text={'## 人物设定\n\n**主角**\n第二行\n\n> 引用\n\n- 人物一\n- 人物二'} />)
    expect(html).toContain('<h2>人物设定</h2>')
    expect(html).toContain('<strong>主角</strong><br/>')
    expect(html).toContain('<blockquote>')
    expect(html).toContain('<li>人物一</li>')
  })

  it('渲染 GFM 表格、删除线及任务列表', () => {
    const html = renderToStaticMarkup(<MarkdownContent text={'| 岔路口 | 选项 |\n| --- | --- |\n| 阵营 | 敌对阵营 |\n\n~~废弃~~\n\n- [x] 完成'} />)
    expect(html).toContain('class="markdown-table-scroll"')
    expect(html).toContain('<table>')
    expect(html).toContain('<th>岔路口</th>')
    expect(html).toContain('<td>敌对阵营</td>')
    expect(html).toContain('<del>废弃</del>')
    expect(html).toContain('type="checkbox"')
    expect(html).toContain('disabled=""')
  })

  it('外部链接在新页打开，原始 HTML 不执行', () => {
    const html = renderToStaticMarkup(<MarkdownContent text={'[链接](https://example.com)\n\n<script>alert(1)</script>'} />)
    expect(html).toContain('target="_blank"')
    expect(html).toContain('rel="noopener noreferrer"')
    expect(html).not.toContain('<script>')
  })
})
