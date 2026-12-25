export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

export async function checkResponse(response: Response) {
  if (response.ok) return response
  const body = await response.json().catch(() => null)
  const detail = body?.detail
  const message = Array.isArray(detail)
    ? detail.map((error) => error.msg).join('；')
    : typeof detail === 'string' ? detail : `请求失败（${response.status}）`
  throw new ApiError(response.status, message)
}

export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await checkResponse(await fetch(`/api${path}`, {
    method,
    ...(body === undefined ? {} : {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  }))
  return response.status === 204 ? undefined as T : response.json()
}

export const novelPath = (id: number) => `/novels/${id}`
export const errorText = (error: unknown) => error instanceof Error ? error.message : String(error)
