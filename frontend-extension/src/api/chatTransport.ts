import type { ChatReply } from './types'

export type ChatTransport = (
  message: string,
  options?: { sessionId?: string; signal?: AbortSignal },
) => Promise<ChatReply>

export class ChatServiceUnavailableError extends Error {
  constructor() {
    super('Chat service is not configured')
    this.name = 'ChatServiceUnavailableError'
  }
}

export class ChatSessionNotFoundError extends Error {
  constructor() {
    super('Chat session no longer exists')
    this.name = 'ChatSessionNotFoundError'
  }
}

export class ChatTimeoutError extends Error {
  constructor() {
    super('Chat response timed out')
    this.name = 'ChatTimeoutError'
  }
}

export class ChatQuotaError extends Error {
  readonly retryAfterS?: number

  constructor(retryAfterS?: number) {
    super('Chat quota exhausted')
    this.name = 'ChatQuotaError'
    this.retryAfterS = retryAfterS
  }
}
