import { browser } from 'wxt/browser'
import {
  ChatQuotaError,
  ChatServiceUnavailableError,
  ChatSessionNotFoundError,
  ChatTimeoutError,
} from '../api/chatTransport'
import type { ChatTransport } from '../api/chatTransport'
import type { ChatReply, ChatSource } from '../api/types'
import { CHAT_PORT_NAME, CLIENT_REQUEST_TIMEOUT_MS, isChatPortResponse } from './chatProtocol'

export const sendExtensionChatMessage: ChatTransport = (message, options = {}) =>
  new Promise((resolve, reject) => {
    const { sessionId, signal } = options
    if (signal?.aborted) { reject(signal.reason); return }
    const port = browser.runtime.connect({ name: CHAT_PORT_NAME })
    let settled = false
    const finish = (error?: unknown, reply?: ChatReply) => {
      if (settled) return
      settled = true
      clearTimeout(timeout)
      signal?.removeEventListener('abort', onAbort)
      try { port.disconnect() } catch { /* An invalidated extension is already disconnected. */ }
      if (error) reject(error)
      else resolve(reply!)
    }
    const onAbort = () => finish(signal?.reason ?? new DOMException('Aborted', 'AbortError'))
    const timeout = setTimeout(() => finish(new ChatTimeoutError()), CLIENT_REQUEST_TIMEOUT_MS)
    signal?.addEventListener('abort', onAbort, { once: true })
    port.onDisconnect.addListener(() => {
      const error = browser.runtime.lastError
      finish(new Error(error?.message ?? 'Chat service disconnected'))
    })
    port.onMessage.addListener((value: unknown) => {
      if (!isChatPortResponse(value)) { finish(new Error('Invalid chat response')); return }
      if (value.ok) {
        finish(undefined, {
          sessionId: value.sessionId,
          reply: value.reply,
          replyFormat: value.replyFormat,
          sources: value.sources as ChatSource[],
        })
      } else if (value.code === 'unavailable') finish(new ChatServiceUnavailableError())
      else if (value.code === 'session_not_found') finish(new ChatSessionNotFoundError())
      else if (value.code === 'timeout') finish(new ChatTimeoutError())
      else if (value.code === 'quota') {
        finish(new ChatQuotaError(typeof (value as { retryAfterS?: unknown }).retryAfterS === 'number'
          ? (value as { retryAfterS: number }).retryAfterS
          : undefined))
      }
      else finish(new Error('Chat request failed'))
    })
    const request = sessionId
      ? { type: 'chat' as const, message, sessionId }
      : { type: 'chat' as const, message }
    try { port.postMessage(request) } catch (error) { finish(error) }
  })
