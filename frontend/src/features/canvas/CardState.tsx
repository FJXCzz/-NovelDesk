import { useState } from 'react'
import { Plus, X } from 'lucide-react'
import { IconButton } from '../../shared/components/ui'

export function CardState({ values, disabled, change }: {
  values: Record<string, string>
  disabled: boolean
  change: (values: Record<string, string>) => void
}) {
  const [key, setKey] = useState('')
  const [value, setValue] = useState('')
  function add() {
    if (!key.trim()) return
    change({ ...values, [key.trim()]: value })
    setKey('')
    setValue('')
  }
  return <details className="card-state-editor">
    <summary>当前状态 · {Object.keys(values).length} 项</summary>
    {Object.entries(values).map(([name, state]) => <div className="card-state-row" key={name}>
      <span>{name}</span>
      <input aria-label={name + '的状态'} value={state} disabled={disabled} onChange={(event) => change({ ...values, [name]: event.target.value })} />
      <IconButton label={'移除 ' + name} disabled={disabled} onClick={() => {
        const next = { ...values }
        delete next[name]
        change(next)
      }}><X size={14} /></IconButton>
    </div>)}
    <div className="card-state-row">
      <input aria-label="状态名称" placeholder="名称" value={key} disabled={disabled} onChange={(event) => setKey(event.target.value)} />
      <input aria-label="状态值" placeholder="内容" value={value} disabled={disabled} onChange={(event) => setValue(event.target.value)} />
      <IconButton label="添加状态" disabled={disabled || !key.trim()} onClick={add}><Plus size={15} /></IconButton>
    </div>
  </details>
}
