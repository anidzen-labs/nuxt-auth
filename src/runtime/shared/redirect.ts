export function isLocalPath(target: unknown): target is string {
  return typeof target === 'string'
    && target.startsWith('/')
    && !target.startsWith('//')
    && !target.includes('\\')
    && ![...target].some(char => char.charCodeAt(0) < 32)
}

export function isExternalUrl(url: string): boolean {
  return /^\s*(?:[a-z][a-z\d+.-]*:|[/\\]{2})/i.test(url)
}
