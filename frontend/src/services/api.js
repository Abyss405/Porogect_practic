export async function api(url, options = {}) {
  const headers = { ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }), ...options.headers }
  const response = await fetch(url, { ...options, headers, credentials: 'include' })
  const contentType = response.headers.get('content-type') || ''
  if (!response.ok) {
    const body = contentType.includes('application/json') ? await response.json() : {}
    throw new Error(body.error || 'Не удалось выполнить запрос.')
  }
  return contentType.includes('application/json') ? response.json() : response.blob()
}
