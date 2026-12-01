import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { BookOpen, LibraryBig, Settings2 } from 'lucide-react'
import { api } from './api'
import { Library } from './Library'
import { readPreference, savePreference } from './preferences'
import { Settings } from './Settings'
import type { Novel } from './types'
import { Feedback } from './ui'

type Page = 'library' | 'workspace' | 'settings'

export function App() {
  const client = useQueryClient()
  const [novelId, setNovelId] = useState(() => readPreference<number | null>('last-novel', null))
  const [page, setPage] = useState<Page>(novelId ? 'workspace' : 'library')
  const novels = useQuery({ queryKey: ['novels'], queryFn: () => api<Novel[]>('/novels') })
  const novel = novels.data?.find((entry) => entry.id === novelId)

  function open(id: number) {
    savePreference('last-novel', id)
    setNovelId(id)
    setPage('workspace')
  }

  async function create(title: string) {
    const created = await api<Novel>('/novels', 'POST', { title })
    client.setQueryData<Novel[]>(['novels'], (previous) => [created, ...(previous ?? [])])
    void client.invalidateQueries({ queryKey: ['novels'] })
    open(created.id)
  }

  const showLibrary = page === 'library' || (page === 'workspace' && !novel && novels.isSuccess)
  return <div className="app-shell">
    <header className="app-header">
      <button className="brand" onClick={() => setPage('library')} aria-label="NovelDesk 小说库">
        <span className="brand-icon"><BookOpen size={21} strokeWidth={1.6} /></span>
        <span>NovelDesk</span>
      </button>
      <nav className="app-nav" aria-label="应用导航">
        {novel && <button aria-pressed={page === 'workspace'} onClick={() => open(novel.id)} title="返回工作区">
          <BookOpen size={16} /><span>{novel.title || '未命名小说'}</span>
        </button>}
        <button aria-pressed={showLibrary} onClick={() => setPage('library')}><LibraryBig size={16} />小说库</button>
        <button aria-pressed={page === 'settings'} onClick={() => setPage('settings')}><Settings2 size={16} />设置</button>
      </nav>
    </header>
    {page === 'settings' && <Settings />}
    {page === 'workspace' && novel && <main className="workspace"><div className="workspace-loading"><h1>{novel.title || '未命名小说'}</h1><p>{novel.overview || '还没有故事概况。'}</p></div></main>}
    {showLibrary && <Library novels={novels.data ?? []} loading={novels.isLoading} error={novels.error} open={open} create={create} refresh={() => void novels.refetch()} />}
    {page === 'workspace' && !novel && !novels.isSuccess && <main className="workspace-loading"><Feedback loading={novels.isLoading} error={novels.error} /></main>}
  </div>
}
