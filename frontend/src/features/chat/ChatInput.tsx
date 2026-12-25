import { useId, useState } from 'react'
import { ArrowUp, LoaderCircle, Maximize2, Minimize2, Paperclip, X } from 'lucide-react'
import { Feedback, IconButton } from '../../shared/components/ui'
import { attachmentLabel } from './attachments'
import { type ChatView, type ContextUsage } from './useChat'
import { AttachmentPicker } from './AttachmentPicker'
import { ConversationOptions } from './ConversationOptions'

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

export function ChatInput({
  send, profiles, selected, preset, locked, attachments, setAttachments,
  text, pickerOpen, setPickerOpen, composerInput, novel, profileId, profile,
  updateSelection, effort, selection, contextUsage, canSubmit,
  error, changeText, options,
}: ChatView["input"]) {
  const [composerExpanded, setComposerExpanded] = useState(false)
  const composerInputId = useId()
  return <form className="composer" onSubmit={(event) => void send(event)}>
    <Feedback error={error} />
    <ConversationOptions {...options} />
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
            changeText(value)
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
}
