import { memo, useId } from 'react'
import Markdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkBreaks from 'remark-breaks'
import './markdown.css'

const components: Components = {
  // 让宽表格在自己的区域内滚动，不撑宽工作区的分栏。
  table: ({ node: _node, ...props }) => <div className="markdown-table-scroll" role="region" aria-label="Markdown 表格" tabIndex={0}>
    <table {...props} />
  </div>,
  a: ({ node: _node, href, ...props }) => <a {...props} href={href}
    {...(href?.startsWith('#') ? {} : { target: '_blank', rel: 'noopener noreferrer' })} />,
}

/** 只渲染原始文本，不将解析结果写回草稿或聊天记录，也不执行原始 HTML。 */
export const MarkdownContent = memo(function MarkdownContent({ text, className = '' }: {
  text: string; className?: string
}) {
  const id = useId()
  return <div className={'markdown-content ' + className}>
    <Markdown remarkPlugins={[remarkGfm, remarkBreaks]} components={components}
      remarkRehypeOptions={{ clobberPrefix: `user-content-${id}-` }}>{text}</Markdown>
  </div>
})
