import type { FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../shared/api/client'
import { Feedback } from '../../shared/components/ui'

type CompressionSettings = {
  compression_trigger_tokens: number
  compression_keep_recent_turns: number
}

const endpoint = '/settings/app'
const queryKey = ['app-settings'] as const

export function AppSettings() {
  const client = useQueryClient()
  const query = useQuery({ queryKey, queryFn: () => api<CompressionSettings>(endpoint) })
  const save = useMutation({
    mutationFn: (settings: CompressionSettings) => api<CompressionSettings>(endpoint, 'PUT', settings),
    onSuccess: (settings) => {
      client.setQueryData(queryKey, settings)
      void client.invalidateQueries({ queryKey: ['context-usage'] })
    },
  })

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    save.mutate({
      compression_trigger_tokens: Number(fields.get('trigger')),
      compression_keep_recent_turns: Number(fields.get('keep')),
    })
  }

  return <>
    <Feedback loading={query.isLoading} error={query.error} />
    {query.isError && <button type="button" onClick={() => void query.refetch()}>重新读取</button>}
    {query.data && <form className="form-card" onSubmit={submit}>
      <div className="form-heading"><h2>上下文压缩</h2></div>
      <p className="form-hint">全局规则从下次发送开始生效。超过阈值时，系统会用默认模型总结可压缩的旧轮次，保留本轮和设定数量的最近已完成轮次。</p>
      <fieldset disabled={save.isPending}>
        <div className="form-fields">
          <label>触发阈值（估算输入 token）
            <input name="trigger" type="number" min={1} max={Number.MAX_SAFE_INTEGER} step={1} required
              defaultValue={query.data.compression_trigger_tokens} />
          </label>
          <label>最近保留的已完成轮数
            <input name="keep" type="number" min={0} max={Number.MAX_SAFE_INTEGER} step={1} required
              defaultValue={query.data.compression_keep_recent_turns} />
          </label>
        </div>
        <div className="inline-actions form-actions">
          <button className="primary" type="submit">{save.isPending ? '保存中' : '保存设置'}</button>
        </div>
      </fieldset>
      <Feedback error={save.error}>{save.isSuccess && <span role="status">设置已保存</span>}</Feedback>
    </form>}
  </>
}
