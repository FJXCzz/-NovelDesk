import { useState } from 'react'
import { type PaneId } from './layout'
import { type Attachment } from '../../shared/types'
import { MAX_ATTACHMENTS } from '../chat/attachments'

// 工作区持有每个会话各自的引用列表，三个栏目都通过这个入口读写。
export function useAttachments(selected: string | null, setNotice: (text: string) => void, enable: (pane: PaneId) => void) {
  const [attachmentLists, setAttachmentLists] = useState<Record<string, Attachment[]>>({})
  const attachments = selected ? attachmentLists[selected] ?? [] : []
  function setAttachments(items: Attachment[]) {
    if (!selected) return
    setAttachmentLists((previous) => ({ ...previous, [selected]: items }))
  }

  function attach(item: Attachment) {
    if (!selected) return
    if (attachments.length >= MAX_ATTACHMENTS) {
      setNotice('一条续聊最多附带 ' + MAX_ATTACHMENTS + ' 项资料。')
      return
    }
    const exists = attachments.some((previous) => previous.kind === item.kind &&
      previous.resource_id === item.resource_id && previous.content === item.content &&
      previous.draft?.proposal_id === item.draft?.proposal_id && previous.draft?.item_index === item.draft?.item_index)
    if (!exists) setAttachments([...attachments, item])
    setNotice(exists ? '已在聊天引用中。' : '已附到当前聊天。')
    enable('chat')
  }

  return { attachments, setAttachments, attach }
}
