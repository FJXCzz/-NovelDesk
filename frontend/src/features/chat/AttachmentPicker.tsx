import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Plus, X } from 'lucide-react'
import { api, novelPath } from '../../shared/api/client'
import { kinds, kindKeys, type Attachment, type Card, type Chapter, type Kind, type Volume } from '../../shared/types'
import { Feedback, IconButton } from '../../shared/components/ui'
import { attachmentKey, MAX_ATTACHMENTS } from './attachments'

export function AttachmentPicker({ novelId, selected, attach, close }: {
  novelId: number
  selected: Attachment[]
  attach: (item: Attachment) => void
  close: () => void
}) {
  const [kind, setKind] = useState<Kind>('setting_card')
  const root = novelPath(novelId)
  const cards = useQuery({
    queryKey: ['novel', novelId, 'cards'], queryFn: () => api<Card[]>(root + '/setting-cards'), enabled: kind === 'setting_card',
  })
  const chapters = useQuery({
    queryKey: ['novel', novelId, 'chapters'], queryFn: () => api<Chapter[]>(root + '/chapters'),
    enabled: kind === 'chapter_outline' || kind === 'prose',
  })
  const volumes = useQuery({
    queryKey: ['novel', novelId, 'attachment-volumes'], queryFn: () => api<Volume[]>(root + '/volumes'), enabled: kind === 'volume_outline',
  })
  const chosenKeys = new Set(selected.map(attachmentKey))
  let items: Attachment[] = []
  let query = null
  if (kind === 'overview') items = [{ kind, label: kinds[kind] }]
  else if (kind === 'setting_card') {
    query = cards
    items = (cards.data ?? []).map((card) => ({ kind, resource_id: card.id, label: card.name }))
  } else if (kind === 'volume_outline') {
    query = volumes
    items = (volumes.data ?? []).map((volume) => ({
      kind, resource_id: volume.id, label: '第 ' + volume.position + ' 卷 · ' + (volume.title || '未命名'),
    }))
  } else {
    query = chapters
    items = (chapters.data ?? []).map((chapter) => ({
      kind, resource_id: chapter.id, label: '第 ' + chapter.position + ' 章 · ' + (chapter.title || '未命名'),
    }))
  }
  return <section className="chat-picker" aria-label="引用小说资料" onKeyDown={(event) => {
    if (event.key === 'Escape') close()
  }}>
    <div className="chat-picker-head"><strong>引用小说资料</strong>
      <IconButton label="关闭引用选择" onClick={close}><X size={15} /></IconButton>
    </div>
    <div className="segmented">{kindKeys.map((item) =>
      <button type="button" key={item} aria-pressed={kind === item} onClick={() => setKind(item)}>{kinds[item]}</button>)}</div>
    <Feedback error={query?.error} loading={query?.isLoading}>{!items.length && '暂无资料'}</Feedback>
    <div className="scroll chat-picker-list">
      {items.map((item) => {
        const alreadyAdded = chosenKeys.has(attachmentKey(item))
        return <button type="button" key={attachmentKey(item)} disabled={alreadyAdded || selected.length >= MAX_ATTACHMENTS}
          onClick={() => attach(item)}><span>{item.label}</span>{alreadyAdded ? <small>已引用</small> : <Plus size={14} />}</button>
      })}
    </div>
    <footer>已选 {selected.length} / {MAX_ATTACHMENTS}</footer>
  </section>
}
