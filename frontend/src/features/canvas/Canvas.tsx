import { useMemo, useState, type Dispatch, type SetStateAction } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Archive, ChevronDown, FileText, Save, ListMinus, X } from 'lucide-react'
import { planBatch, saveBatch } from './batch-actions'
import { draftTitle, groupKey, updateAfterSave } from './canvas-drafts'
import { useDialog } from '../../shared/components/Dialogs'
import { kindKeys, kinds, type Attachment, type Draft, type Kind, type Novel } from '../../shared/types'
import { IconButton } from '../../shared/components/ui'
import { stateLabel, type EditHistory } from './canvas-drafts'
import { DraftEditor } from './DraftEditor'
import './canvas.css'

export { useDraftEdits } from './canvas-drafts'

type Section = Kind | 'all'
type CanvasProps = {
  novel: Novel
  drafts: Draft[]
  removeDrafts: (keys: string[]) => void
  notify: (message: string) => void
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

export function CanvasView({ novel, drafts, removeDrafts, notify, tabs, active, open, close, updateDrafts, edits, attach, showSaved, onFocus }: CanvasProps) {
  const openDialog = useDialog()
  const client = useQueryClient()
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
    removeDrafts([draft.key])
  }

  const plan = section === 'all' ? null : planBatch(section, drafts, edits)
  const busy = edits.saving.size > 0

  async function saveAll() {
    if (!plan || section === 'all' || busy) return
    const { queue, conflicts } = plan
    if (!edits.startBatch(queue.map(({ draft }) => draft.key))) return
    const label = kinds[section]
    let count = 0
    notify(label + ' · 正在保存 0/' + queue.length)
    try {
      const failures = await saveBatch(novel.id, queue, (saved) => {
        updateDrafts((current) => updateAfterSave(current, saved))
        edits.clearTargets(saved.key)
        notify(label + ' · 已保存 ' + (++count) + '/' + queue.length)
      })
      const summary = [label + ' · 保存成功 ' + count + ' 份']
      if (conflicts.length) summary.push('跳过冲突 ' + conflicts.length + ' 份')
      if (failures.length) summary.push('失败 ' + failures.length + ' 份（' + failures.slice(0, 2).join('；') + '）')
      notify(summary.join('，'))
    } finally {
      edits.finishBatch()
      if (count) {
        void client.invalidateQueries({ queryKey: ['novel', novel.id] })
        if (section === 'overview') void client.invalidateQueries({ queryKey: ['novels'] })
      }
    }
  }

  async function clearSaved() {
    if (!plan || section === 'all' || busy || !plan.clean.length) return
    const result = await openDialog({
      title: '清除已保存的' + kinds[section],
      description: '从画布移除 ' + plan.clean.length + ' 份已保存稿件及其撤销记录。小说资料和未保存的修改都会保留。',
      action: '清除',
    })
    if (result === null) return
    removeDrafts(plan.clean)
    notify('已从画布清除 ' + plan.clean.length + ' 份' + kinds[section] + '，小说资料已保留。')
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
      {plan && <div className="canvas-batch">
        <button type="button" disabled={busy || !plan.queue.length} onClick={() => void saveAll()}>
          <Save size={14} />保存全部 · {plan.queue.length}
        </button>
        <button type="button" disabled={busy || !plan.clean.length} onClick={() => void clearSaved()}>
          <ListMinus size={14} />清除已保存 · {plan.clean.length}
        </button>
        {!!plan.conflicts.length && <small role="status">
          {plan.conflicts.length} 份稿件目标重复，请单独选稿保存。
        </small>}
      </div>}
      <DraftList drafts={drafts} section={section} active={active} conflicts={new Set(plan?.conflicts.map(({ draft }) => draft.key))} open={openDraft} edits={edits} />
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

function DraftList({ drafts, section, active, open, edits, conflicts }: {
  conflicts: Set<string>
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
          <span className={'canvas-state ' + draft.status}>{edits.saving.has(draft.key) ? '保存中' : conflicts.has(draft.key) ? '需选稿' : snapshot.dirty ? '未保存' : stateLabel[draft.status]}</span>
        </button>
      })}
    </div>)}
  </div>
}
