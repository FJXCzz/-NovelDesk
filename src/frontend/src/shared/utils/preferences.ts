export function readPreference<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(`noveldesk:${key}`)
    return value === null ? fallback : JSON.parse(value) as T
  } catch {
    return fallback
  }
}

export function savePreference<T>(key: string, value: T) {
  try {
    localStorage.setItem(`noveldesk:${key}`, JSON.stringify(value))
  } catch {
    // 浏览器禁用本地存储时，当前页面仍可继续使用。
  }
}
