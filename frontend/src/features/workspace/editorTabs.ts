
export type EditorView = { id: number; tabs: string[]; active: string | null }

export function openTab(view: EditorView, key: string): EditorView {
  return { ...view, tabs: view.tabs.includes(key) ? view.tabs : [...view.tabs, key], active: key }
}

export function closeTab(view: EditorView, key: string): EditorView {
  const tabs = view.tabs.filter((previous) => previous !== key)
  const neighbor = tabs[Math.max(0, view.tabs.indexOf(key) - 1)] ?? null
  return { ...view, tabs, active: view.active === key ? neighbor : view.active }
}
