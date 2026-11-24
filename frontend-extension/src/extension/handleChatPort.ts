import type { Browser } from 'wxt/browser'
import { requestChatReply } from '../api/chatRequest'
import { ChatServiceUnavailableError, ChatSessionNotFoundError, ChatTimeoutError } from '../api/chatTransport'
import { PORTAL_ORIGIN } from '../config/extension'
import { isChatPortRequest, OFFSCREEN_REQUEST_TIMEOUT_MS, WORKER_REQUEST_TIMEOUT_MS } from './chatProtocol'
import type { ChatPortResponse } from './chatProtocol'
import { fetchChatViaOffscreen } from './offscreenChat'

export function isPortalSender(sender: Browser.runtime.MessageSender | undefined, extensionId: string): boolean {
  if (!sender || sender.id !== extensionId || sender.frameId !== 0 || sender.tab?.id === undefined) return false
  try { return new URL(sender.url ?? '').origin === PORTAL_ORIGIN } catch { return false }
}

/** One request per port; disconnect aborts a closing or navigating tab's request. */
export function handleChatPort(port: Browser.runtime.Port, endpoint: string) {
  const controller = new AbortController()
  let handled = false
  port.onDisconnect.addListener(() => {
    const chromeGlobal = (globalThis as unknown as { chrome?: { runtime?: { lastError?: { message?: string } } } }).chrome
    void chromeGlobal?.runtime?.lastError
    controller.abort()
  })
  const respond = (response: ChatPortResponse) => {
    if (controller.signal.aborted) return
    try { port.postMessage(response) } catch { controller.abort() }
  }
  port.onMessage.addListener((value: unknown) => {
    if (handled) return
    handled = true
    if (!isChatPortRequest(value)) { respond({ ok: false, code: 'invalid' }); return }
    if (!endpoint) { respond({ ok: false, code: 'unavailable' }); return }
    // Primary path: the offscreen document is not bound by service-worker
    // lifetime limits, so multi-round tool loops cannot be killed mid-flight.
    void fetchChatViaOffscreen(
      endpoint,
      value.message.trim(),
      value.sessionId,
      controller.signal,
      OFFSCREEN_REQUEST_TIMEOUT_MS,
    ).then(
      reply => respond({
        ok: true,
        sessionId: reply.sessionId,
        reply: reply.reply,
        replyFormat: reply.replyFormat,
        sources: reply.sources,
      }),
      error => {
        if (error instanceof ChatSessionNotFoundError) respond({ ok: false, code: 'session_not_found' })
        else if (error instanceof ChatServiceUnavailableError) respond({ ok: false, code: 'unavailable' })
        else if (error instanceof ChatTimeoutError || (error instanceof DOMException && error.name === 'TimeoutError')) respond({ ok: false, code: 'timeout' })
        else if ((error as { status?: unknown })?.status === 429) {
          const retryAfterS = (error as { retryAfterS?: unknown }).retryAfterS
          respond({
            ok: false,
            code: 'quota',
            ...(typeof retryAfterS === 'number' ? { retryAfterS } : {}),
          })
        }
        else respond({ ok: false, code: 'failed' })
      },
    )
  })
}

/** Direct worker fetch kept for non-Chromium runtimes without offscreen. */
export function handleChatPortDirect(port: Browser.runtime.Port, endpoint: string) {
  const controller = new AbortController()
  let handled = false
  port.onDisconnect.addListener(() => controller.abort())
  const respond = (response: ChatPortResponse) => {
    if (controller.signal.aborted) return
    try { port.postMessage(response) } catch { controller.abort() }
  }
  port.onMessage.addListener((value: unknown) => {
    if (handled) return
    handled = true
    if (!isChatPortRequest(value)) { respond({ ok: false, code: 'invalid' }); return }
    if (!endpoint) { respond({ ok: false, code: 'unavailable' }); return }
    void requestChatReply({
      endpoint,
      message: value.message.trim(),
      sessionId: value.sessionId,
      signal: controller.signal,
      timeoutMs: WORKER_REQUEST_TIMEOUT_MS,
    }).then(
      reply => respond({
        ok: true,
        sessionId: reply.sessionId,
        reply: reply.reply,
        replyFormat: reply.replyFormat,
        sources: reply.sources,
      }),
      error => {
        if (error instanceof ChatSessionNotFoundError) respond({ ok: false, code: 'session_not_found' })
        else if (error instanceof ChatServiceUnavailableError) respond({ ok: false, code: 'unavailable' })
        else respond({ ok: false, code: 'failed' })
      },
    )
  })
}
