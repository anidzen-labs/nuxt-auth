/**
 * Reads a body without assuming it parses. An auth endpoint is exactly where a non-JSON
 * answer shows up: an HTML error page from a reverse proxy, an empty 204, a plain-text
 * gateway timeout. Each of those has to come back as data, not as a thrown parse error.
 */
export async function readPayload(response: Response): Promise<unknown> {
  const text = await response.text()
  if (!text) return null
  if (!/[/+]json\b/i.test(response.headers.get('content-type') ?? '')) return text
  try {
    return JSON.parse(text)
  }
  catch {
    return text
  }
}
