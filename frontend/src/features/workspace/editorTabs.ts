
export type EditorView = { id: number; tabs: string[]; active: string | null }

export function openTab(view: EditorView, key: string): EditorView {
  return { ...view, tabs: view.tabs.includes(key) ? view.tabs : [...view.tabs, key], active: key }
}

// 一次清理所有视图的标签。活动稿被移除时，优先显示左侧仍保留的稿件。
export function removeTabs(views: EditorView[], removed: Set<string>): EditorView[] {
  return views.map((view) => {
    const tabs = view.tabs.filter((key) => !removed.has(key))
    if (tabs.length === view.tabs.length) return view
    const active = view.active && removed.has(view.active)
      ? view.tabs.slice(0, view.tabs.indexOf(view.active)).reverse().find((key) => !removed.has(key)) ?? tabs[0] ?? null
      : view.active
    return { ...view, tabs, active }
  })
}

export function closeTab(view: EditorView, key: string): EditorView {
  const tabs = view.tabs.filter((previous) => previous !== key)
  const neighbor = tabs[Math.max(0, view.tabs.indexOf(key) - 1)] ?? null
  return { ...view, tabs, active: view.active === key ? neighbor : view.active }
}
