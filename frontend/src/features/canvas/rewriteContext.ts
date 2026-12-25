import { fieldFor, type DraftData, type Kind } from '../../shared/types'

export function rewriteContext(kind: Kind, draft: DraftData, selection: { start: number; end: number }) {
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
