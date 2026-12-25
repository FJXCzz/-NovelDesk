import { createContext, useContext, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

type DialogOptions = {
  title: string
  description?: string
  action: string
  danger?: boolean
  initialValue?: string
  maxLength?: number
}

const DialogContext = createContext<((options: DialogOptions) => Promise<string | null>) | null>(null)

export function useDialog() {
  const open = useContext(DialogContext)
  if (!open) throw new Error('DialogProvider is missing')
  return open
}

export function DialogProvider({ children }: { children: ReactNode }) {
  const [options, setOptions] = useState<DialogOptions | null>(null)
  const resolve = useRef<((value: string | null) => void) | null>(null)

  function open(next: DialogOptions) {
    if (resolve.current) return Promise.resolve(null)
    return new Promise<string | null>((done) => {
      resolve.current = done
      setOptions(next)
    })
  }

  function finish(value: string | null) {
    const done = resolve.current
    resolve.current = null
    setOptions(null)
    done?.(value)
  }

  return <DialogContext.Provider value={open}>
    {children}
    {options && <Dialog options={options} finish={finish} />}
  </DialogContext.Provider>
}

function Dialog({ options, finish }: { options: DialogOptions; finish: (value: string | null) => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const focusOnCancel = useRef<HTMLButtonElement>(null)
  const titleId = useId()
  const descriptionId = useId()
  const [value, setValue] = useState(options.initialValue ?? '')
  const editable = options.initialValue !== undefined

  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    if (input.current) {
      input.current.focus()
      input.current.select()
    } else {
      focusOnCancel.current?.focus()
    }
    return () => dialog.close()
  }, [])

  return <dialog className="app-dialog" ref={ref} aria-labelledby={titleId}
    aria-describedby={options.description ? descriptionId : undefined}
    onCancel={(event) => { event.preventDefault(); finish(null) }}
    onClick={(event) => { if (event.target === event.currentTarget) finish(null) }}>
    <form onSubmit={(event) => {
      event.preventDefault()
      if (!editable || value.trim()) finish(value.trim())
    }}>
      <h2 id={titleId}>{options.title}</h2>
      {options.description && <p id={descriptionId}>{options.description}</p>}
      {editable && <label>会话名称
        <input ref={input} value={value} maxLength={options.maxLength} required onChange={(event) => setValue(event.target.value)} />
      </label>}
      <div className="app-dialog-actions">
        <button ref={focusOnCancel} type="button" onClick={() => finish(null)}>取消</button>
        <button type="submit" className={options.danger ? 'danger' : 'primary'} disabled={editable && !value.trim()}>{options.action}</button>
      </div>
    </form>
  </dialog>
}
