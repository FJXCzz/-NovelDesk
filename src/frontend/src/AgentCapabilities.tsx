import type { AgentConfig, SkillSummary, ToolSummary } from './types'
import { Feedback } from './ui'
import './capabilities.css'

const names: Record<string, string> = {
  propose_prose: '生成正文',
  propose_overview: '生成故事概况',
  propose_setting_cards: '生成设定卡',
  propose_volume_outlines: '生成卷纲',
  propose_chapter_outlines: '生成章纲',
}

export function toolLabel(name: string) {
  return names[name] ?? name
}

export function AgentCapabilities({ tools, skills, value, onChange, busy, loading, error }: {
  tools: ToolSummary[]
  skills: SkillSummary[]
  value: AgentConfig
  onChange: (value: AgentConfig) => void
  busy: boolean
  loading: boolean
  error: unknown
}) {
  const enabled = skills.filter((skill) => skill.enabled)
  return <details className="writing-options capability-options">
    <summary>工具与 Skills · {value.tool_names.length} 项工具 / {value.skill_ids.length} 项 Skill</summary>
    <Feedback loading={loading} error={error} />
    <div className="capability-group">
      <div className="capability-heading"><strong>工具</strong>
        <button type="button" disabled={busy || loading} onClick={() => onChange({ ...value, tool_names: tools.map((tool) => tool.name) })}>全选</button>
        <button type="button" disabled={busy || loading} onClick={() => onChange({ ...value, tool_names: [] })}>清空</button>
      </div>
      {tools.map((tool) => <label key={tool.name} className="capability-choice" title={tool.description}>
        <input type="checkbox" disabled={busy} checked={value.tool_names.includes(tool.name)} onChange={(event) => {
          onChange({ ...value, tool_names: event.target.checked
            ? [...value.tool_names, tool.name] : value.tool_names.filter((name) => name !== tool.name) })
        }} />
        <span>{toolLabel(tool.name)}</span>
      </label>)}
    </div>
    <div className="capability-group">
      <div className="capability-heading"><strong>Skills</strong>
        <button type="button" disabled={busy || loading} onClick={() => onChange({ ...value, skill_ids: [] })}>清空</button>
      </div>
      {!enabled.length && !loading && <p className="capability-hint">在设置中创建并启用 Skill 后，可在这里选择。</p>}
      {enabled.map((skill) => <label key={skill.id} className="capability-choice">
        <input type="checkbox" disabled={busy} checked={value.skill_ids.includes(skill.id)} onChange={(event) => {
          onChange({ ...value, skill_ids: event.target.checked
            ? [...value.skill_ids, skill.id] : value.skill_ids.filter((id) => id !== skill.id) })
        }} />
        <span>{skill.name}<small>{skill.description}</small></span>
      </label>)}
      {!!value.skill_ids.length && <p className="capability-hint">已自动加入 Skill 读取工具。</p>}
    </div>
    <p className="capability-hint">首次发送时保存本会话的选择，续聊沿用。</p>
  </details>
}

export function SavedCapabilities({ value, skills }: { value: AgentConfig; skills: SkillSummary[] }) {
  return <details className="writing-options saved-capabilities">
    <summary>本会话工具与 Skills · {value.tool_names.length} / {value.skill_ids.length}</summary>
    <div className="capability-group">
      <div className="capability-heading"><strong>工具</strong></div>
      <div className="capability-hint">{value.tool_names.map(toolLabel).join('、') || '未选择'}</div>
    </div>
    <div className="capability-group">
      <div className="capability-heading"><strong>Skills</strong></div>
      <div className="capability-hint">{value.skill_ids.map((id) => {
        const skill = skills.find((item) => item.id === id)
        return skill ? skill.name + (skill.enabled ? '' : '（已停用）') : 'Skill #' + id
      }).join('、') || '未选择'}</div>
    </div>
  </details>
}
