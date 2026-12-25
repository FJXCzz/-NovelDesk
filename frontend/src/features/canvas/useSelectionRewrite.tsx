import { useRef, useState } from 'react'
import { LoaderCircle, Sparkles, X } from 'lucide-react'
import { api, novelPath } from '../../shared/api/client'
import { fieldFor, type Draft, type Novel } from '../../shared/types'
import { Feedback, IconButton } from '../../shared/components/ui'
import { type DraftSnapshot, type EditHistory } from './canvas-drafts'
import { rewriteContext } from './rewriteContext'

type Selection = { start: number; end: number; original: string; revision: number; top: number }
type Rewrite = { selection: Selection; replacement: string }

// 选区记录修订号和原文。请求发出前和应用建议前各检查一次。
export function useSelectionRewrite(
  novel: Novel, draft: Draft, edits: EditHistory, snapshot: DraftSnapshot, editing: boolean, saving: boolean,
) {
  const data = snapshot.data
  const field = fieldFor(draft.kind)
  const text = data[field] ?? ''
  const [selection, setSelection] = useState<Selection | null>(null)
  const [instruction, setInstruction] = useState('')
  const [rewrite, setRewrite] = useState<Rewrite | null>(null)
  const [rewriting, setRewriting] = useState(false)
  const [rewriteError, setRewriteError] = useState<unknown>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  function collectSelection(node: HTMLTextAreaElement) {
    if (!editing || saving || rewriting || rewrite) return
    const start = node.selectionStart
    const end = node.selectionEnd
    const original = node.value.slice(start, end)
    setSelection(original.trim() ? {
      start, end, original, revision: snapshot.revision, top: selectionTop(node, end),
    } : null)
    setRewriteError(null)
  }

  function closeRewrite() {
    if (rewriting) return
    setSelection(null)
    setRewrite(null)
    setInstruction('')
    setRewriteError(null)
  }

  function isCurrent(region: Selection) {
    return region.revision === snapshot.revision && text.slice(region.start, region.end) === region.original
  }

  async function requestRewrite() {
    if (!selection || !instruction.trim() || rewriting) return
    if (!isCurrent(selection)) {
      setRewriteError(new Error('这份稿件已修改，请重新选中要改写的内容。'))
      return
    }
    setRewriting(true)
    setRewriteError(null)
    try {
      const response = await api<{ replacement_text: string }>(novelPath(novel.id) + '/rewrite', 'POST', {
        instruction: instruction.trim(),
        selected_text: selection.original,
        context: rewriteContext(draft.kind, data, selection),
      })
      setRewrite({ selection, replacement: response.replacement_text })
    } catch (cause) {
      setRewriteError(cause)
    } finally {
      setRewriting(false)
    }
  }

  function applyRewrite() {
    if (!rewrite) return
    const { selection: region, replacement } = rewrite
    if (!isCurrent(region)) {
      setRewriteError(new Error('原选区已改变，请重新选择。'))
      return
    }
    edits.change(draft, { [field]: text.slice(0, region.start) + replacement + text.slice(region.end) })
    closeRewrite()
    window.requestAnimationFrame(() => {
      input.current?.focus()
      input.current?.setSelectionRange(region.start + replacement.length, region.start + replacement.length)
    })
  }

  const popover = selection && editing && <div className="rewrite-popover" style={{ top: selection.top }}>
    <div className="rewrite-title"><Sparkles size={15} /><strong>AI 改写选区</strong><IconButton label="关闭改写" onClick={closeRewrite} disabled={rewriting}><X size={15} /></IconButton></div>
    {rewrite ? <>
      <div className="rewrite-comparison">
        <div><small>原文</small><p>{rewrite.selection.original}</p></div>
        <div><small>改写建议</small><p>{rewrite.replacement || '删除选中文字'}</p></div>
      </div>
      {!isCurrent(rewrite.selection) && <small>这份稿件有新的改动。请重新选择选区。</small>}
      <div className="rewrite-actions">
        <button type="button" onClick={closeRewrite}>丢弃</button>
        <button type="button" className="primary" disabled={saving || !isCurrent(rewrite.selection)} onClick={applyRewrite}>应用</button>
      </div>
    </> : <div className="rewrite-actions">
      <input aria-label="改写要求" placeholder="描述要怎样修改" value={instruction} disabled={rewriting}
        onChange={(event) => setInstruction(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) void requestRewrite()
          if (event.key === 'Escape') closeRewrite()
        }} />
      <button className="primary" type="button" disabled={rewriting || !instruction.trim()} onClick={() => void requestRewrite()}>
        {rewriting ? <LoaderCircle size={15} className="spin" /> : '改写'}
      </button>
    </div>}
    <Feedback error={rewriteError} />
  </div>

  return { input, collectSelection, closeRewrite, busy: rewriting || !!rewrite, popover }
}

function selectionTop(node: HTMLTextAreaElement, end: number) {
  // 用与文本框同宽、同排版的节点计算选区末尾所在行，包括自动换行。
  const style = getComputedStyle(node)
  const mirror = document.createElement('div')
  Object.assign(mirror.style, {
    position: 'fixed', top: '0', left: '-10000px', visibility: 'hidden',
    width: node.clientWidth + 'px', boxSizing: 'border-box', whiteSpace: 'pre-wrap',
    overflowWrap: 'break-word', font: style.font, letterSpacing: style.letterSpacing,
    padding: style.padding, lineHeight: style.lineHeight,
  })
  const marker = document.createElement('span')
  marker.textContent = '\u200b'
  mirror.append(node.value.slice(0, end), marker)
  document.body.append(mirror)
  const offset = marker.offsetTop - node.scrollTop + (parseFloat(style.lineHeight) || 24)
  mirror.remove()
  return Math.max(6, Math.min(offset, node.clientHeight - 144))
}
