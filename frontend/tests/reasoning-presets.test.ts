import { describe, expect, it } from 'vitest'
import { parseReasoningEfforts, reasoningPresets } from '../src/features/settings/reasoning-presets'

describe('思考强度预设', () => {
  it('预设 ID 唯一，默认强度属于对应的可选集合', () => {
    expect(new Set(reasoningPresets.map((preset) => preset.id)).size).toBe(reasoningPresets.length)
    for (const preset of reasoningPresets) {
      expect(parseReasoningEfforts(preset.efforts.join(', '))).toEqual(preset.efforts)
      if (preset.efforts.length) expect(preset.efforts).toContain(preset.defaultEffort)
      else expect(preset.defaultEffort).toBe('')
    }
  })

  it('关闭推理与不传推理参数是独立的选择', () => {
    expect(reasoningPresets.find((preset) => preset.id === 'deepseek-v4')?.efforts).toContain('none')
    expect(reasoningPresets.find((preset) => preset.id === 'unset')).toMatchObject({ efforts: [], defaultEffort: '' })
  })

  it('继续支持手动输入并保留选项顺序、去掉重复与空白', () => {
    expect(parseReasoningEfforts(' low, high，max\nlow  ')).toEqual(['low', 'high', 'max'])
    expect(parseReasoningEfforts('  ， , ')).toEqual([])
  })
})
