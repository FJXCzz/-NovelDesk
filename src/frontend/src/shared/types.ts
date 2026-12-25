export const kinds = {
  overview: '故事概况',
  setting_card: '设定卡',
  volume_outline: '卷纲',
  chapter_outline: '章纲',
  prose: '正文',
} as const

export type Kind = keyof typeof kinds
export const kindKeys = Object.keys(kinds) as Kind[]
export const presets = { brainstorm: '新书构思', outline: '大纲与设定', prose: '正文写作' } as const
export type Preset = keyof typeof presets
export type Novel = { id: number; title: string; overview: string; updated_at: string }
export type Card = { id: number; kind: string; name: string; description: string; default_load: boolean; current_state: Record<string, string> }
export type Volume = { id: number; position: number; title: string; outline: string }
export type Chapter = { id: number; position: number; volume_id: number | null; title: string }
export type AgentConfig = { tool_names: string[]; skill_ids: number[] }
export type ToolSummary = { name: string; display_name: string; description: string }
export type SkillInput = { name: string; description: string; content: string }
export type SkillSummary = Omit<SkillInput, 'content'> & { id: number; created_at: string; updated_at: string }
export type Skill = SkillSummary & { content: string }
export type Conversation = { agent_config: AgentConfig; id: string; title: string; preset: Preset; model_profile_id?: number | null; reasoning_effort?: string | null }
export type Attachment = { kind: Kind | 'chat_quote'; resource_id?: number | null; content?: string; label?: string; draft?: { proposal_id: string; item_index: number } | null }
export type ToolFields = {
  call_id: string
  name: string
  args?: Record<string, unknown>
  result?: string
  skill_name?: string
}
export type ToolRecord = ToolFields & {
  role: 'tool'
  status: 'generating' | 'running' | 'completed' | 'failed' | 'interrupted'
}
export type Message = ToolRecord | { role: 'user' | 'assistant'; text: string; attachments?: Attachment[] }
export type Profile = {
  name: string
  has_api_key: boolean
  config: { model: string; model_provider: string; base_url?: string; [key: string]: unknown }
  supported_reasoning_efforts: string[]
  default_reasoning_effort: string | null
}
export type ProfileInput = Omit<Profile, 'has_api_key'> & { api_key?: string | null }
export type ProfileCatalog = { profiles: Record<number, Profile>; default_profile_id: number | null }
export type PromptVersion = { name: string; content: string }
export type PromptCatalog = { versions: Record<string, PromptVersion>; default_version: string | null }

export type Resource = { kind: Kind; id: number; label: string }
export type DraftData = {
  title?: string; position?: number; overview?: string; content?: string; outline?: string
  kind?: string; name?: string; description?: string; default_load?: boolean; current_state?: Record<string, string>
}
export type Target = { novel_id?: number; card_id?: number; chapter_id?: number; volume_id?: number }
export type Draft = {
  key: string
  kind: Kind
  label: string
  data: DraftData
  target?: Target
  proposalId?: string
  itemIndex?: number
  status: 'streaming' | 'ready' | 'failed' | 'saved'
  error?: string
}
export const fieldFor = (kind: Kind) =>
  kind === 'overview' ? 'overview' : kind === 'prose' ? 'content' : kind === 'setting_card' ? 'description' : 'outline'
