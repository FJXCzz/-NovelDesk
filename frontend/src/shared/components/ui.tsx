import type { ReactNode } from 'react'
import { AlertCircle, GripVertical, LoaderCircle, Plus, X } from 'lucide-react'
import { Group, Panel, Separator } from 'react-resizable-panels'
import { errorText } from '../api/client'

export function Feedback({ error, loading, children }: { error?: unknown; loading?: boolean; children?: ReactNode }) {
  if (error) return <div role="alert" className="feedback error"><AlertCircle size={17} />{errorText(error)}</div>
  if (loading) return <div role="status" className="feedback"><LoaderCircle size={17} className="spin" />加载中</div>
  return children ? <div className="feedback">{children}</div> : null
}

export function IconButton({ label, children, ...props }: React.ComponentProps<'button'> & { label: string }) {
  return <button type="button" className="icon-button" aria-label={label} title={label} {...props}>{children}</button>
}

export function Split({ id, views, render, add, close }: {
  id: string; views: number[]; render: (view: number) => ReactNode; add: () => void; close: (view: number) => void
}) {
  const label = id.startsWith('materials') ? '资料' : '画布'
  return <div className="split">
    <Group id={id} className="split-group" style={{ minWidth: views.length === 2 ? 396 : 0 }}>
      {views.flatMap((view, index) => [
        ...(index ? [<Separator key={`handle-${view}`} className="split-handle" aria-label={`调整${label}视图宽度`}><GripVertical size={12} /></Separator>] : []),
        <Panel key={view} id={`${id}-${view}`} minSize="12rem">
          <div className="subview">
            <div className="view-controls">
              {views.length < 2 && <IconButton label={`新增${label}视图`} onClick={add}><Plus size={15} /></IconButton>}
              {views.length > 1 && <IconButton label={`关闭此${label}视图`} onClick={() => close(view)}><X size={15} /></IconButton>}
            </div>
            {render(view)}
          </div>
        </Panel>,
      ])}
    </Group>
  </div>
}

export const cardKinds: Record<string, string> = {
  character: '人物', faction: '势力', location: '地点', item: '物品', world_rule: '世界规则', other: '其他',
}
