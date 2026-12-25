import { useLayoutEffect, useRef, useState } from 'react'
import { paneOrder, type PaneId } from './layout'
import { readPreference, savePreference } from '../../shared/utils/preferences'
import { type Resource } from '../../shared/types'

function visiblePreference(): PaneId[] {
  const stored = readPreference<unknown>('workbench-panes', null)
  if (Array.isArray(stored)) {
    const panes = paneOrder.filter((name) => stored.includes(name))
    if (panes.length) return panes
  }
  return ['chat', 'materials']
}

// 用户主动切换才写入布局偏好。引用和查看版本只临时展开目标栏。
export function usePanes(novelId: number, materialFocus: Resource | null) {
  const [visible, setVisible] = useState(visiblePreference)
  const reveal = useRef<PaneId | null>(null)
  const layoutRoot = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!reveal.current) return
    const name = reveal.current
    reveal.current = null
    layoutRoot.current?.querySelector(`#novel-${novelId}-${name}`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [novelId, visible, materialFocus])

  function enable(name: PaneId) {
    reveal.current = name
    setVisible((current) => paneOrder.filter((pane) => current.includes(pane) || pane === name))
  }

  function toggle(name: PaneId) {
    if (visible.includes(name) && visible.length === 1) return
    const next = paneOrder.filter((pane) => pane === name ? !visible.includes(pane) : visible.includes(pane))
    if (next.includes(name)) reveal.current = name
    setVisible(next)
    savePreference('workbench-panes', next)
  }

  return { visible, layoutRoot, enable, toggle }
}
