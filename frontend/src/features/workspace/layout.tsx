import { Fragment, useCallback, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { GripVertical } from 'lucide-react'
import { Group, Panel, Separator, type Layout } from 'react-resizable-panels'
import { readPreference, savePreference } from '../../shared/utils/preferences'

export type PaneId = 'chat' | 'materials' | 'canvas'
export const paneOrder: PaneId[] = ['chat', 'materials', 'canvas']
const minimum: Record<PaneId, number> = { chat: 320, materials: 230, canvas: 280 }

function Dock({ host }: { host: HTMLElement }) {
  const mount = useCallback((node: HTMLDivElement | null) => {
    if (node) node.appendChild(host)
  }, [host])
  return <div className="panel-dock" ref={mount} />
}

export function WorkbenchLayout({ novelId, visible, contents }: {
  novelId: number; visible: PaneId[]; contents: Record<PaneId, ReactNode>
}) {
  // 主栏隐藏时停靠点可移除，面板自身的状态和正在读取的事件流继续保留。
  const [hosts] = useState(() => Object.fromEntries(paneOrder.map((name) => {
    const host = document.createElement('div')
    host.className = 'panel-host'
    return [name, host]
  })) as Record<PaneId, HTMLDivElement>)
  const idFor = (name: PaneId) => `novel-${novelId}-${name}`
  const layoutKey = `workbench-layout:${visible.join(',')}`
  const minWidth = visible.reduce((total, name) => total + minimum[name], 0) + (visible.length - 1) * 8
  const layout = readPreference<Layout | undefined>(layoutKey, undefined)
  const restored = layout && visible.every((name) => Number.isFinite(layout[name]))
    ? Object.fromEntries(visible.map((name) => [idFor(name), layout[name]]))
    : undefined

  return <>
    <div className="workbench-scroll">
      <Group key={layoutKey} id={`workbench-${novelId}`} className="workbench-group" style={{ minWidth }}
        defaultLayout={restored} onLayoutChanged={(next, { isUserInteraction }) => {
          if (isUserInteraction && visible.every((name) => Number.isFinite(next[idFor(name)]))) {
            savePreference(layoutKey, Object.fromEntries(visible.map((name) => [name, next[idFor(name)]])))
          }
        }}>
        {visible.map((name, index) => <Fragment key={name}>
          {index > 0 && <Separator className="split-handle main-handle" aria-label="调整主栏宽度"><GripVertical size={14} /></Separator>}
          <Panel id={idFor(name)} minSize={`${minimum[name]}px`}
            defaultSize={visible.length === 3 ? ({ chat: '42%', materials: '25%', canvas: '33%' }[name]) :
              visible.length === 1 ? '100%' : index === 0 ? '56%' : '44%'}>
            <Dock host={hosts[name]} />
          </Panel>
        </Fragment>)}
      </Group>
    </div>
    {paneOrder.map((name) => createPortal(contents[name], hosts[name], name))}
  </>
}
