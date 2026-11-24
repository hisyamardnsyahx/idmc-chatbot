/** Relay a chat request through the offscreen document, which is not bound
 * by service-worker lifetime limits. Falls back to a direct fetch when the
 * offscreen API is unavailable (non-Chromium runtimes, tests).
 */
import { requestChatReply } from '../api/chatRequest'
import {
  ChatQuotaError,
  ChatServiceUnavailableError,
  ChatSessionNotFoundError,
  ChatTimeoutError,
} from '../api/chatTransport'
import type { ChatReply } from '../api/types'
import { WORKER_REQUEST_TIMEOUT_MS } from './chatProtocol'

const chromeApi = (globalThis as unknown as { chrome?: any }).chrome
let requestCounter = 0

function offscreenAvailable(): boolean {
  try {
    return typeof chromeApi?.offscreen?.createDocument === 'function' &&
      typeof chromeApi?.offscreen?.hasDocument === 'function' &&
      typeof chromeApi?.runtime?.getURL === 'function' &&
      typeof chromeApi?.runtime?.sendMessage === 'function'
  } catch {
    return false
  }
}

async function ensureOffscreenDocument(): Promise<void> {
  if (await chromeApi.offscreen.hasDocument()) return
  await chromeApi.offscreen.createDocument({
    url: chromeApi.runtime.getURL('offscreen.html'),
    // No dedicated reason exists for a network relay; BLOBS keeps the page
    // alive for the response body without implying user-visible behavior.
    reasons: ['BLOBS'],
    justification: 'Run IDMC chatbot requests beyond service-worker lifetime limits.',
  })
}

interface OffscreenResponse {
  target?: unknown
  requestId?: unknown
  ok?: unknown
  reply?: unknown
  code?: unknown
  retryAfterS?: unknown
}

export async function fetchChatViaOffscreen(
  endpoint: string,
  message: string,
  sessionId: string | undefined,
  signal: AbortSignal | undefined,
  timeoutMs: number,
): Promise<ChatReply> {
  if (!offscreenAvailable()) {
    // Tests and non-Chromium runtimes: same contract, worker-bounded fetch.
    return requestChatReply({ endpoint, message, sessionId, signal, timeoutMs: WORKER_REQUEST_TIMEOUT_MS })
  }
  await ensureOffscreenDocument()
  const requestId = `chat-${Date.now().toString(36)}-${requestCounter++}`
  signal?.throwIfAborted()
  return new Promise<ChatReply>((resolve, reject) => {
    const onAbort = () => {
      cleanup()
      try {
        chromeApi.runtime.sendMessage({ target: 'idmc-offscreen-chat', kind: 'abort', requestId })
      } catch { /* The document may already be gone. */ }
      reject(signal?.reason ?? new DOMException('Aborted', 'AbortError'))
    }
    const onTimeout = () => {
      cleanup()
      try {
        chromeApi.runtime.sendMessage({ target: 'idmc-offscreen-chat', kind: 'abort', requestId })
      } catch { /* Ignore. */ }
      reject(new ChatTimeoutError())
    }
    const onMessage = (value: unknown) => {
      const res = value as OffscreenResponse
      if (typeof res !== 'object' || res === null) return
      if (res.target !== 'idmc-offscreen-chat' || res.requestId !== requestId) return
      cleanup()
      if (res.ok === true) {
        resolve(res.reply as ChatReply)
        return
      }
      if (res.code === 'unavailable') reject(new ChatServiceUnavailableError())
      else if (res.code === 'session_not_found') reject(new ChatSessionNotFoundError())
      else if (res.code === 'timeout') reject(new ChatTimeoutError())
      else if (res.code === 'quota') {
        reject(new ChatQuotaError(typeof res.retryAfterS === 'number' ? res.retryAfterS : undefined))
      } else reject(new Error('Chat request failed'))
    }
    const cleanup = () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      chromeApi.runtime.onMessage.removeListener(onMessage)
    }
    const timer = setTimeout(onTimeout, timeoutMs)
    chromeApi.runtime.onMessage.addListener(onMessage)
    signal?.addEventListener('abort', onAbort, { once: true })
    try {
      chromeApi.runtime.sendMessage({ target: 'idmc-offscreen-chat', kind: 'chat', requestId, endpoint, message, sessionId, timeoutMs })
    } catch (error) {
      cleanup()
      reject(error)
    }
  })
}
