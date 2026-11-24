/** Client for the FastAPI chat endpoint (`POST /api/chat`). */

import { requestChatReply, ChatRequestError } from './chatRequest'
import { ChatQuotaError, ChatTimeoutError } from './chatTransport'
import type { ChatTransport } from './chatTransport'

const CHAT_ENDPOINT = '/api/chat'

export interface SendChatOptions {
  sessionId?: string
  signal?: AbortSignal
}

/**
 * Sends one message and resolves with the assistant reply plus structured
 * sources. Backend timeout/quota failures surface as typed errors so the UI
 * can explain them in Indonesian. Matches the `ChatTransport` contract, so
 * the overlay accepts it as the default `requestReply`.
 */
export const sendChatMessage: ChatTransport = async (message, options: SendChatOptions = {}) => {
  try {
    return await requestChatReply({
      endpoint: CHAT_ENDPOINT,
      message,
      sessionId: options.sessionId,
      signal: options.signal,
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') {
      throw new ChatTimeoutError()
    }
    if (error instanceof ChatRequestError && error.code === 'quota_exhausted') {
      throw new ChatQuotaError(error.retryAfterS)
    }
    throw error
  }
}
