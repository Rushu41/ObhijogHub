export const API = import.meta.env.VITE_API_URL || 'http://localhost:8000'

type ApiErrorBody = {
  detail?: string | { msg?: string }[]
  message?: string
}

async function errorMessage(response: Response): Promise<string> {
  const data = await response.json().catch(() => ({})) as ApiErrorBody
  if (typeof data.detail === 'string') return data.detail
  if (Array.isArray(data.detail)) {
    const messages = data.detail.map(item => item.msg).filter((message): message is string => Boolean(message))
    if (messages.length) return messages.join(' ')
  }
  if (typeof data.message === 'string') return data.message
  return `Request failed (${response.status})`
}

export async function post<T>(path: string, body: unknown, token?: string): Promise<T> {
  const response = await fetch(`${API}/api/v1${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
    cache: 'no-store',
  })
  if (!response.ok) {
    throw new Error(await errorMessage(response))
  }
  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}

export async function get<T>(path: string, token: string): Promise<T> {
  const response = await fetch(`${API}/api/v1${path}`, {
    headers: { Authorization: `Bearer ${token}` }, cache: 'no-store',
  })
  if (!response.ok) {
    throw new Error(await errorMessage(response))
  }
  return response.json() as Promise<T>
}
