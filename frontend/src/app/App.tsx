import { lazy, Suspense, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { BookOpen, LibraryBig, Settings2 } from 'lucide-react'
import { api } from '../shared/api/client'
import { Library } from '../features/library/Library'
import { readPreference, savePreference } from '../shared/utils/preferences'
import { Settings } from '../features/settings/Settings'
import type { Novel } from '../shared/types'
import { Feedback } from '../shared/components/ui'

const Workspace = lazy(() => import('../features/workspace/Workspace').then(({ Workspace }) => ({ default: Workspace })))

type Page = 'library' | 'workspace' | 'settings'

export function App() {
  const client = useQueryClient()
  const [novelId, setNovelId] = useState(() => readPreference<number | null>('last-novel', null))
  const [page, setPage] = useState<Page>(novelId ? 'workspace' : 'library')
  const [visited, setVisited] = useState<number[]>(() => novelId ? [novelId] : [])
  const novels = useQuery({ queryKey: ['novels'], queryFn: () => api<Novel[]>('/novels') })
  const novel = novels.data?.find((entry) => entry.id === novelId)

  function open(id: number) {
    savePreference('last-novel', id)
    setNovelId(id)
    setVisited((current) => current.includes(id) ? current : [...current, id])
    setPage('workspace')
  }

  async function create(title: string) {
    const created = await api<Novel>('/novels', 'POST', { title })
    client.setQueryData<Novel[]>(['novels'], (previous) => [created, ...(previous ?? [])])
    void client.invalidateQueries({ queryKey: ['novels'] })
    open(created.id)
  }

  function remove(id: number) {
    client.setQueryData<Novel[]>(['novels'], (current) => current?.filter((entry) => entry.id !== id))
    setVisited((current) => current.filter((entry) => entry !== id))
    if (novelId === id) {
      setNovelId(null)
      savePreference('last-novel', null)
      setPage('library')
    }
    void client.invalidateQueries({ queryKey: ['novels'] })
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
    {novels.data?.filter((entry) => visited.includes(entry.id)).map((entry) =>
      <div className="workspace-slot" key={entry.id} hidden={page !== 'workspace' || novelId !== entry.id}>
        <Suspense fallback={<Feedback loading />}>
          <Workspace novel={entry} novels={novels.data} chooseNovel={open} onDelete={remove} />
        </Suspense>
      </div>,
    )}
    {showLibrary && <Library novels={novels.data ?? []} loading={novels.isLoading} error={novels.error} open={open} create={create} refresh={() => void novels.refetch()} />}
    {page === 'workspace' && !novel && !novels.isSuccess && <main className="workspace-loading"><Feedback loading={novels.isLoading} error={novels.error} /></main>}
  </div>
}
