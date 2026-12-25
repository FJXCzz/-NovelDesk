import { kinds, type Attachment } from '../../shared/types'

export const MAX_ATTACHMENTS = 12

export function attachmentKey(item: Attachment) {
  if (item.kind === 'chat_quote') return JSON.stringify([item.kind, item.label, item.content])
  if (item.draft) return item.kind + ':' + item.draft.proposal_id + ':' + item.draft.item_index
  return item.kind + ':' + (item.resource_id ?? '')
}

export function attachmentLabel(item: Attachment, index: number) {
  const label = item.label ?? (item.kind === 'chat_quote' ? '聊天引用' : kinds[item.kind])
  return `引用 ${index + 1} · ${label}`
}
