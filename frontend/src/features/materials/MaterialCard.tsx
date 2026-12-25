import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, Pencil, Paperclip, Trash2 } from 'lucide-react'
import { MarkdownContent } from '../../shared/components/MarkdownContent'
import { useDialog } from '../../shared/components/Dialogs'
import { type Attachment, type DraftData, type Resource } from '../../shared/types'
import { Feedback, IconButton } from '../../shared/components/ui'
import { loadMaterial } from './materialApi'

export type MaterialRow = Resource & { position?: number; title?: string; category?: string; defaultLoad?: boolean }

export function MaterialCard({ novelId, row, edit, attach, remove, focus, active }: {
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
