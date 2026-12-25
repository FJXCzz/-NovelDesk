import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { FilePlus2, RotateCw } from 'lucide-react'
import { api, novelPath } from '../../shared/api/client'
import { kindKeys, kinds, type Attachment, type Card, type Chapter, type DraftData, type Kind, type Novel, type Resource, type Volume } from '../../shared/types'
import { cardKinds, Feedback, IconButton } from '../../shared/components/ui'
import { MaterialCard, type MaterialRow } from './MaterialCard'
import './materials.css'

export function MaterialTabs({ kind, setKind }: { kind: Kind; setKind: (kind: Kind) => void }) {
  return <div className="segmented" aria-label="资料分类">{kindKeys.map((key) =>
    <button type="button" key={key} aria-pressed={key === kind} onClick={() => setKind(key)}>{kinds[key]}</button>,
  )}</div>
}

const PAGE_SIZE = 16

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
