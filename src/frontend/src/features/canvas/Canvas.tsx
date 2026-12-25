import { useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Archive, Check, Eye, BookOpen, ChevronDown, FileText, LoaderCircle, Paperclip, Plus, Redo2, Save, Sparkles, Trash2, Undo2, X,
} from 'lucide-react'
import { api, novelPath } from '../../shared/api/client'
import { draftAttachment, draftTitle, groupKey, officialId, saveDraft, updateAfterSave, useDraftEdits } from './canvas-drafts'
import { MarkdownContent } from '../../shared/components/MarkdownContent'
import { useDialog } from '../../shared/components/Dialogs'
import { fieldFor, kindKeys, kinds, type Attachment, type Card, type Draft, type DraftData, type Kind, type Novel, type Volume } from '../../shared/types'
import { cardKinds, Feedback, IconButton } from '../../shared/components/ui'
import './canvas.css'

export { useDraftEdits } from './canvas-drafts'

type EditHistory = ReturnType<typeof useDraftEdits>
type Section = Kind | 'all'
type CanvasProps = {
  novel: Novel
  drafts: Draft[]
  tabs: string[]
  active: string | null
  open: (key: string) => void
  close: (key: string) => void
  updateDrafts: Dispatch<SetStateAction<Draft[]>>
  edits: EditHistory
  showSaved: (kind: Kind, id?: number) => void
  attach?: (item: Attachment) => void
  onFocus?: () => void
}

const stateLabel = { streaming: '生成中', ready: '待保存', failed: '生成中断', saved: '已保存' }
const fieldLabel: Record<Kind, string> = {
  overview: '故事概况', prose: '正文', chapter_outline: '章纲', volume_outline: '卷纲', setting_card: '设定描述',
}

export function CanvasView({ novel, drafts, tabs, active, open, close, updateDrafts, edits, attach, showSaved, onFocus }: CanvasProps) {
  const openDialog = useDialog()
  const [section, setSection] = useState<Section>('all')
  const [listOpen, setListOpen] = useState(true)
  const activeDraft = drafts.find((draft) => draft.key === active)
  const tabDrafts = tabs.flatMap((key) => {
    const draft = drafts.find((item) => item.key === key)
    return draft ? [draft] : []
  })

  async function discard(draft: Draft) {
    const result = await openDialog({
      title: '移除稿件',
      description: '从画布移除这份稿件？未保存的修改会丢失。',
      action: '移除', danger: true,
    })
    if (result === null) return
    updateDrafts((current) => current.filter((item) => item.key !== draft.key))
    edits.remove(draft.key)
    close(draft.key)
  }

  function openDraft(key: string) {
    open(key)
    setListOpen(false)
  }

  return <section className="canvas-view" aria-label="画布编辑视图" onFocusCapture={onFocus} onPointerDownCapture={onFocus}>
    <button className="canvas-list-toggle" type="button" aria-expanded={listOpen || !activeDraft}
      onClick={() => { if (activeDraft) setListOpen(!listOpen) }}>
      <Archive size={16} /><strong>候选与草稿</strong><span className="canvas-count">{drafts.length}</span>
      {activeDraft && <ChevronDown className={listOpen ? 'rotated' : ''} size={15} />}
    </button>
    {(listOpen || !activeDraft) && <div className={'canvas-candidates' + (activeDraft ? ' with-editor' : '')}>
      <div className="segmented" aria-label="候选分类">
        <button type="button" aria-pressed={section === 'all'} onClick={() => setSection('all')}>全部</button>
        {kindKeys.map((kind) => <button type="button" key={kind} aria-pressed={section === kind} onClick={() => setSection(kind)}>{kinds[kind]}</button>)}
      </div>
      <DraftList drafts={drafts} section={section} active={active} open={openDraft} edits={edits} />
    </div>}
    {tabDrafts.length > 0 && <div className="canvas-tabs" aria-label="打开的稿件">
      {tabDrafts.map((draft) => <div className={'canvas-tab' + (draft.key === active ? ' is-active' : '')} key={draft.key}>
        <button type="button" className="canvas-tab-title" aria-pressed={active === draft.key} onClick={() => openDraft(draft.key)}>
          <span>{draftTitle(draft, edits.snapshot(draft).data)}</span>
          {edits.snapshot(draft).dirty && <i className="canvas-dirty" aria-label="未保存更改" />}
        </button>
        <IconButton label={'关闭 ' + draft.label} onClick={() => close(draft.key)}><X size={13} /></IconButton>
      </div>)}
    </div>}
    {activeDraft && <DraftEditor key={activeDraft.key} novel={novel} draft={activeDraft} edits={edits}
      updateDrafts={updateDrafts} discard={() => discard(activeDraft)} showSaved={showSaved} attach={attach} />}
  </section>
}

function DraftList({ drafts, section, active, open, edits }: {
  drafts: Draft[]
  section: Section
  active: string | null
  open: (id: string) => void
  edits: EditHistory
}) {
  const groups = useMemo(() => {
    const all = new Map<string, Draft[]>()
    for (const draft of drafts) {
      if (section !== 'all' && draft.kind !== section) continue
      const key = groupKey(draft)
      const group = all.get(key)
      if (group) group.push(draft)
      else all.set(key, [draft])
    }
    return [...all.values()].reverse()
  }, [drafts, section])

  return <div className="canvas-candidate-scroll">
    {!groups.length && <div className="canvas-empty"><FileText size={25} strokeWidth={1.4} /><p>暂无稿件</p><small>在会话中生成候选，或从资料栏打开一份资料。</small></div>}
    {groups.map((group) => <div className="canvas-group" key={groupKey(group[0])}>
      {group.length > 1 && <div className="canvas-group-heading">{draftTitle(group[0])}</div>}
      {group.map((draft, index) => {
        const snapshot = edits.snapshot(draft)
        return <button className="canvas-draft-row" type="button" key={draft.key} aria-pressed={draft.key === active} onClick={() => open(draft.key)}>
          <FileText size={15} />
          <span className="canvas-item-name">{group.length > 1 ? `v${index + 1} · ${draftTitle(draft, snapshot.data)}` : draftTitle(draft, snapshot.data)}</span>
          <span className={'canvas-state ' + draft.status}>{snapshot.dirty ? '未保存' : stateLabel[draft.status]}</span>
        </button>
      })}
    </div>)}
  </div>
}

type Selection = { start: number; end: number; original: string; revision: number; top: number }
type Rewrite = { selection: Selection; replacement: string }

function DraftEditor({ novel, draft, edits, updateDrafts, discard, attach, showSaved }: {
  novel: Novel
  draft: Draft
  edits: EditHistory
  updateDrafts: Dispatch<SetStateAction<Draft[]>>
  discard: () => void
  showSaved: (kind: Kind, id?: number) => void
  attach?: (item: Attachment) => void
}) {
  const client = useQueryClient()
  const snapshot = edits.snapshot(draft)
  const data = snapshot.data
  const field = fieldFor(draft.kind)
  const text = data[field] ?? ''
  const editing = draft.status === 'ready' || draft.status === 'saved'
  // 生成时展示排版，候选就绪后默认编辑；手动切换优先。
  const [display, setMode] = useState<'preview' | 'edit' | null>(null)
  const mode = display ?? (editing ? 'edit' : 'preview')
  const saving = edits.saving.has(draft.key)
  const { card: targetCard, volume: targetVolume } = edits.targetChoices(draft.key)
  const [error, setError] = useState<unknown>(null)
  const [selection, setSelection] = useState<Selection | null>(null)
  const [instruction, setInstruction] = useState('')
  const [rewrite, setRewrite] = useState<Rewrite | null>(null)
  const [rewriting, setRewriting] = useState(false)
  const [rewriteError, setRewriteError] = useState<unknown>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const canChooseCard = draft.kind === 'setting_card' && !officialId(draft)
  const cards = useQuery({
    queryKey: ['novel', novel.id, 'cards'],
    queryFn: () => api<Card[]>(novelPath(novel.id) + '/setting-cards'),
    enabled: canChooseCard && editing,
  })
  const volumeQuery = useQuery({
    queryKey: ['novel', novel.id, 'volumes'],
    queryFn: () => api<Volume[]>(novelPath(novel.id) + '/volumes'),
    enabled: draft.kind === 'chapter_outline' && editing,
  })
  const canSave = editing && !saving && (snapshot.dirty || draft.status !== 'saved')

  async function save() {
    if (!canSave || !edits.startSave(draft.key)) return
    setError(null)
    try {
      const saved = await saveDraft(novel.id, draft, data, {
        cardId: targetCard ? Number(targetCard) : undefined,
        volumeId: targetVolume === 'none' ? null : targetVolume ? Number(targetVolume) : undefined,
      })
      updateDrafts((current) => updateAfterSave(current, saved))
      edits.clearTargets(draft.key)
      void client.invalidateQueries({ queryKey: ['novel', novel.id] })
      if (draft.kind === 'overview') void client.invalidateQueries({ queryKey: ['novels'] })
    } catch (cause) {
      setError(cause)
    } finally {
      edits.finishSave(draft.key)
    }
  }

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

  function attachDraft() {
    if (!attach) return
    setError(null)
    try {
      const selected = input.current?.value.slice(input.current.selectionStart, input.current.selectionEnd)
      attach(draftAttachment(draft, data, selected?.trim() ? selected : undefined))
    } catch (cause) { setError(cause) }
  }

  const overwriteCard = canChooseCard && targetCard ? cards.data?.find((item) => item.id === Number(targetCard)) : undefined
  return <section className="canvas-document" aria-label={draftTitle(draft, data)}>
    <div className="canvas-doc-header">
      <div>
        <small>{kinds[draft.kind]}</small>
        <h3>{draftTitle(draft, data)}</h3>
      </div>
      <span className={'canvas-state ' + draft.status}>{snapshot.dirty ? '有未保存修改' : stateLabel[draft.status]}</span>
    </div>
    <div className="canvas-toolbar">
      <button className="canvas-toggle" type="button" aria-pressed={mode === 'preview'}
        disabled={rewriting || !!rewrite} onClick={() => {
          closeRewrite()
          setMode(mode === 'preview' ? 'edit' : 'preview')
        }}><Eye size={15} />Markdown 预览</button>
      <button type="button" className="canvas-toggle" onClick={() =>
        showSaved(draft.kind, targetCard ? Number(targetCard) : officialId(draft))}>
        <BookOpen size={15} />查看已保存版本
      </button>
      <IconButton label="撤销" disabled={!editing || saving || !snapshot.past.length} onClick={() => edits.travel(draft, 'undo')}><Undo2 size={17} /></IconButton>
      <IconButton label="重做" disabled={!editing || saving || !snapshot.future.length} onClick={() => edits.travel(draft, 'redo')}><Redo2 size={17} /></IconButton>
      {attach && <IconButton label="附到聊天" disabled={!editing || saving} onClick={attachDraft}><Paperclip size={16} /></IconButton>}
      <IconButton label="移除稿件" disabled={saving || draft.status === 'streaming'} onClick={discard}><Trash2 size={16} /></IconButton>
      <button className="primary canvas-save" type="button" disabled={!canSave} onClick={() => void save()}>
        {saving ? <LoaderCircle size={15} className="spin" /> : draft.status === 'saved' && !canSave ? <Check size={15} /> : <Save size={15} />}
        {saving ? '保存中' : (draft.status === 'saved' && !canSave ? '已保存' : '保存资料')}
      </button>
    </div>
    <Feedback error={error || draft.error || cards.error || volumeQuery.error} />
    {editing && <div className="canvas-fields">
      {(draft.kind === 'chapter_outline' || draft.kind === 'volume_outline') && <>
        <label>序号<input type="number" min="1" required value={data.position ?? ''} disabled={saving}
          onChange={(event) => edits.change(draft, { position: event.target.value ? Number(event.target.value) : undefined })} /></label>
        <label>标题<input value={data.title ?? ''} disabled={saving} placeholder="未命名"
          onChange={(event) => edits.change(draft, { title: event.target.value })} /></label>
      </>}
      {draft.kind === 'chapter_outline' && !!volumeQuery.data?.length && <label>所属卷
        <select disabled={saving} value={targetVolume} onChange={(event) => edits.chooseTarget(draft.key, { volume: event.target.value })}>
          <option value="">{draft.target?.volume_id
            ? volumeQuery.data.find((item) => item.id === draft.target?.volume_id)?.title || '保留当前所属卷'
            : draft.target?.chapter_id ? '保留当前所属卷' : '暂不归卷'}</option>
          {(draft.target?.chapter_id || draft.target?.volume_id) && <option value="none">解除归卷</option>}
          {volumeQuery.data.map((volume) => <option key={volume.id} value={volume.id}>{'第 ' + volume.position + ' 卷 · ' + (volume.title || '未命名')}</option>)}
        </select>
      </label>}
      {draft.kind === 'setting_card' && <>
        <label>类别<select value={data.kind ?? 'other'} disabled={saving} onChange={(event) => edits.change(draft, { kind: event.target.value })}>
          {Object.entries(cardKinds).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
        </select></label>
        <label>名称<input required value={data.name ?? ''} disabled={saving} onChange={(event) => edits.change(draft, { name: event.target.value })} /></label>
        <label className="load-switch">
          <input type="checkbox" role="switch" checked={data.default_load ?? false} disabled={saving}
            onChange={(event) => edits.change(draft, { default_load: event.target.checked })} />
          <span aria-hidden="true" />默认加载
        </label>
        {canChooseCard && !!cards.data?.length && <label>保存到<select value={targetCard} disabled={saving} onChange={(event) => edits.chooseTarget(draft.key, { card: event.target.value })}>
          <option value="">新建设定卡</option>
          {cards.data.map((card) => <option key={card.id} value={card.id}>{card.name + ' · ' + (cardKinds[card.kind] ?? card.kind)}</option>)}
        </select></label>}
        {overwriteCard && <small className="canvas-wide">保存后会更新「{overwriteCard.name}」。</small>}
      </>}
    </div>}
    {mode === 'preview' ? <div className="canvas-body">
      <div className="canvas-preview" aria-label={fieldLabel[draft.kind] + '预览'}>
        <MarkdownContent text={text || (draft.status === 'streaming' ? '等待生成内容…' : '暂时没有内容')} />
        {draft.kind === 'setting_card' && !!Object.keys(data.current_state ?? {}).length && <section className="canvas-state-preview">
          <h4>当前状态</h4>
          {Object.entries(data.current_state ?? {}).map(([key, value]) =>
            <div className="state-line" key={key}><b>{key}</b><MarkdownContent className="state-value" text={value} /></div>)}
        </section>}
      </div>
    </div> : <div className="canvas-body">
      <textarea ref={input} aria-label={fieldLabel[draft.kind]} className="canvas-text"
        placeholder={draft.status === 'streaming' ? '等待生成内容…' : '在这里编辑' + fieldLabel[draft.kind]}
        readOnly={!editing || saving} value={text}
        onChange={(event) => edits.change(draft, { [field]: event.target.value })}
        onSelect={(event) => collectSelection(event.currentTarget)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || !(event.ctrlKey || event.metaKey)) return
          const key = event.key.toLowerCase()
          if (key !== 'z' && key !== 'y') return
          event.preventDefault()
          if (editing && !saving) edits.travel(draft, key === 'y' || event.shiftKey ? 'redo' : 'undo')
        }} />
      {selection && editing && <div className="rewrite-popover" style={{ top: selection.top }}>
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
      </div>}
    </div>}
    {draft.kind === 'setting_card' && editing && mode === 'edit' && <CardState values={data.current_state ?? {}} disabled={saving}
      change={(current_state) => edits.change(draft, { current_state })} />}
    <div className="canvas-footer">
      <span>{text.length.toLocaleString()} 字符</span>
      {draft.status === 'streaming' && <span><LoaderCircle size={13} className="spin" />正在生成</span>}
    </div>
  </section>
}

function CardState({ values, disabled, change }: {
  values: Record<string, string>
  disabled: boolean
  change: (values: Record<string, string>) => void
}) {
  const [key, setKey] = useState('')
  const [value, setValue] = useState('')
  function add() {
    if (!key.trim()) return
    change({ ...values, [key.trim()]: value })
    setKey('')
    setValue('')
  }
  return <details className="card-state-editor">
    <summary>当前状态 · {Object.keys(values).length} 项</summary>
    {Object.entries(values).map(([name, state]) => <div className="card-state-row" key={name}>
      <span>{name}</span>
      <input aria-label={name + '的状态'} value={state} disabled={disabled} onChange={(event) => change({ ...values, [name]: event.target.value })} />
      <IconButton label={'移除 ' + name} disabled={disabled} onClick={() => {
        const next = { ...values }
        delete next[name]
        change(next)
      }}><X size={14} /></IconButton>
    </div>)}
    <div className="card-state-row">
      <input aria-label="状态名称" placeholder="名称" value={key} disabled={disabled} onChange={(event) => setKey(event.target.value)} />
      <input aria-label="状态值" placeholder="内容" value={value} disabled={disabled} onChange={(event) => setValue(event.target.value)} />
      <IconButton label="添加状态" disabled={disabled || !key.trim()} onClick={add}><Plus size={15} /></IconButton>
    </div>
  </details>
}

function rewriteContext(kind: Kind, draft: DraftData, selection: Selection) {
  const text = draft[fieldFor(kind)] ?? ''
  if (kind === 'prose') {
    const before = text.slice(Math.max(0, selection.start - 1_200), selection.start)
    const after = text.slice(selection.end, selection.end + 1_200)
    return [before.trim() ? '前文\n' + before : '', after.trim() ? '后文\n' + after : ''].filter(Boolean).join('\n\n')
  }
  if (kind === 'setting_card') {
    return [
      '选区所在字段：设定描述', '名称：' + (draft.name ?? ''), '设定描述：\n' + text,
      ...Object.entries(draft.current_state ?? {}).map(([key, value]) => key + '：' + value),
    ].join('\n')
  }
  return [draft.title, text].filter(Boolean).join('\n\n')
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
