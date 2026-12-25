import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createPortal } from 'react-dom'
import {
  ArrowUp, BookOpen, ChevronDown, LoaderCircle, Maximize2, MessageCircle, Minimize2, PanelLeft, Paperclip, Pencil, Plus, Trash2, X,
} from 'lucide-react'
import { MarkdownContent } from '../../shared/components/MarkdownContent'
import { useDialog } from '../../shared/components/Dialogs'
import { AgentCapabilities, SavedCapabilities } from './AgentCapabilities'
import { api, errorText, novelPath } from '../../shared/api/client'
import { ToolCallRecord } from './ToolCallRecord'
import { appendChatEvent, finishChat, streamChat, type ProposalEvent } from './stream'
import {
  kinds, kindKeys, presets, type Attachment, type Card, type Chapter, type Conversation,
  type Kind, type Message, type Novel, type Preset, type ProfileCatalog, type Volume,
  type AgentConfig, type SkillSummary, type ToolSummary,
} from '../../shared/types'
import { Feedback, IconButton } from '../../shared/components/ui'
import './chat.css'

type ContextUsage = { estimated_input_tokens: number; compression_trigger_tokens: number }

const usageNumber = new Intl.NumberFormat('zh-CN')

function ContextUsageMeter({ usage }: { usage: ContextUsage }) {
  const { estimated_input_tokens: used, compression_trigger_tokens: limit } = usage
  const percent = Math.round(used / limit * 100)
  const label = `已用 ${usageNumber.format(used)} · 共 ${usageNumber.format(limit)} · ${usageNumber.format(percent)}%`
  const fill = Math.min(100, used / limit * 100)
  return <span className="context-usage" tabIndex={0} role="meter" aria-label="上下文用量"
    aria-valuemin={0} aria-valuenow={Math.min(used, limit)} aria-valuemax={limit} aria-valuetext={label}>
    <span className="context-usage-ring" aria-hidden="true"
      style={{ background: `conic-gradient(var(--pine) ${fill}%, var(--line) 0)` }} />
    <span className="context-usage-tooltip" aria-hidden="true">{label}</span>
  </span>
}

type ModelSelection = { profile?: number; effort?: string | null }
type MenuPosition = { item: Conversation; x: number; y: number; trigger: HTMLButtonElement }
type ChatQuote = { thread: string; content: string; label: string; x: number; y: number }
type Reply = { messages: Message[]; running: boolean; error?: string }
const EMPTY_MESSAGES: Message[] = []
const MAX_ATTACHMENTS = 12
const MAX_ATTACHMENT_CHARS = 12_000

function selectionKey(id: string | null) {
  return id ?? 'new'
}

function attachmentKey(item: Attachment) {
  if (item.kind === 'chat_quote') return JSON.stringify([item.kind, item.label, item.content])
  if (item.draft) return item.kind + ':' + item.draft.proposal_id + ':' + item.draft.item_index
  return item.kind + ':' + (item.resource_id ?? '')
}

function attachmentLabel(item: Attachment, index: number) {
  const label = item.label ?? (item.kind === 'chat_quote' ? '聊天引用' : kinds[item.kind])
  return `引用 ${index + 1} · ${label}`
}

function readChatQuote(log: HTMLElement, thread: string): ChatQuote | null {
  const selection = window.getSelection()
  const content = selection?.toString().trim()
  if (!selection || selection.rangeCount !== 1 || !content) return null
  const range = selection.getRangeAt(0)
  const start = (range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement)
    ?.closest('.markdown-content')
  const end = (range.endContainer instanceof Element ? range.endContainer : range.endContainer.parentElement)
    ?.closest('.markdown-content')
  const message = start?.closest('article.message')
  if (!start || start !== end || !message || !log.contains(message)) return null

  const rect = range.getBoundingClientRect()
  const top = Math.max(rect.top, log.getBoundingClientRect().top)
  return {
    thread, content,
    label: message.classList.contains('assistant') ? '引用助手回复' : '引用我的消息',
    x: Math.max(8, Math.min(rect.left, window.innerWidth - 140)),
    y: Math.min(window.innerHeight - 40, top >= 48 ? top - 39 : rect.bottom + 6),
  }
}

export function Chat({
  novel, novels, chooseNovel, selected, select, attachments, setAttachments,
  proposal, finish, openAttachment,
}: {
  novel: Novel
  novels: Novel[]
  chooseNovel: (id: number) => void
  selected: string | null
  select: (id: string | null) => void
  attachments: Attachment[]
  setAttachments: (items: Attachment[]) => void
  proposal: (event: ProposalEvent) => void
  finish: (ids: Set<string>) => void
  openAttachment: (item: Attachment) => void
}) {
  const client = useQueryClient()
  const [navigation, setNavigation] = useState(true)
  const [texts, setTexts] = useState<Record<string, string>>({})
  const [preset, setPreset] = useState<Preset>('brainstorm')
  const [chapter, setChapter] = useState('')
  const [manualCards, setCardIds] = useState<number[] | null>(null)
  const [capabilities, setCapabilities] = useState<AgentConfig | null>(null)
  const [budget, setBudget] = useState(100000)
  const [recent, setRecent] = useState(10000)
  const [selections, setSelections] = useState<Record<string, ModelSelection>>({})
  const [replies, setReplies] = useState<Record<string, Reply>>({})
  const [errors, setErrors] = useState<Record<string, unknown>>({})
  const [deleting, setDeleting] = useState<string | null>(null)
  const [menu, setMenu] = useState<MenuPosition | null>(null)
  const [renaming, setRenaming] = useState(false)
  const openDialog = useDialog()
  const [pickerOpen, setPickerOpen] = useState(false)
  const [quote, setQuote] = useState<ChatQuote | null>(null)
  const [composerExpanded, setComposerExpanded] = useState(false)
  const composerInput = useRef<HTMLTextAreaElement>(null)
  const composerInputId = useId()

  const controllers = useRef(new Map<string, AbortController>())
  const mounted = useRef(false)
  const scroll = useRef<HTMLDivElement>(null)
  const followOutput = useRef(true)
  const lastShown = useRef<string | null>(selected)
  const latest = useRef({ selected, attachments, setAttachments })
  latest.current = { selected, attachments, setAttachments }

  const root = novelPath(novel.id)
  const key = selectionKey(selected)
  const reply = replies[key]
  const text = texts[key] ?? ''
  const locked = !!reply?.running
  const novelsKey = ['novel', novel.id] as const
  const usageKey = ['context-usage', novel.id] as const
  const activeQuote = quote?.thread === selected ? quote : null
  const conversations = useQuery({
    queryKey: [...novelsKey, 'conversations'],
    queryFn: () => api<Conversation[]>(root + '/conversations'),
  })
  const history = useQuery({
    queryKey: [...novelsKey, 'history', selected],
    queryFn: () => api<Message[]>(root + '/conversations/' + selected + '/messages'),
    enabled: selected !== null && !locked,
  })
  const contextUsage = useQuery({
    queryKey: [...usageKey, selected],
    queryFn: () => api<ContextUsage>(root + '/conversations/' + selected + '/context-usage'),
    enabled: selected !== null && !locked,
  })
  const profiles = useQuery({
    queryKey: ['profiles'], queryFn: () => api<ProfileCatalog>('/settings/model-profiles'),
  })
  const tools = useQuery({ queryKey: ['tools'], queryFn: () => api<ToolSummary[]>('/settings/tools') })
  const skills = useQuery({ queryKey: ['skills'], queryFn: () => api<SkillSummary[]>('/settings/skills') })
  const cards = useQuery({
    queryKey: [...novelsKey, 'cards'], queryFn: () => api<Card[]>(root + '/setting-cards'),
    enabled: !selected && preset !== 'brainstorm',
  })
  // null 跟随默认选择，空数组表示用户明确清空。
  const cardIds = manualCards ?? (cards.data ?? []).filter((card) => card.default_load).map((card) => card.id)
  const chapters = useQuery({
    queryKey: [...novelsKey, 'chapters'], queryFn: () => api<Chapter[]>(root + '/chapters'),
    enabled: !selected && preset === 'prose',
  })

  const row = conversations.data?.find((item) => item.id === selected)
  const selection = selections[key] ?? {}
  const profileId = selection.profile ?? row?.model_profile_id ?? profiles.data?.default_profile_id
  const profile = profileId == null ? undefined : profiles.data?.profiles[profileId]
  const changedModel = selection.profile !== undefined && selection.profile !== row?.model_profile_id
  const effort = selection.effort !== undefined ? selection.effort : changedModel ? null : row?.reasoning_effort
  const messages = reply?.messages ?? history.data ?? EMPTY_MESSAGES
  const availableTools = tools.data ?? []
  const availableSkills = skills.data ?? []
  const chosenCapabilities: AgentConfig = {
    tool_names: (capabilities?.tool_names ?? availableTools.map((item) => item.name))
      .filter((name) => availableTools.some((item) => item.name === name)),
    skill_ids: (capabilities?.skill_ids ?? []).filter((id) => availableSkills.some((item) => item.id === id)),
  }
  const catalogReady = tools.isSuccess && skills.isSuccess
  const canSubmit = !locked && (selected ? (!!reply || history.isSuccess) : catalogReady && (preset === 'brainstorm' || !!cards.data)) && !!text.trim()

  useEffect(() => {
    mounted.current = true
    const active = controllers.current
    return () => {
      mounted.current = false
      for (const controller of active.values()) controller.abort()
    }
  }, [])

  useLayoutEffect(() => {
    if (lastShown.current !== selected) {
      lastShown.current = selected
      followOutput.current = true
    }
    if (followOutput.current && scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight
  }, [messages, selected])

  function changeConversation(id: string | null) {
    if (id === selected) return
    latest.current = { ...latest.current, selected: id }
    setQuote(null)
    setAttachments([])
    setPickerOpen(false)
    if (!id) setCardIds(null)
    select(id)
  }

  function updateSelection(value: ModelSelection) {
    setSelections((old) => ({ ...old, [key]: value }))
  }

  useEffect(() => {
    if (!activeQuote) return
    const clear = () => setQuote(null)
    const clearOnSelectionChange = () => {
      if (window.getSelection()?.toString().trim() !== activeQuote.content) clear()
    }
    const clearOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') clear() }
    document.addEventListener('selectionchange', clearOnSelectionChange)
    document.addEventListener('keydown', clearOnEscape)
    window.addEventListener('resize', clear)
    return () => {
      document.removeEventListener('selectionchange', clearOnSelectionChange)
      document.removeEventListener('keydown', clearOnEscape)
      window.removeEventListener('resize', clear)
    }
  }, [activeQuote])

  function addQuote(item: ChatQuote) {
    if (item.thread !== selected || attachments.length >= MAX_ATTACHMENTS) return
    const attachment: Attachment = { kind: 'chat_quote', content: item.content, label: item.label }
    const block = `## ${attachmentLabel(attachment, attachments.length)}\n${item.content}`
    if ([...block].length > MAX_ATTACHMENT_CHARS) {
      setErrors((old) => ({ ...old, [key]: new Error('引用文字太长，请缩短选区。') }))
      return
    }
    if (!attachments.some((existing) => attachmentKey(existing) === attachmentKey(attachment))) {
      setAttachments([...attachments, attachment])
    }
    setQuote(null)
    window.getSelection()?.removeAllRanges()
    composerInput.current?.focus({ preventScroll: true })
  }

  function clearReply(id: string) {
    setReplies((old) => {
      const next = { ...old }
      delete next[id]
      return next
    })
  }

  async function savedMessages(id: string) {
    const queryKey = [...novelsKey, 'history', id]
    await client.cancelQueries({ queryKey, exact: true })
    return client.fetchQuery({
      queryKey,
      queryFn: () => api<Message[]>(root + '/conversations/' + id + '/messages'),
      staleTime: 0,
    })
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canSubmit || controllers.current.has(key)) return
    const message = text.trim()
    setErrors((old) => ({ ...old, [key]: null }))
    if (!selected && preset === 'prose' && !chapters.data?.some((item) => item.id === Number(chapter))) {
      setErrors((old) => ({ ...old, [key]: new Error('请选择目标章节。') }))
      return
    }
    if (!profile) {
      setErrors((old) => ({ ...old, [key]: new Error('请先在设置中添加并选择模型。') }))
      return
    }

    const controller = new AbortController()
    const sentAttachments = selected ? attachments : []
    const userMessage: Message = { role: 'user', text: message, attachments: sentAttachments }
    const optimistic: Message[] = [...messages, userMessage, { role: 'assistant', text: '' }]
    const body = {
      text: message,
      ...(changedModel ? { model_profile_id: profileId } : {}),
      ...(selection.effort !== undefined ? { reasoning_effort: selection.effort } : {}),
      ...(selected ? { attachments: sentAttachments } : {
        preset_id: preset,
        agent_config: chosenCapabilities,
        target_chapter_id: preset === 'prose' ? Number(chapter) : null,
        setting_card_ids: preset === 'brainstorm' ? [] : cardIds,
        max_chars: budget,
        recent_prose_chars: preset === 'prose' ? recent : 10000,
      }),
    }
    const path = selected ? root + '/conversations/' + selected + '/messages' : root + '/conversations'
    let thread = key
    let accepted = false
    const proposalIds = new Set<string>()
    controllers.current.set(key, controller)
    setReplies((old) => ({ ...old, [key]: { messages: optimistic, running: true } }))
    setTexts((old) => ({ ...old, [key]: '' }))
    setAttachments([])
    setPickerOpen(false)
    followOutput.current = true

    try {
      await streamChat(path, body, (event) => {
        if (event.type === 'conversation') {
          accepted = true
          if (selected) return
          const realId = event.conversation_id
          thread = realId
          // 有了正式会话 ID 后，后续片段只更新该线程，可同时开始另一会话。
          controllers.current.delete(key)
          controllers.current.set(realId, controller)
          setCapabilities(null)
          setReplies((old) => {
            const next = { ...old, [realId]: old[key] }
            delete next[key]
            return next
          })
          if (latest.current.selected === null) {
            latest.current = { ...latest.current, selected: realId }
            setCardIds(null)
            select(realId)
          }
          void conversations.refetch()
        } else if (event.type === 'text' || event.type === 'tool_call') {
          const id = thread
          setReplies((old) => {
            const running = old[id]
            if (!running) return old
            const updated = appendChatEvent(running.messages, event)
            return { ...old, [id]: { ...running, messages: updated } }
          })
        } else if (event.type === 'canvas_proposal') {
          proposalIds.add(event.proposal_id)
          proposal(event)
        }
      }, controller.signal)

      const id = thread
      try {
        // 后端可能保存多个助手回合。回复结束后重新读取正式历史。
        await savedMessages(id)
        clearReply(id)
      } catch {
        setReplies((old) => {
          const running = old[id]
          if (!running) return old
          return { ...old, [id]: { messages: finishChat(running.messages), running: false } }
        })
      }
      setSelections((old) => old[key] === selection ? { ...old, [key]: {} } : old)
    } catch (error) {
      if (!mounted.current) return
      const id = thread
      if (!accepted) {
        // HTTP 准备失败时乐观消息回退到编辑框，引用仍可修改后重试。
        clearReply(id)
        setTexts((old) => ({ ...old, [key]: old[key] || text }))
        if (sentAttachments.length && latest.current.selected === selected) {
          const merged = new Map([...sentAttachments, ...latest.current.attachments].map((item) => [attachmentKey(item), item]))
          latest.current.setAttachments([...merged.values()].slice(0, MAX_ATTACHMENTS))
        }
        setErrors((old) => ({ ...old, [id]: error }))
      } else {
        const saved = await savedMessages(id).catch(() => undefined)
        setReplies((old) => {
          const received = finishChat(old[id]?.messages ?? [])
          return { ...old, [id]: { messages: saved ?? received, running: false, error: errorText(error) } }
        })
      }
    } finally {
      for (const id of new Set([key, thread])) {
        if (controllers.current.get(id) === controller) controllers.current.delete(id)
      }
      finish(proposalIds)
      if (mounted.current) {
        if (accepted) void client.invalidateQueries({ queryKey: [...usageKey, thread], exact: true })
        void conversations.refetch()
      }
    }
  }

  async function rename(item: Conversation) {
    const title = await openDialog({
      title: '重命名会话', action: '保存', initialValue: item.title || presets[item.preset], maxLength: 120,
    })
    if (title === null || title === item.title) return
    setRenaming(true)
    try {
      await api(root + '/conversations/' + item.id, 'PATCH', { title })
      await conversations.refetch()
    } catch (error) {
      setErrors((old) => ({ ...old, [selectionKey(latest.current.selected)]: error }))
    } finally {
      setRenaming(false)
    }
  }

  async function remove(item: Conversation) {
    const { id } = item
    if (deleting || controllers.current.has(id)) return
    const result = await openDialog({
      title: '删除会话',
      description: `删除「${item.title || presets[item.preset]}」及其聊天记录？`,
      action: '删除', danger: true,
    })
    if (result === null || controllers.current.has(id)) return
    setDeleting(id)
    try {
      await api(root + '/conversations/' + id, 'DELETE')
      if (latest.current.selected === id) changeConversation(null)
      clearReply(id)
      client.removeQueries({ queryKey: [...novelsKey, 'history', id], exact: true })
      client.removeQueries({ queryKey: [...usageKey, id], exact: true })
      await conversations.refetch()
    } catch (error) {
      setErrors((old) => ({ ...old, [selectionKey(latest.current.selected)]: error }))
    } finally {
      setDeleting(null)
    }
  }

  return <div className={'chat-shell' + (navigation ? '' : ' nav-collapsed')}>
    {navigation && <aside className="conversation-nav">
      <label className="nav-label" htmlFor={'novel-picker-' + novel.id}>当前小说</label>
      <select id={'novel-picker-' + novel.id} value={novel.id} onChange={(event) => chooseNovel(Number(event.target.value))}>
        {novels.map((item) => <option key={item.id} value={item.id}>{item.title || '未命名小说'}</option>)}
      </select>
      <button className="new-chat" onClick={() => changeConversation(null)}><Plus size={15} />新会话</button>
      <div className="nav-label">会话记录</div>
      <div className="scroll conversation-list">
        <Feedback loading={conversations.isLoading} error={conversations.error} />
        {conversations.data?.map((item) => <div className={'conversation-row' + (item.id === selected ? ' active' : '')} key={item.id}>
          <button type="button" onClick={() => changeConversation(item.id)} aria-current={item.id === selected ? 'true' : undefined}
            onContextMenu={(event) => {
              event.preventDefault()
              const trigger = event.currentTarget
              const bounds = trigger.getBoundingClientRect()
              setMenu({ item, trigger, x: event.clientX || bounds.left, y: event.clientY || bounds.bottom })
            }}
            onKeyDown={(event) => {
              if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return
              event.preventDefault()
              const trigger = event.currentTarget
              const bounds = trigger.getBoundingClientRect()
              setMenu({ item, trigger, x: bounds.left, y: bounds.bottom })
            }}>
            <MessageCircle size={14} /><span>{item.title || presets[item.preset]}</span>
            {replies[item.id]?.running && <LoaderCircle size={13} className="spin" aria-label="正在生成" />}
          </button>
        </div>)}
      </div>
    </aside>}
    {navigation && menu && <ConversationMenu position={menu} close={() => setMenu(null)}
      rename={renaming || deleting === menu.item.id ? undefined : () => void rename(menu.item)}
      remove={deleting || renaming || replies[menu.item.id]?.running ? undefined : () => void remove(menu.item)} />}
    <div className="chat-main">
      <header className="chat-head">
        <IconButton label={navigation ? '收起会话导航' : '展开会话导航'} onClick={() => setNavigation(!navigation)}><PanelLeft size={17} /></IconButton>
        <strong>{selected ? row?.title || '写作会话' : '新会话'}</strong>
      </header>
      <div ref={scroll} className="chat-log scroll" aria-label="聊天记录"
        onPointerUp={(event) => setQuote(selected ? readChatQuote(event.currentTarget, selected) : null)}
        onKeyUp={(event) => {
          if (event.shiftKey || event.key === 'Shift') {
            setQuote(selected ? readChatQuote(event.currentTarget, selected) : null)
          }
        }}
        onScroll={(event) => {
          const node = event.currentTarget
          followOutput.current = node.scrollHeight - node.scrollTop - node.clientHeight < 64
          if (activeQuote) setQuote(null)
        }}>
        {selected && !reply && <Feedback loading={history.isLoading} error={history.error} />}
        {!messages.length && !selected && <div className="chat-empty">
          <div className="chat-empty-icon"><BookOpen size={26} strokeWidth={1.5} /></div>
          <h2>从一个想法开始</h2>
          <p>构思新故事、梳理大纲，或写下下一章。</p>
        </div>}
        {messages.map((item, index) => item.role === 'tool'
          ? <ToolCallRecord key={`${selected}-${index}-${item.call_id}`} item={item} />
          : <article key={index} className={'message ' + item.role}
          aria-label={item.role === 'user' ? '你的消息' : '助手回复'}>
          {item.role === 'assistant'
            ? (item.text ? <MarkdownContent text={item.text} /> : locked && <span className="thinking"><LoaderCircle className="spin" size={15} />正在生成</span>)
            : <UserMessageBody key={selected ?? "new"} text={item.text} />}
          {!!item.attachments?.length && <div className="chips">{item.attachments.map((attachment, i) =>
            <HistoryAttachment key={i} item={attachment} label={attachmentLabel(attachment, i)} openSource={openAttachment} />)}</div>}
        </article>)}
      </div>
      {activeQuote && createPortal(<button type="button" className="chat-quote-action"
        style={{ left: activeQuote.x, top: activeQuote.y }}
        title={attachments.length >= MAX_ATTACHMENTS ? '本轮引用已满' : undefined}
        disabled={attachments.length >= MAX_ATTACHMENTS}
        onMouseDown={(event) => event.preventDefault()} onClick={() => addQuote(activeQuote)}>
        <Paperclip size={14} />引用到对话
      </button>, document.body)}
      <form className="composer" onSubmit={(event) => void send(event)}>
        <Feedback error={errors[key] || reply?.error || profiles.error} />
        {!selected && <div className="first-options">
          <div className="segmented chat-presets">
            {Object.entries(presets).map(([id, label]) => <button type="button" key={id}
              aria-pressed={preset === id} onClick={() => setPreset(id as Preset)}>{label}</button>)}
          </div>
          <AgentCapabilities tools={availableTools} skills={availableSkills} value={chosenCapabilities}
            onChange={setCapabilities} busy={locked} loading={tools.isLoading || skills.isLoading}
            error={tools.error || skills.error} />
          {preset === 'prose' && <label className="target-chapter">目标章
            <select aria-label="目标章" required value={chapter} onChange={(event) => setChapter(event.target.value)}>
              <option value="">选择目标章节</option>
              {chapters.data?.map((item) => <option key={item.id} value={item.id}>
                {'第 ' + item.position + ' 章 · ' + (item.title || '未命名')}
              </option>)}
            </select>
          </label>}
          {preset !== 'brainstorm' && <details className="writing-options">
            <summary>设定卡与资料预算 · 已选 {cardIds.length} 张</summary>
            <Feedback loading={cards.isLoading || chapters.isLoading} error={cards.error || chapters.error}>
              {!cards.data?.length && '暂无已保存的设定卡'}
            </Feedback>
            <div className="capability-heading"><strong>设定卡</strong>
              <button type="button" disabled={locked || cards.isLoading} onClick={() => setCardIds((cards.data ?? []).map((card) => card.id))}>全选</button>
              <button type="button" disabled={locked || cards.isLoading} onClick={() => setCardIds([])}>清空</button>
            </div>
            <div className="card-choices">
              {cards.data?.map((card) => <label key={card.id}>
                <input type="checkbox" disabled={locked} checked={cardIds.includes(card.id)} onChange={(event) => {
                  const checked = event.target.checked
                  setCardIds(checked ? [...cardIds, card.id] : cardIds.filter((id) => id !== card.id))
                }} />{card.name}{card.default_load && ' · 默认加载'}
              </label>)}
            </div>
            <div className="budget-fields">
              <label>资料字符上限
                <input type="number" min={1} required value={budget} onChange={(event) => setBudget(Number(event.target.value))} />
              </label>
              {preset === 'prose' && <label>近期正文字符上限
                <input type="number" min={0} required value={recent} onChange={(event) => setRecent(Number(event.target.value))} />
              </label>}
            </div>
          </details>}
        </div>}
        {selected && row?.agent_config && <SavedCapabilities value={row.agent_config} tools={availableTools} skills={availableSkills} />}
        {!!attachments.length && <div className="chips composer-attachments">{attachments.map((item, index) =>
          <button className="chat-chip" type="button" key={index} aria-label={'移除' + attachmentLabel(item, index)}
            onClick={() => setAttachments(attachments.filter((_, i) => i !== index))}>
            {attachmentLabel(item, index)}<X size={13} />
          </button>)}</div>}
        <div className="composer-box">
          <div className={'composer-editor' + (composerExpanded ? ' expanded' : '')}>
            <textarea id={composerInputId} ref={composerInput} aria-label="消息"
              placeholder="写下你的想法或写作要求…" value={text} rows={3}
              onChange={(event) => {
                const value = event.target.value
                setTexts((old) => ({ ...old, [key]: value }))
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing) {
                  event.preventDefault()
                  event.currentTarget.form?.requestSubmit()
                }
              }} />
            <IconButton className="icon-button composer-expand"
              label={composerExpanded ? '收起输入框' : '展开输入框'} aria-controls={composerInputId} aria-expanded={composerExpanded}
              onClick={() => {
                setComposerExpanded(!composerExpanded)
                composerInput.current?.focus({ preventScroll: true })
              }}>
              {composerExpanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            </IconButton>
          </div>
          <div className="composer-bar">
            {selected && <div className="chat-picker-anchor">
              <IconButton label={pickerOpen ? '关闭引用面板' : '引用小说资料'} aria-expanded={pickerOpen} onClick={() => setPickerOpen(!pickerOpen)}>
                {pickerOpen ? <X size={16} /> : <Paperclip size={16} />}
              </IconButton>
              {pickerOpen && <AttachmentPicker novelId={novel.id} selected={attachments} close={() => setPickerOpen(false)}
                attach={(item) => setAttachments([...attachments, item])} />}
            </div>}
            <select aria-label="会话模型" disabled={locked || profiles.isLoading} value={profileId ?? ''}
              onChange={(event) => updateSelection({ profile: Number(event.target.value) })}>
              {!profile && <option value={profileId ?? ''}>选择模型</option>}
              {Object.entries(profiles.data?.profiles ?? {}).map(([id, item]) => <option key={id} value={id}>{item.name}</option>)}
            </select>
            {!!profile?.supported_reasoning_efforts.length && <select aria-label="思考程度" disabled={locked}
              value={effort ?? profile.default_reasoning_effort ?? ''}
              onChange={(event) => {
                const value = event.target.value
                updateSelection({ ...selection, effort: value === profile.default_reasoning_effort ? null : value || null })
              }}>
              {!profile.default_reasoning_effort && <option value="">未指定</option>}
              {profile.supported_reasoning_efforts.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>}
            {selected && contextUsage.data && <ContextUsageMeter usage={contextUsage.data} />}
            <button className="send" type="submit" disabled={!canSubmit} aria-label={!selected && preset === 'prose' ? '开始写作' : '发送消息'}>
              {locked ? <LoaderCircle className="spin" size={17} /> : <ArrowUp size={19} strokeWidth={2.25} />}
            </button>
          </div>
        </div>
      </form>
    </div>
  </div>
}

function ConversationMenu({ position, close, rename, remove }: {
  position: MenuPosition
  close: () => void
  rename?: () => void
  remove?: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const dismiss = useRef(close)
  dismiss.current = close
  useLayoutEffect(() => {
    const node = ref.current!
    const gutter = 8
    node.style.left = Math.max(gutter, Math.min(position.x, window.innerWidth - node.offsetWidth - gutter)) + 'px'
    node.style.top = Math.max(gutter, Math.min(position.y, window.innerHeight - node.offsetHeight - gutter)) + 'px'
    const first = node.querySelector<HTMLButtonElement>('button:enabled')
    if (first) first.focus()
    else node.focus()
  }, [position])

  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) dismiss.current()
    }
    const resize = () => dismiss.current()
    document.addEventListener('pointerdown', outside)
    window.addEventListener('resize', resize)
    return () => {
      document.removeEventListener('pointerdown', outside)
      window.removeEventListener('resize', resize)
    }
  }, [])

  function select(action?: () => void) {
    close()
    position.trigger.focus()
    action?.()
  }

  return createPortal(<div ref={ref} className="conversation-menu" role="group" aria-label="会话操作" tabIndex={-1}
    onKeyDown={(event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        select()
      }
    }}
    onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) close()
    }}>
    <button type="button" disabled={!rename} onClick={() => select(rename)}><Pencil size={15} />重命名</button>
    <button type="button" className="delete" disabled={!remove} onClick={() => select(remove)}><Trash2 size={15} />删除</button>
  </div>, document.body)
}

function AttachmentPicker({ novelId, selected, attach, close }: {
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


function UserMessageBody({ text }: { text: string }) {
  const body = useRef<HTMLDivElement>(null)
  const id = useId()
  const [long, setLong] = useState(false)
  const [expanded, setExpanded] = useState(false)

  useLayoutEffect(() => {
    const node = body.current!
    // 测量完整 Markdown 的实际高度，拖动分栏、图片加载后都重新判断。
    const measure = () => {
      const line = parseFloat(getComputedStyle(node).lineHeight)
      setLong(node.getBoundingClientRect().height > line * 8 + 1)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [text])

  return <>
    <div id={id} className={long && !expanded ? 'user-text-folded' : undefined}>
      <div ref={body} className="user-text"><MarkdownContent text={text} /></div>
    </div>
    {long && <button type="button" className="user-text-toggle" aria-expanded={expanded}
      aria-controls={id} onClick={() => {
        if (expanded) body.current?.closest('article')?.scrollIntoView({ block: 'start' })
        setExpanded(!expanded)
      }}>
      {expanded ? '收起' : '展开全部'}<ChevronDown size={14} className={expanded ? 'rotated' : ''} />
    </button>}
  </>
}

function HistoryAttachment({ item, label, openSource }: {
  item: Attachment; label: string; openSource: (item: Attachment) => void
}) {
  const [anchor, setAnchor] = useState<DOMRect | null>(null)
  const [expanded, setExpanded] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const chip = <><Paperclip size={12} />{label}</>
  useEffect(() => {
    if (!anchor) return
    const hide = () => setAnchor(null)
    window.addEventListener('scroll', hide, true)
    window.addEventListener('resize', hide)
    return () => {
      window.removeEventListener('scroll', hide, true)
      window.removeEventListener('resize', hide)
    }
  }, [anchor])
  useEffect(() => {
    if (expanded) dialog.current?.showModal()
  }, [expanded])

  // 旧消息或仍在发送的资料可能只有定位信息，保持原有跳转行为。
  if (item.content == null) {
    return item.kind === 'chat_quote'
      ? <span className="chat-chip" title="此条历史未保存原文">{chip}</span>
      : <button type="button" className="chat-chip" onClick={() => openSource(item)}>{chip}</button>
  }
  const above = anchor && anchor.top > window.innerHeight / 2
  return <>
    <button type="button" className="chat-chip" aria-haspopup="dialog"
      onPointerEnter={(event) => {
        if (event.pointerType === 'mouse') setAnchor(event.currentTarget.getBoundingClientRect())
      }}
      onPointerLeave={() => setAnchor(null)}
      onClick={() => { setAnchor(null); setExpanded(true) }}>
      {chip}
    </button>
    {anchor && createPortal(<div className="snapshot-tip" role="tooltip" style={{
      left: Math.max(12, Math.min(anchor.left, window.innerWidth - 384)),
      ...(above ? { bottom: window.innerHeight - anchor.top + 6 } : { top: anchor.bottom + 6 }),
    }}>
      <strong>发送时的引用 · 点击查看全文</strong>
      <div>{item.content.slice(0, 350) || '（空内容）'}</div>
    </div>, document.body)}
    {expanded && createPortal(<dialog ref={dialog} className="app-dialog snapshot-dialog"
      aria-labelledby={titleId} onClose={() => setExpanded(false)}>
      <header>
        <h2 id={titleId}>{label}</h2>
        <button type="button" aria-label="关闭" onClick={() => dialog.current?.close()}><X size={16} /></button>
      </header>
      <section><MarkdownContent text={item.content || '（空内容）'} /></section>
      <footer>
        <small>发送时的引用快照</small>
        {item.kind !== 'chat_quote' && <button type="button" onClick={() => {
          dialog.current?.close()
          openSource(item)
        }}>{item.draft ? '打开画布稿件' : '打开当前资料'}</button>}
      </footer>
    </dialog>, document.body)}
  </>
}
