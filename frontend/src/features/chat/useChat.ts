import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useDialog } from '../../shared/components/Dialogs'
import { api, errorText, novelPath } from '../../shared/api/client'
import { appendChatEvent, finishChat, streamChat, type ProposalEvent } from './stream'
import { presets, type Attachment, type Card, type Chapter, type Conversation, type Message, type Novel, type Preset, type ProfileCatalog, type AgentConfig, type SkillSummary, type ToolSummary } from '../../shared/types'
import { attachmentKey, attachmentLabel, MAX_ATTACHMENTS } from './attachments'

export type ContextUsage = { estimated_input_tokens: number; compression_trigger_tokens: number }
type ModelSelection = { profile?: number; effort?: string | null }
export type ChatQuote = { thread: string; content: string; label: string; x: number; y: number }
type Reply = { messages: Message[]; running: boolean; error?: string }
const EMPTY_MESSAGES: Message[] = []
const MAX_ATTACHMENT_CHARS = 12_000

function selectionKey(id: string | null) {
  return id ?? 'new'
}

export type ChatProps = {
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
}

export type ChatView = ReturnType<typeof useChat>

// 每本小说只创建一份会话状态，输入和流式回复按会话 ID 隔离。
export function useChat({
  novel, novels, chooseNovel, selected, select, attachments, setAttachments,
  proposal, finish, openAttachment,
}: ChatProps) {
  const client = useQueryClient()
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
  const [renaming, setRenaming] = useState(false)
  const openDialog = useDialog()
  const [pickerOpen, setPickerOpen] = useState(false)
  const [quote, setQuote] = useState<ChatQuote | null>(null)
  const composerInput = useRef<HTMLTextAreaElement>(null)
  const controllers = useRef(new Map<string, AbortController>())
  const mounted = useRef(false)
  const followOutput = useRef(true)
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

  return {
    title: selected ? row?.title || "写作会话" : "新会话",
    navigation: {
      novel, novels, chooseNovel, conversations, selected, changeConversation,
      replies, renaming, deleting, rename, remove,
    },
    log: {
      selected, reply, history, messages, locked, openAttachment,
      attachments, activeQuote, setQuote, addQuote, followOutput,
    },
    input: {
      send, profiles, selected, preset, locked, attachments, setAttachments,
      text, pickerOpen, setPickerOpen, composerInput, novel, profileId, profile,
      updateSelection, effort, selection, contextUsage, canSubmit,
      error: errors[key] || reply?.error || profiles.error,
      changeText: (value: string) => setTexts((old) => ({ ...old, [key]: value })),
      options: {
        selected, row, preset, setPreset, availableTools, availableSkills, chosenCapabilities,
        setCapabilities, locked, tools, skills, chapter, setChapter, chapters,
        cardIds, setCardIds, cards, budget, setBudget, recent, setRecent,
      },
    },
  }
}
