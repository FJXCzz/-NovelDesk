import { useState } from 'react'
import { Settings2 } from 'lucide-react'
import { AppSettings } from './AppSettings'
import { Skills } from './Skills'
import { ModelSettings } from './ModelSettings'
import { PromptSettings } from './PromptSettings'

export function Settings() {
  const [page, setPage] = useState<'models' | 'prompts' | 'skills' | 'compression'>('models')
  return <main className="settings page-scroll">
    <div className="settings-inner">
      <div className="section-kicker"><Settings2 size={16} />工作区</div>
      <h1>设置</h1>
      <nav className="segmented settings-tabs" aria-label="设置类别">
        <button aria-pressed={page === 'models'} onClick={() => setPage('models')}>模型配置</button>
        <button aria-pressed={page === 'prompts'} onClick={() => setPage('prompts')}>写作提示词</button>
        <button aria-pressed={page === 'skills'} onClick={() => setPage('skills')}>Skills</button>
        <button aria-pressed={page === 'compression'} onClick={() => setPage('compression')}>上下文压缩</button>
      </nav>
      {page === 'models' && <ModelSettings />}
      {page === 'prompts' && <PromptSettings />}
      {page === 'skills' && <Skills />}
      {page === 'compression' && <AppSettings />}
    </div>
  </main>
}
