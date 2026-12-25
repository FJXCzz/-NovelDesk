import { useState } from 'react'
import { PanelLeft } from 'lucide-react'
import { IconButton } from '../../shared/components/ui'
import { useChat, type ChatProps } from './useChat'
import { ConversationList } from './ConversationList'
import { MessageList } from './MessageList'
import { ChatInput } from './ChatInput'
import './chat.css'

export function Chat(props: ChatProps) {
  const [navigation, setNavigation] = useState(true)
  const view = useChat(props)
  return <div className={'chat-shell' + (navigation ? '' : ' nav-collapsed')}>
    {navigation && <ConversationList {...view.navigation} />}
    <div className="chat-main">
      <header className="chat-head">
        <IconButton label={navigation ? '收起会话导航' : '展开会话导航'} onClick={() => setNavigation(!navigation)}><PanelLeft size={17} /></IconButton>
        <strong>{view.title}</strong>
      </header>
      <MessageList {...view.log} />
      <ChatInput {...view.input} />
    </div>
  </div>
}
