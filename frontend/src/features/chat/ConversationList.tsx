import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { LoaderCircle, MessageCircle, Pencil, Plus, Trash2 } from 'lucide-react'
import { presets, type Conversation } from '../../shared/types'
import { Feedback } from '../../shared/components/ui'
import { type ChatView } from './useChat'

type MenuPosition = { item: Conversation; x: number; y: number; trigger: HTMLButtonElement }
export function ConversationList({
  novel, novels, chooseNovel, conversations, selected, changeConversation,
  replies, renaming, deleting, rename, remove,
}: ChatView["navigation"]) {
  const [menu, setMenu] = useState<MenuPosition | null>(null)
  return <>
    <aside className="conversation-nav">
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
    </aside>
    {menu && <ConversationMenu position={menu} close={() => setMenu(null)}
      rename={renaming || deleting === menu.item.id ? undefined : () => void rename(menu.item)}
      remove={deleting || renaming || replies[menu.item.id]?.running ? undefined : () => void remove(menu.item)} />}
  </>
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
