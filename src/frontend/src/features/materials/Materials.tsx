import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, FilePlus2, Pencil, Paperclip, RotateCw, Trash2 } from 'lucide-react'
import { api, novelPath } from '../../shared/api/client'
import { MarkdownContent } from '../../shared/components/MarkdownContent'
import { useDialog } from '../../shared/components/Dialogs'
import { kindKeys, kinds, type Attachment, type Card, type Chapter, type DraftData, type Kind, type Novel, type Resource, type Volume } from '../../shared/types'
import { cardKinds, Feedback, IconButton } from '../../shared/components/ui'

export const materialList = (kind: Kind) =>
  kind === 'setting_card' ? '/setting-cards' : kind === 'volume_outline' ? '/volumes' : '/chapters'

export function loadMaterial(novelId: number, resource: Resource): Promise<DraftData> {
  const root = novelPath(novelId)
  if (resource.kind === 'overview') return api<Novel>(root)
  const endpoint = `${root}${materialList(resource.kind)}/${resource.id}`
  if (resource.kind === 'prose') return api<{ content: string }>(`${endpoint}/content`)
  if (resource.kind === 'chapter_outline') return api<{ outline: string }>(`${endpoint}/outline`)
  return api<DraftData>(endpoint)
}

export function MaterialTabs({ kind, setKind }: { kind: Kind; setKind: (kind: Kind) => void }) {
  return <div className="segmented" aria-label="资料分类">{kindKeys.map((key) =>
    <button type="button" key={key} aria-pressed={key === kind} onClick={() => setKind(key)}>{kinds[key]}</button>,
  )}</div>
}

type MaterialRow = Resource & { position?: number; title?: string; category?: string; defaultLoad?: boolean }
const PAGE_SIZE = 16

function MaterialCard({ novelId, row, edit, attach, remove, focus, active }: {
  novelId: number; row: MaterialRow; edit: (row: Resource, data: DraftData) => void
  attach?: (item: Attachment) => void; remove: (row: Resource) => Promise<void>
  focus?: Resource | null; active: boolean
}) {
  const [expanded, setExpanded] = useState(false)
  const openDialog = useDialog()
  const [failure, setFailure] = useState<unknown>(null)
  const card = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!focus || !active) return
    const group = card.current?.closest('details')
    if (group) group.open = true
    setExpanded(true)
    const frame = requestAnimationFrame(() => card.current?.querySelector('button')?.scrollIntoView({ block: 'nearest' }))
    return () => cancelAnimationFrame(frame)
  }, [active, focus])
  const detail = useQuery({
    queryKey: ['novel', novelId, 'detail', row.kind, row.id],
    queryFn: () => loadMaterial(novelId, row),
    enabled: active && expanded,
  })
  const data = detail.data
  return <article className="material-card" ref={card}>
    <div className="material-heading">
      <button className="card-title" type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        <span><strong>{row.label}</strong>{row.defaultLoad && <small>默认加载</small>}</span>
        <ChevronDown size={15} className={expanded ? 'rotated' : ''} />
      </button>
      <div className="inline-actions">
        <IconButton label="在画布中编辑" disabled={detail.isFetching} onClick={async () => {
          setFailure(null)
          const result = await detail.refetch()
          if (result.error) return setFailure(result.error)
          const value = result.data
          if (value) edit(row, { ...value, position: row.position ?? value.position, title: row.title ?? value.title })
        }}><Pencil size={14} /></IconButton>
        {attach && <IconButton label="附到聊天" onClick={() => attach({
          kind: row.kind, label: row.label, ...(row.kind === 'overview' ? {} : { resource_id: row.id }),
        })}><Paperclip size={15} /></IconButton>}
        {row.kind !== 'overview' && row.kind !== 'prose' && <IconButton label={`删除${row.label}`} onClick={async () => {
          const result = await openDialog({
            title: '删除资料', description: `删除「${row.label}」？`, action: '删除', danger: true,
          })
          if (result !== null) void remove(row).catch(setFailure)
        }}><Trash2 size={15} /></IconButton>}
      </div>
    </div>
    <Feedback error={failure} />
    {expanded && <div className="card-detail">
      <Feedback error={detail.error} loading={detail.isLoading} />
      {data && <>
        <MarkdownContent className="document-preview" text={(data.overview ?? data.outline ?? data.content ?? data.description) || '暂时没有内容'} />
        {data.current_state && Object.entries(data.current_state).map(([key, value]) =>
          <div className="state-line" key={key}><b>{key}</b><MarkdownContent className="state-value" text={value} /></div>)}
      </>}
    </div>}
  </article>
}

export function Materials({ novel, edit, create, attach, remove, initialKind = 'overview', focus }: {
  novel: Novel; edit: (row: Resource, data: DraftData) => void; create: (kind: Kind) => void
  attach?: (item: Attachment) => void; remove: (row: Resource) => Promise<void>; initialKind?: Kind; focus?: Resource | null
}) {
  const [kind, setKind] = useState<Kind>(initialKind)
  useEffect(() => { if (focus) setKind(focus.kind) }, [focus])
  return <div className="materials">
    <MaterialTabs kind={kind} setKind={setKind} />
    {kindKeys.map((type) => <div key={type} className="material-category" hidden={type !== kind}>
      <MaterialList novel={novel} kind={type} active={type === kind} focus={focus?.kind === type ? focus : null}
        edit={edit} create={create} attach={attach} remove={remove} />
    </div>)}
  </div>
}

function MaterialList({ novel, kind, edit, create, attach, remove, focus, active }: {
  novel: Novel; kind: Kind; edit: (row: Resource, data: DraftData) => void; create: (kind: Kind) => void
  attach?: (item: Attachment) => void; remove: (row: Resource) => Promise<void>
  focus?: Resource | null; active: boolean
}) {
  const chapterMode = kind === 'chapter_outline' || kind === 'prose'
  const [limit, setLimit] = useState(PAGE_SIZE)
  const scroll = useRef<HTMLDivElement>(null)
  const prependHeight = useRef<number | null>(null)
  const positioned = useRef(false)
  const list = useQuery({
    enabled: active,
    queryKey: ['novel', novel.id, 'list', kind === 'prose' ? 'chapter_outline' : kind],
    queryFn: async (): Promise<MaterialRow[]> => {
      const root = novelPath(novel.id)
      if (kind === 'overview') return (await api<Novel>(root)) ? [{ id: novel.id, kind, label: '故事概况' }] : []
      if (kind === 'setting_card') return (await api<Card[]>(root + '/setting-cards')).map((row) =>
        ({ id: row.id, kind, label: row.name, category: row.kind, defaultLoad: row.default_load }))
      if (kind === 'volume_outline') return (await api<Volume[]>(root + '/volumes')).map((row) =>
        ({ id: row.id, kind, position: row.position, title: row.title, label: `第 ${row.position} 卷 · ${row.title || '未命名'}` }))
      return (await api<Chapter[]>(root + '/chapters')).map((row) =>
        ({ id: row.id, kind: 'chapter_outline', position: row.position, title: row.title, label: `第 ${row.position} 章 · ${row.title || '未命名'}` }))
    },
  })
  const client = useQueryClient()
  const rows = list.data ?? []
  const focusIndex = focus ? rows.findIndex((row) => row.id === focus.id) : -1
  const visibleCount = Math.max(limit, focusIndex >= 0 ? rows.length - focusIndex : 0)
  const refresh = () => {
    void list.refetch()
    // 展开中的卡片也要重新读取，折叠的缓存留到下次打开时刷新。
    void client.invalidateQueries({ queryKey: ['novel', novel.id, 'detail', kind] })
  }
  useLayoutEffect(() => {
    const node = scroll.current
    if (!node || !active || !chapterMode || !rows.length || !node.clientHeight) return
    if (prependHeight.current !== null) {
      node.scrollTop += node.scrollHeight - prependHeight.current
      prependHeight.current = null
    } else if (!positioned.current) {
      positioned.current = true
      node.scrollTop = node.scrollHeight
    }
  }, [active, chapterMode, visibleCount, rows.length])
  const loadEarlier = () => {
    if (scroll.current && rows.length > visibleCount && prependHeight.current === null) {
      prependHeight.current = scroll.current.scrollHeight
      setLimit(visibleCount + PAGE_SIZE)
    }
  }

  const renderCard = (row: MaterialRow) => <MaterialCard key={row.id} novelId={novel.id}
    row={{ ...row, kind }} active={active} focus={focus?.id === row.id ? focus : null}
    edit={edit} attach={attach} remove={remove} />

  return <>
    <div className="list-toolbar">
      <span>{kinds[kind]} · {rows.length} 项</span>
      <div className="inline-actions">
        <IconButton label="刷新当前资料" onClick={refresh}><RotateCw size={15} className={list.isFetching ? 'spin' : ''} /></IconButton>
        {kind !== 'overview' && kind !== 'prose' && <IconButton label={`新建${kinds[kind]}`} onClick={() => create(kind)}><FilePlus2 size={17} /></IconButton>}
      </div>
    </div>
    <div className="material-list scroll" ref={scroll} onScroll={(event) => {
      if (chapterMode && event.currentTarget.scrollTop < 32) loadEarlier()
    }}>
      <Feedback error={list.error} loading={list.isLoading}>{!rows.length ? '还没有资料' : null}</Feedback>
      {chapterMode && rows.length > visibleCount && <button type="button" className="load-earlier" onClick={loadEarlier}>载入更早章节</button>}
      {kind === 'setting_card' ? Object.entries(cardKinds).map(([category, title]) => {
        const group = rows.filter((row) => row.category === category)
        if (!group.length) return null
        return <details key={category} className="material-group">
          <summary>{title}<span>{group.length}</span></summary>
          {group.map(renderCard)}
        </details>
      }) : (chapterMode ? rows.slice(-visibleCount) : rows).map(renderCard)}
    </div>
  </>
}
