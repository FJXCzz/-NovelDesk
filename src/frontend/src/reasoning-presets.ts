/** 快捷填写 reasoning_effort；同名模型在不同 API 平台上的支持范围可能不同。 */
type ReasoningPreset = {
  id: string
  label: string
  efforts: string[]
  defaultEffort: string
}

export const reasoningPresets: ReasoningPreset[] = [
  { id: 'deepseek-v4', label: 'DeepSeek V4 Flash / Pro（官方 API）', efforts: ['none', 'low', 'high', 'max'], defaultEffort: 'high' },
  { id: 'qwen4-max', label: 'Qwen4-Max（阿里云百炼）', efforts: ['none', 'low', 'high', 'xhigh'], defaultEffort: 'high' },
  { id: 'glm-5.3', label: 'GLM-5.3（阿里云百炼）', efforts: ['low', 'high', 'max'], defaultEffort: 'max' },
  { id: 'glm-5.2', label: 'GLM-5.2（阿里云百炼）', efforts: ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'], defaultEffort: 'high' },
  { id: 'kimi-k3.1-pro', label: 'Kimi K3.1 Pro（阿里云百炼部署版）', efforts: ['low', 'medium', 'high', 'max'], defaultEffort: 'max' },
  { id: 'minimax-m4-m3.1-flash', label: 'MiniMax M4 / M3.1 Flash（阿里云百炼）', efforts: ['low', 'medium', 'high', 'xhigh', 'max'], defaultEffort: 'max' },
  { id: 'unset', label: '不设置推理强度（使用模型默认）', efforts: [], defaultEffort: '' },
]

export function parseReasoningEfforts(value: string): string[] {
  return Array.from(new Set(value.split(/[,，\s]+/).filter(Boolean)))
}
