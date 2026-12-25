import { useLayoutEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { BookOpen, FilePenLine, Files, MessageCircle, Pencil, Trash2 } from 'lucide-react'
import { ApiError, api, novelPath } from '../../shared/api/client'
import { CanvasView, useDraftEdits } from '../canvas/Canvas'
import { Chat } from '../chat/Chat'
import { useDialog } from '../../shared/components/Dialogs'
import { WorkbenchLayout, paneOrder, type PaneId } from './layout'
import { loadMaterial, Materials, materialList } from '../materials/Materials'
import { readPreference, savePreference } from '../../shared/utils/preferences'
import { updateProposals } from '../chat/stream'
import { kinds, type Attachment, type Chapter, type Draft, type DraftData, type Kind, type Novel, type Resource, type Volume } from '../../shared/types'
import { Feedback, IconButton, Split } from '../../shared/components/ui'
import './workspace.css'

const sections = {
  chat: { name: '会话', icon: MessageCircle },
  materials: { name: '小说资料', icon: Files },
  canvas: { name: '画布', icon: FilePenLine },
}

type EditorView = { id: number; tabs: string[]; active: string | null }

function openTab(view: EditorView, key: string): EditorView {
  return { ...view, tabs: view.tabs.includes(key) ? view.tabs : [...view.tabs, key], active: key }
}

function closeTab(view: EditorView, key: string): EditorView {
  const tabs = view.tabs.filter((previous) => previous !== key)
  const neighbor = tabs[Math.max(0, view.tabs.indexOf(key) - 1)] ?? null
  return { ...view, tabs, active: view.active === key ? neighbor : view.active }
}

function visiblePreference(): PaneId[] {
  const stored = readPreference<unknown>('workbench-panes', null)
  if (Array.isArray(stored)) {
    const panes = paneOrder.filter((name) => stored.includes(name))
    if (panes.length) return panes
  }
  return ['chat', 'materials']
}

function editingTarget({ kind, id }: Resource) {
  if (kind === 'overview') return { novel_id: id }
  if (kind === 'setting_card') return { card_id: id }
  if (kind === 'volume_outline') return { volume_id: id }
  return { chapter_id: id }
}

export function Workspace({ novel, novels, chooseNovel, onDelete }: {
  novel: Novel; novels: Novel[]; chooseNovel: (id: number) => void; onDelete: (id: number) => void
}) {
  const openDialog = useDialog()
  const client = useQueryClient()
  const [selected, setSelected] = useState<string | null>(null)
  const [visible, setVisible] = useState(visiblePreference)
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [attachmentLists, setAttachmentLists] = useState<Record<string, Attachment[]>>({})
  const [materialsViews, setMaterialsViews] = useState([1])
  const [canvasViews, setCanvasViews] = useState<EditorView[]>([{ id: 1, tabs: [], active: null }])
  const [activeView, setActiveView] = useState(1)
  const [materialFocus, setMaterialFocus] = useState<Resource | null>(null)
  const [notice, setNotice] = useState('')
  const [failure, setFailure] = useState<unknown>(null)
  const [rename, setRename] = useState<string | null>(null)
  const [projectBusy, setProjectBusy] = useState(false)
  const nextView = useRef(2)
  const reveal = useRef<PaneId | null>(null)
  const layoutRoot = useRef<HTMLDivElement>(null)
  const edits = useDraftEdits()
  const attachments = selected ? attachmentLists[selected] ?? [] : []
  const root = novelPath(novel.id)
  const streaming = drafts.filter((draft) => draft.status === 'streaming').length

  useLayoutEffect(() => {
    if (!reveal.current) return
    const name = reveal.current
    reveal.current = null
    layoutRoot.current?.querySelector(`#novel-${novel.id}-${name}`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [novel.id, visible, materialFocus])

  function enable(name: PaneId) {
    reveal.current = name
    setVisible((current) => paneOrder.filter((pane) => current.includes(pane) || pane === name))
  }

  function toggle(name: PaneId) {
    if (visible.includes(name) && visible.length === 1) return
    const next = paneOrder.filter((pane) => pane === name ? !visible.includes(pane) : visible.includes(pane))
    if (next.includes(name)) reveal.current = name
    setVisible(next)
    savePreference('workbench-panes', next)
  }

  function setAttachments(items: Attachment[]) {
    if (!selected) return
    setAttachmentLists((previous) => ({ ...previous, [selected]: items }))
  }

  function attach(item: Attachment) {
    if (!selected) return
    if (attachments.length >= 12) {
      setNotice('一条续聊最多附带 12 项资料。')
      return
    }
    const exists = attachments.some((previous) => previous.kind === item.kind &&
      previous.resource_id === item.resource_id && previous.content === item.content &&
      previous.draft?.proposal_id === item.draft?.proposal_id && previous.draft?.item_index === item.draft?.item_index)
    if (!exists) setAttachments([...attachments, item])
    setNotice(exists ? '已在聊天引用中。' : '已附到当前聊天。')
    enable('chat')
  }

  function openDraft(key: string) {
    const existingView = canvasViews.find((view) => view.tabs.includes(key))
    const viewId = existingView?.id ?? activeView
    setActiveView(viewId)
    setCanvasViews((current) => current.map((view) => view.id === viewId ? openTab(view, key) : view))
    enable('canvas')
  }

  function editMaterial(resource: Resource, data: DraftData) {
    const key = `resource:${resource.kind}:${resource.id}`
    setDrafts((current) => current.some((draft) => draft.key === key) ? current : [
      ...current, { key, kind: resource.kind, label: resource.label, data, target: editingTarget(resource), status: 'saved' },
    ])
    openDraft(key)
  }

  async function createDraft(kind: Kind) {
    setFailure(null)
    try {
      const data: DraftData = {}
      if (kind === 'setting_card') {
        data.name = ''
        data.kind = 'character'
      } else {
        const rows = await api<(Chapter | Volume)[]>(root + materialList(kind))
        data.position = Math.max(0, ...rows.map((row) => row.position)) + 1
      }
      const key = `draft:${crypto.randomUUID()}`
      setDrafts((current) => [...current, { key, kind, label: `新建${kinds[kind]}`, data, status: 'ready' }])
      openDraft(key)
    } catch (error) {
      setFailure(error)
    }
  }

  async function removeMaterial(resource: Resource) {
    await api(root + materialList(resource.kind) + `/${resource.id}`, 'DELETE')
    await client.invalidateQueries({ queryKey: ['novel', novel.id] })
  }

  function openAttachment(item: Attachment) {
    if (item.kind === 'chat_quote') return
    setNotice('')
    if (item.draft) {
      const candidateKey = `${item.draft.proposal_id}:${item.draft.item_index}`
      const draft = drafts.find((draft) => draft.key === candidateKey || draft.key === item.draft?.proposal_id)
      if (draft) openDraft(draft.key)
      else setNotice('这份草稿只在生成它的页面中保留。')
      return
    }
    const id = item.kind === 'overview' ? novel.id : item.resource_id
    if (id == null) return
    setMaterialFocus({ id, kind: item.kind, label: item.label ?? kinds[item.kind] })
    enable('materials')
  }

  async function showSaved(kind: Kind, id?: number) {
    setFailure(null)
    setNotice('')
    const target = kind === 'overview' ? novel.id : id
    if (!target) return setNotice('暂无已保存版本。')
    const resource = { kind, id: target, label: kinds[kind] }
    try {
      // 与资料栏共用详情缓存，主动获取正式内容，不回写画布编辑记录。
      const data = await client.fetchQuery({
        queryKey: ['novel', novel.id, 'detail', kind, target],
        queryFn: () => loadMaterial(novel.id, resource),
        staleTime: 0,
      })
      const category = kind === 'prose' ? 'chapter_outline' : kind
      await client.invalidateQueries({ queryKey: ['novel', novel.id, 'list', category] })
      if ((kind === 'overview' && !data.overview) || (kind === 'prose' && !data.content)) {
        setNotice('暂无已保存版本。')
      }
      setMaterialFocus(resource)
      enable('materials')
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) setNotice('暂无已保存版本。')
      else setFailure(error)
    }
  }

  function closeCanvasView(id: number) {
    const other = canvasViews.find((view) => view.id !== id)
    if (!other) return
    if (activeView === id) setActiveView(other.id)
    setCanvasViews((current) => current.filter((view) => view.id !== id))
  }

  async function saveTitle(event: React.FormEvent) {
    event.preventDefault()
    setProjectBusy(true)
    setFailure(null)
    try {
      const updated = await api<Novel>(root, 'PATCH', { title: rename?.trim() ?? '' })
      client.setQueryData<Novel[]>(['novels'], (current) => current?.map((entry) => entry.id === novel.id ? updated : entry))
      setRename(null)
      await client.invalidateQueries({ queryKey: ['novels'] })
    } catch (error) {
      setFailure(error)
    } finally {
      setProjectBusy(false)
    }
  }

  async function deleteNovel() {
    const result = await openDialog({
      title: '删除小说',
      description: `删除「${novel.title || '未命名小说'}」及它的资料和会话？`,
      action: '删除', danger: true,
    })
    if (result === null) return
    setFailure(null)
    setProjectBusy(true)
    try {
      await api(root, 'DELETE')
      onDelete(novel.id)
    } catch (error) { setFailure(error) } finally { setProjectBusy(false) }
  }

  return <main className="workspace">
    <header className="workspace-header">
      <div className="workspace-title">
        <BookOpen size={19} />
        <h1>{novel.title || '未命名小说'}</h1>
        <IconButton label="重命名小说" disabled={projectBusy} onClick={() => setRename(novel.title)}><Pencil size={14} /></IconButton>
        <IconButton label="删除小说" disabled={projectBusy} onClick={() => void deleteNovel()}><Trash2 size={14} /></IconButton>
      </div>
      <nav className="pane-toggles" aria-label="工作区显示">
        {paneOrder.map((name) => {
          const { icon: Icon, name: label } = sections[name]
          return <button key={name} type="button" aria-pressed={visible.includes(name)} onClick={() => toggle(name)}>
            <Icon size={15} /><span>{label}</span>{name === 'canvas' && streaming > 0 && <span className="live-dot" aria-label="有候选正在生成" />}
          </button>
        })}
      </nav>
    </header>
    {rename !== null && <form className="project-rename" onSubmit={(event) => void saveTitle(event)}>
      <label htmlFor={`rename-${novel.id}`}>小说名称</label>
      <input id={`rename-${novel.id}`} autoFocus value={rename} onChange={(event) => setRename(event.target.value)} />
      <button className="primary" disabled={projectBusy} type="submit">保存名称</button>
      <button type="button" disabled={projectBusy} onClick={() => setRename(null)}>取消</button>
    </form>}
    {(!!failure || notice) && <div className="workspace-feedback">
      <Feedback error={failure}>{notice}</Feedback>
      <button type="button" onClick={() => { setFailure(null); setNotice('') }}>关闭提示</button>
    </div>}
    <div className="workbench" ref={layoutRoot}>
      <WorkbenchLayout novelId={novel.id} visible={visible} contents={{
        chat: <Chat novel={novel} novels={novels} chooseNovel={chooseNovel} selected={selected} select={setSelected}
          attachments={attachments} setAttachments={setAttachments} openAttachment={openAttachment}
          proposal={(event) => setDrafts((current) => updateProposals(current, event))}
          finish={(ids) => setDrafts((current) => current.map((draft) =>
            draft.status === 'streaming' && draft.proposalId && ids.has(draft.proposalId)
              ? { ...draft, status: 'failed', error: '生成连接已中断。' } : draft))} />,
        materials: <section className="pane-section" aria-label="小说资料">
          <div className="pane-heading"><Files size={17} /><h2>小说资料</h2></div>
          <Split id={`materials-${novel.id}`} views={materialsViews}
            add={() => {
              const id = nextView.current++
              setMaterialsViews((views) => [...views, id])
            }}
            close={(id) => setMaterialsViews((views) => views.filter((view) => view !== id))}
            render={(id) => <Materials novel={novel} initialKind={id === 1 ? 'overview' : 'chapter_outline'}
              focus={id === materialsViews[0] ? materialFocus : null}
              edit={editMaterial} create={(kind) => void createDraft(kind)} attach={selected ? attach : undefined} remove={removeMaterial} />} />
        </section>,
        canvas: <section className="pane-section" aria-label="画布">
          <div className="pane-heading"><FilePenLine size={17} /><h2>画布</h2></div>
          <Split id={`canvas-${novel.id}`} views={canvasViews.map((view) => view.id)}
            add={() => {
              const id = nextView.current++
              setCanvasViews((current) => [...current, { id, tabs: [], active: null }])
              setActiveView(id)
            }} close={closeCanvasView}
            render={(id) => {
              const view = canvasViews.find((entry) => entry.id === id)!
              return <CanvasView showSaved={showSaved} novel={novel} drafts={drafts} tabs={view.tabs} active={view.active}
                open={(key) => {
                  setActiveView(id)
                  setCanvasViews((current) => current.map((entry) => entry.id === id ? openTab(entry, key) : entry))
                }}
                close={(key) => setCanvasViews((current) => current.map((entry) => entry.id === id ? closeTab(entry, key) : entry))}
                updateDrafts={setDrafts} edits={edits} attach={selected ? attach : undefined} onFocus={() => setActiveView(id)} />
            }} />
        </section>,
      }} />
    </div>
  </main>
}
