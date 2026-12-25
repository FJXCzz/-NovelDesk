import { AgentCapabilities, SavedCapabilities } from './AgentCapabilities'
import { presets, type Preset } from '../../shared/types'
import { Feedback } from '../../shared/components/ui'
import { type ChatView } from './useChat'

export function ConversationOptions({
  selected, row, preset, setPreset, availableTools, availableSkills, chosenCapabilities,
  setCapabilities, locked, tools, skills, chapter, setChapter, chapters,
  cardIds, setCardIds, cards, budget, setBudget, recent, setRecent,
}: ChatView['input']['options']) {
  return <>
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
  </>
}
