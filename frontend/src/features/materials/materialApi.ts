import { api, novelPath } from '../../shared/api/client'
import { type DraftData, type Kind, type Novel, type Resource } from '../../shared/types'

export const materialList = (kind: Kind) =>
  kind === 'setting_card' ? '/setting-cards' : kind === 'volume_outline' ? '/volumes' : '/chapters'

export function loadMaterial(novelId: number, resource: Resource): Promise<DraftData> {
  const root = novelPath(novelId)
  if (resource.kind === 'overview') return api<Novel>(root)
  const endpoint = `${root}${materialList(resource.kind)}/${resource.id}`
  if (resource.kind === 'prose') return api<{ content: string }>(`${endpoint}/content`)
  if (resource.kind === 'chapter_outline') return api<{ outline: string }>(`${endpoint}/outline`)
  return api<DraftData>(endpoint)
}
