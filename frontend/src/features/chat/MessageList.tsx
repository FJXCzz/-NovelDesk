import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { BookOpen, ChevronDown, LoaderCircle, Paperclip, X } from 'lucide-react'
import { MarkdownContent } from '../../shared/components/MarkdownContent'
import { ToolCallRecord } from './ToolCallRecord'
import { type Attachment } from '../../shared/types'
import { Feedback } from '../../shared/components/ui'
import { attachmentLabel, MAX_ATTACHMENTS } from './attachments'
import { type ChatView, type ChatQuote } from './useChat'

function readChatQuote(log: HTMLElement, thread: string): ChatQuote | null {
  const selection = window.getSelection()
  const content = selection?.toString().trim()
  if (!selection || selection.rangeCount !== 1 || !content) return null
  const range = selection.getRangeAt(0)
  const start = (range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement)
    ?.closest('.markdown-content')
  const end = (range.endContainer instanceof Element ? range.endContainer : range.endContainer.parentElement)
    ?.closest('.markdown-content')
  const message = start?.closest('article.message')
  if (!start || start !== end || !message || !log.contains(message)) return null

  const rect = range.getBoundingClientRect()
  const top = Math.max(rect.top, log.getBoundingClientRect().top)
  return {
    thread, content,
    label: message.classList.contains('assistant') ? '引用助手回复' : '引用我的消息',
    x: Math.max(8, Math.min(rect.left, window.innerWidth - 140)),
    y: Math.min(window.innerHeight - 40, top >= 48 ? top - 39 : rect.bottom + 6),
  }
}

export function MessageList({
  selected, reply, history, messages, locked, openAttachment,
  attachments, activeQuote, setQuote, addQuote, followOutput,
}: ChatView["log"]) {
  const scroll = useRef<HTMLDivElement>(null)
  const lastShown = useRef<string | null>(selected)
  useLayoutEffect(() => {
    if (lastShown.current !== selected) {
      lastShown.current = selected
      followOutput.current = true
    }
    if (followOutput.current && scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight
  }, [messages, selected])

  useEffect(() => {
    if (!activeQuote) return
    const clear = () => setQuote(null)
    const clearOnSelectionChange = () => {
      if (window.getSelection()?.toString().trim() !== activeQuote.content) clear()
    }
    const clearOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') clear() }
    document.addEventListener('selectionchange', clearOnSelectionChange)
    document.addEventListener('keydown', clearOnEscape)
    window.addEventListener('resize', clear)
    return () => {
      document.removeEventListener('selectionchange', clearOnSelectionChange)
      document.removeEventListener('keydown', clearOnEscape)
      window.removeEventListener('resize', clear)
    }
  }, [activeQuote])

  return <>
    <div ref={scroll} className="chat-log scroll" aria-label="聊天记录"
      onPointerUp={(event) => setQuote(selected ? readChatQuote(event.currentTarget, selected) : null)}
      onKeyUp={(event) => {
        if (event.shiftKey || event.key === 'Shift') {
          setQuote(selected ? readChatQuote(event.currentTarget, selected) : null)
        }
      }}
      onScroll={(event) => {
        const node = event.currentTarget
        followOutput.current = node.scrollHeight - node.scrollTop - node.clientHeight < 64
        if (activeQuote) setQuote(null)
      }}>
      {selected && !reply && <Feedback loading={history.isLoading} error={history.error} />}
      {!messages.length && !selected && <div className="chat-empty">
        <div className="chat-empty-icon"><BookOpen size={26} strokeWidth={1.5} /></div>
        <h2>从一个想法开始</h2>
        <p>构思新故事、梳理大纲，或写下下一章。</p>
      </div>}
      {messages.map((item, index) => item.role === 'tool'
        ? <ToolCallRecord key={`${selected}-${index}-${item.call_id}`} item={item} />
        : <article key={index} className={'message ' + item.role}
        aria-label={item.role === 'user' ? '你的消息' : '助手回复'}>
        {item.role === 'assistant'
          ? (item.text ? <MarkdownContent text={item.text} /> : locked && <span className="thinking"><LoaderCircle className="spin" size={15} />正在生成</span>)
          : <UserMessageBody key={selected ?? "new"} text={item.text} />}
        {!!item.attachments?.length && <div className="chips">{item.attachments.map((attachment, i) =>
          <HistoryAttachment key={i} item={attachment} label={attachmentLabel(attachment, i)} openSource={openAttachment} />)}</div>}
      </article>)}
    </div>
    {activeQuote && createPortal(<button type="button" className="chat-quote-action"
      style={{ left: activeQuote.x, top: activeQuote.y }}
      title={attachments.length >= MAX_ATTACHMENTS ? '本轮引用已满' : undefined}
      disabled={attachments.length >= MAX_ATTACHMENTS}
      onMouseDown={(event) => event.preventDefault()} onClick={() => addQuote(activeQuote)}>
      <Paperclip size={14} />引用到对话
    </button>, document.body)}
  </>
}

function UserMessageBody({ text }: { text: string }) {
  const body = useRef<HTMLDivElement>(null)
  const id = useId()
  const [long, setLong] = useState(false)
  const [expanded, setExpanded] = useState(false)

  useLayoutEffect(() => {
    const node = body.current!
    // 测量完整 Markdown 的实际高度，拖动分栏、图片加载后都重新判断。
    const measure = () => {
      const line = parseFloat(getComputedStyle(node).lineHeight)
      setLong(node.getBoundingClientRect().height > line * 8 + 1)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [text])

  return <>
    <div id={id} className={long && !expanded ? 'user-text-folded' : undefined}>
      <div ref={body} className="user-text"><MarkdownContent text={text} /></div>
    </div>
    {long && <button type="button" className="user-text-toggle" aria-expanded={expanded}
      aria-controls={id} onClick={() => {
        if (expanded) body.current?.closest('article')?.scrollIntoView({ block: 'start' })
        setExpanded(!expanded)
      }}>
      {expanded ? '收起' : '展开全部'}<ChevronDown size={14} className={expanded ? 'rotated' : ''} />
    </button>}
  </>
}

function HistoryAttachment({ item, label, openSource }: {
  item: Attachment; label: string; openSource: (item: Attachment) => void
}) {
  const [anchor, setAnchor] = useState<DOMRect | null>(null)
  const [expanded, setExpanded] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const chip = <><Paperclip size={12} />{label}</>
  useEffect(() => {
    if (!anchor) return
    const hide = () => setAnchor(null)
    window.addEventListener('scroll', hide, true)
    window.addEventListener('resize', hide)
    return () => {
      window.removeEventListener('scroll', hide, true)
      window.removeEventListener('resize', hide)
    }
  }, [anchor])
  useEffect(() => {
    if (expanded) dialog.current?.showModal()
  }, [expanded])

  // 旧消息或仍在发送的资料可能只有定位信息，保持原有跳转行为。
  if (item.content == null) {
    return item.kind === 'chat_quote'
      ? <span className="chat-chip" title="此条历史未保存原文">{chip}</span>
      : <button type="button" className="chat-chip" onClick={() => openSource(item)}>{chip}</button>
  }
  const above = anchor && anchor.top > window.innerHeight / 2
  return <>
    <button type="button" className="chat-chip" aria-haspopup="dialog"
      onPointerEnter={(event) => {
        if (event.pointerType === 'mouse') setAnchor(event.currentTarget.getBoundingClientRect())
      }}
      onPointerLeave={() => setAnchor(null)}
      onClick={() => { setAnchor(null); setExpanded(true) }}>
      {chip}
    </button>
    {anchor && createPortal(<div className="snapshot-tip" role="tooltip" style={{
      left: Math.max(12, Math.min(anchor.left, window.innerWidth - 384)),
      ...(above ? { bottom: window.innerHeight - anchor.top + 6 } : { top: anchor.bottom + 6 }),
    }}>
      <strong>发送时的引用 · 点击查看全文</strong>
      <div>{item.content.slice(0, 350) || '（空内容）'}</div>
    </div>, document.body)}
    {expanded && createPortal(<dialog ref={dialog} className="app-dialog snapshot-dialog"
      aria-labelledby={titleId} onClose={() => setExpanded(false)}>
      <header>
        <h2 id={titleId}>{label}</h2>
        <button type="button" aria-label="关闭" onClick={() => dialog.current?.close()}><X size={16} /></button>
      </header>
      <section><MarkdownContent text={item.content || '（空内容）'} /></section>
      <footer>
        <small>发送时的引用快照</small>
        {item.kind !== 'chat_quote' && <button type="button" onClick={() => {
          dialog.current?.close()
          openSource(item)
        }}>{item.draft ? '打开画布稿件' : '打开当前资料'}</button>}
      </footer>
    </dialog>, document.body)}
  </>
}
