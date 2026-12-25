import { useState, type Dispatch, type SetStateAction } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Eye, BookOpen, LoaderCircle, Paperclip, Redo2, Save, Trash2, Undo2 } from 'lucide-react'
import { api, novelPath } from '../../shared/api/client'
import { draftAttachment, draftTitle, officialId, saveDraft, updateAfterSave } from './canvas-drafts'
import { MarkdownContent } from '../../shared/components/MarkdownContent'
import { fieldFor, kinds, type Attachment, type Card, type Draft, type Kind, type Novel, type Volume } from '../../shared/types'
import { cardKinds, Feedback, IconButton } from '../../shared/components/ui'
import { stateLabel, type EditHistory } from './canvas-drafts'
import { CardState } from './CardState'
import { useSelectionRewrite } from './useSelectionRewrite'

const fieldLabel: Record<Kind, string> = {
  overview: '故事概况', prose: '正文', chapter_outline: '章纲', volume_outline: '卷纲', setting_card: '设定描述',
}

export function DraftEditor({ novel, draft, edits, updateDrafts, discard, attach, showSaved }: {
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
  const { input, collectSelection, closeRewrite, busy, popover } =
    useSelectionRewrite(novel, draft, edits, snapshot, editing, saving)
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
        disabled={busy} onClick={() => {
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
      {popover}
    </div>}
    {draft.kind === 'setting_card' && editing && mode === 'edit' && <CardState values={data.current_state ?? {}} disabled={saving}
      change={(current_state) => edits.change(draft, { current_state })} />}
    <div className="canvas-footer">
      <span>{text.length.toLocaleString()} 字符</span>
      {draft.status === 'streaming' && <span><LoaderCircle size={13} className="spin" />正在生成</span>}
    </div>
  </section>
}
