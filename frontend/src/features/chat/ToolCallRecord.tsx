import { Check, ChevronRight, CircleAlert, LoaderCircle } from 'lucide-react'
import { useState } from 'react'
import { MarkdownContent } from '../../shared/components/MarkdownContent'
import type { ToolRecord } from '../../shared/types'

const tools: Record<string, string> = {
  load_skill: '加载 Skill', propose_prose: '生成正文候选', propose_overview: '生成故事概况候选',
  propose_setting_cards: '生成设定卡候选', propose_setting_card_states: '生成状态更新候选',
  propose_volume_outlines: '生成卷纲候选', propose_chapter_outlines: '生成章纲候选',
}

function target(item: ToolRecord) {
  const args = item.args
  if (item.name === 'load_skill') return item.skill_name ?? (args?.skill_id ? 'ID ' + args.skill_id : '')
  if (item.name === 'propose_prose' && args?.position) return '第 ' + args.position + ' 章'
  if (Array.isArray(args?.items)) {
    const rows = args.items
    if (item.name.startsWith('propose_setting_card')) {
      return rows.length === 1 ? String(rows[0]?.name ?? rows[0]?.target_name ?? '') : rows.length + ' 张'
    }
    const unit = item.name === 'propose_volume_outlines' ? '卷' : '章'
    return rows.length === 1 && rows[0]?.position ? '第 ' + rows[0].position + ' ' + unit : rows.length + ' ' + unit
  }
  return ''
}

export function ToolCallRecord({ item }: { item: ToolRecord }) {
  const [open, setOpen] = useState(false)
  const { status, args, result } = item
  const pending = status === 'running' || status === 'generating'
  const Icon = pending ? LoaderCircle : status === 'completed' ? Check : CircleAlert
  const label = tools[item.name] ?? item.name
  const detail = target(item)
  const title = status === 'completed' ? '已' + label
    : status === 'failed' ? label + '失败' : status === 'interrupted' ? label + '未完成'
    : status === 'generating' ? label + ' · 正在生成参数' : '正在' + label
  return <div className={'tool-record ' + status}>
    <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
      <Icon size={15} className={pending ? 'spin' : ''} />
      <span>{title}{detail && ' · ' + detail}</span>
      <ChevronRight size={14} />
    </button>
    {open && <section>
      <code>{item.name}</code>
      {args && <><h4>调用参数</h4><pre>{JSON.stringify(args, null, 2)}</pre></>}
      {result != null && <><h4>执行结果</h4>
        {item.name === 'load_skill' && status === 'completed'
          ? <MarkdownContent text={result} /> : <pre>{result}</pre>}</>}
      {result == null && <p>{pending ? '等待工具返回…' : '未收到执行结果'}</p>}
    </section>}
  </div>
}
