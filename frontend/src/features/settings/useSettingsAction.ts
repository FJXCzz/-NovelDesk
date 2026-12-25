import { useMutation } from '@tanstack/react-query'

// 新建、保存、设为默认和删除共用同一份忙碌状态与操作反馈。
export function useSettingsAction() {
  return useMutation({ mutationFn: (action: () => Promise<string>) => action() })
}
