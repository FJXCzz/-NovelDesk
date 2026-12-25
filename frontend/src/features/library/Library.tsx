import { useRef, useState } from 'react'
import { ArrowRight, BookOpen, LibraryBig, Plus, RotateCw } from 'lucide-react'
import type { Novel } from '../../shared/types'
import { Feedback, IconButton } from '../../shared/components/ui'

const coverColors = ['moss', 'clay', 'ink', 'honey'] as const
const dateFormat = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium' })

function modified(iso: string) {
  const date = new Date(iso)
  return Number.isNaN(date.valueOf()) ? '' : dateFormat.format(date)
}

export function Library({ novels, loading, error, create, open, refresh }: {
  novels: Novel[]
  loading: boolean
  error: unknown
  create: (title: string) => Promise<void>
  open: (id: number) => void
  refresh: () => void
}) {
  const [creating, setCreating] = useState(false)
  const [title, setTitle] = useState('')
  const [failure, setFailure] = useState<unknown>(null)
  const [saving, setSaving] = useState(false)
  const creatingRequest = useRef(false)

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (creatingRequest.current) return
    creatingRequest.current = true
    setSaving(true)
    setFailure(null)
    try {
      await create(title.trim())
      setTitle('')
      setCreating(false)
    } catch (error) {
      setFailure(error)
    } finally {
      setSaving(false)
      creatingRequest.current = false
    }
  }

  return <main className="library page-scroll">
    <div className="library-inner">
      <div className="shelf-header">
        <div>
          <div className="section-kicker"><LibraryBig size={16} />小说库</div>
          <h1>我的作品</h1>
        </div>
        <div className="inline-actions">
          <IconButton label="刷新小说列表" onClick={refresh}><RotateCw size={16} /></IconButton>
          <button className="primary" onClick={() => setCreating(true)}><Plus size={17} />新建小说</button>
        </div>
      </div>
      {creating && <form className="create-project" onSubmit={(event) => void submit(event)}>
        <label htmlFor="project-title">小说名称</label>
        <input id="project-title" value={title} onChange={(event) => setTitle(event.target.value)}
          autoFocus disabled={saving} placeholder="可暂时留空" />
        <button className="primary" type="submit" disabled={saving}>创建并打开<ArrowRight size={16} /></button>
        <button type="button" disabled={saving} onClick={() => { setCreating(false); setFailure(null) }}>取消</button>
        <Feedback error={failure} />
      </form>}
      <Feedback error={error} loading={loading} />
      {!loading && !error && !novels.length && !creating && <div className="empty-shelf">
        <span className="empty-emblem"><BookOpen size={34} strokeWidth={1.4} /></span>
        <h2>还没有小说</h2>
        <button className="primary" onClick={() => setCreating(true)}><Plus size={17} />新建第一本小说</button>
      </div>}
      {!!novels.length && <div className="book-grid">
        {novels.map((novel) => {
          const title = novel.title || '未命名小说'
          const timestamp = modified(novel.updated_at)
          return <button className="book-card" key={novel.id} onClick={() => open(novel.id)}>
            <div className={`book-cover ${coverColors[Math.abs(novel.id - 1) % coverColors.length]}`}>
              <BookOpen size={24} strokeWidth={1.4} />
              <span>{title}</span>
            </div>
            <div className="book-meta">
              {timestamp && <time dateTime={novel.updated_at}>{timestamp}</time>}
              <span><span className="book-card-open">打开</span><ArrowRight size={16} /></span>
            </div>
          </button>
        })}
      </div>}
    </div>
  </main>
}
