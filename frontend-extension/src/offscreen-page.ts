/** Offscreen document: runs chatbot network requests outside the service
 * worker so long LLM tool loops are not killed by worker lifetime limits.
 * The service worker relays port messages here and back; this page never
 * renders anything.
 */
import { requestChatReply } from './api/chatRequest'

interface OffscreenRequest {
  target?: unknown
  kind?: unknown
  requestId?: unknown
  endpoint?: unknown
  message?: unknown
  sessionId?: unknown
  timeoutMs?: unknown
}

interface PendingFetch {
  controller: AbortController
  timeout: ReturnType<typeof setTimeout>
}

const pending = new Map<string, PendingFetch>()
const chromeApi = (globalThis as unknown as { chrome?: any }).chrome

function reply(message: unknown): void {
  try {
    chromeApi?.runtime?.sendMessage?.(message)
  } catch {
    // The service worker may be asleep; it re-pulls on wake via hasDocument.
  }
}

chromeApi?.runtime?.onMessage?.addListener((value: unknown) => {
  if (typeof value !== 'object' || value === null) return
  const req = value as OffscreenRequest
  if (req.target !== 'idmc-offscreen-chat') return
  const requestId = typeof req.requestId === 'string' ? req.requestId : ''
  if (!requestId) return

  if (req.kind === 'abort') {
    pending.get(requestId)?.controller.abort()
    return
  }
  if (req.kind !== 'chat') return
  if (typeof req.endpoint !== 'string' || !req.endpoint) {
    reply({ target: 'idmc-offscreen-chat', requestId, ok: false, code: 'unavailable' })
    return
  }

  const controller = new AbortController()
  const timeoutMs = typeof req.timeoutMs === 'number' && req.timeoutMs > 0 ? req.timeoutMs : 170_000
  const timeout = setTimeout(() => controller.abort(new DOMException('Chat response timed out', 'TimeoutError')), timeoutMs)
  pending.set(requestId, { controller, timeout })
  const done = () => {
    clearTimeout(timeout)
    pending.delete(requestId)
  }
  void requestChatReply({
    endpoint: req.endpoint,
    message: typeof req.message === 'string' ? req.message : '',
    sessionId: typeof req.sessionId === 'string' ? req.sessionId : undefined,
    signal: controller.signal,
    timeoutMs,
  }).then(
    chat => {
      done()
      reply({ target: 'idmc-offscreen-chat', requestId, ok: true, reply: chat })
    },
    (error: unknown) => {
      done()
      const name = error instanceof Error ? error.name : ''
      const status = typeof (error as { status?: unknown })?.status === 'number'
        ? (error as { status: number }).status
        : undefined
      const code = typeof (error as { code?: unknown })?.code === 'string'
        ? (error as { code: string }).code
        : undefined
      const retryAfterS = typeof (error as { retryAfterS?: unknown })?.retryAfterS === 'number'
        ? (error as { retryAfterS: number }).retryAfterS
        : undefined
      if (name === 'TimeoutError') {
        reply({ target: 'idmc-offscreen-chat', requestId, ok: false, code: 'timeout' })
      } else if (status === 404 && code === undefined) {
        reply({ target: 'idmc-offscreen-chat', requestId, ok: false, code: 'session_not_found' })
      } else if (status === 429) {
        reply({ target: 'idmc-offscreen-chat', requestId, ok: false, code: 'quota', retryAfterS })
      } else if (name === 'ChatServiceUnavailableError' || code === 'unavailable') {
        reply({ target: 'idmc-offscreen-chat', requestId, ok: false, code: 'unavailable' })
      } else if (name === 'ChatSessionNotFoundError') {
        reply({ target: 'idmc-offscreen-chat', requestId, ok: false, code: 'session_not_found' })
      } else {
        reply({ target: 'idmc-offscreen-chat', requestId, ok: false, code: 'failed' })
      }
    },
  )
})
