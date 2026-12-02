import { widgetClasses } from './layout'
import { cn } from '../../lib/utils'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { AnimationEvent } from 'react'
import { listSessions } from '../../api/sessionsApi'
import { ChatLauncher } from './ChatLauncher'
import { ConversationView } from './ConversationView'
import { HistoryView } from './HistoryView'
import { HomeView } from './HomeView'
import type { ChatHistoryItem, ChatUser } from './types'
import { useChatSession } from './useChatSession'
import type { ChatTransport } from '../../api/chatTransport'
import { createWelcomeMessage, expandedChatUrl } from './conversation'
import type { ConversationStore } from './conversation'
import { DYNAMIC_INSIGHTS_POOL, formatInsightMessage, getNextUniqueInsight, hasRecentInsight } from './insights'
import { getLocalSessionSummaries, clearLocalSessions } from './localHistory'

type ChatView = 'home' | 'chat' | 'history'

/** `closing` keeps the panel mounted just long enough to play its exit animation. */
type OverlayPhase = 'closed' | 'open' | 'closing'

/** Safety net in case the exit animation never reports its end (hidden tab, interrupted). */
const CLOSE_FALLBACK_MS = 300

/**
 * Dynamic insight engagement threshold: 2 minutes (120,000 ms).
 * Standard HCI / web assistant proactive nudge period.
 */
export const INACTIVITY_INSIGHT_MS = 120_000

/**
 * Session timeout threshold: 5 minutes (300,000 ms).
 * Industry benchmark matching AWS Lex default TTL (300s) and OWASP 2-5m idle guidelines.
 */
export const SESSION_TIMEOUT_MS = 300_000

/** Backwards-compatibility alias for tests referencing IDLE_TIMEOUT_MS */
export const IDLE_TIMEOUT_MS = INACTIVITY_INSIGHT_MS

/** Backwards-compatibility alias for tests referencing IDLE_NUDGE_MESSAGE */
export const IDLE_NUDGE_MESSAGE = formatInsightMessage(DYNAMIC_INSIGHTS_POOL[0]!)

export const SESSION_EXPIRED_MESSAGE =
  '**Sesi Telah Berakhir**\n\n' +
  'Sesi percakapan ditutup otomatis karena tidak ada aktivitas selama 5 menit. ' +
  'Riwayat percakapan di atas tetap dapat Anda baca. Silakan klik tombol **Mulai Sesi Baru** di bawah untuk memulai percakapan baru.'

const HISTORY_ERROR =
  'Riwayat chat tidak bisa dimuat. Periksa koneksi backend lalu coba lagi.'
const OPEN_SESSION_ERROR = 'Percakapan tidak bisa dibuka. Coba lagi.'

const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Keep in sync with the `phone` variant in index.css. */
const PHONE_QUERY = '(max-width: 639px)'

/** Taller than any browser toolbar change, shorter than any on-screen keyboard. */
const KEYBOARD_MIN_HEIGHT = 100

export interface ChatOverlayProps {
  user: ChatUser
  suggestions: string[]
  /**
   * Optional mock list for the History view. When omitted, the overlay loads
   * real sessions from `/api/sessions` with local storage fallback.
   */
  historyItems?: ChatHistoryItem[]
  /** Domain/extension default transport; the extension injects its own. */
  requestReply?: ChatTransport
  /** The extension passes false (no history UI, no sessions calls). Defaults to true. */
  historyEnabled?: boolean
  /**
   * Start with the panel open (used by the `/chat/?panel=1` iframe embed so
   * visitors never see a nested launcher). Defaults to closed.
   */
  initialOpen?: boolean
  /**
   * Bare mode for the `/chat/?panel=1` iframe embed: the panel fills its
   * container edge-to-edge with no launcher, positioning, radius, shadow or
   * close action (closing resets to Home instead of unmounting). The host
   * page must render on a transparent background for this to blend in.
   */
  embed?: boolean
  conversationStore?: ConversationStore
  expandedUrl?: string
}

/**
 * Floating chatbot. One bottom-right anchor is shared by both states: while
 * closed only the launcher is rendered, while open only the panel is. The
 * local conversation is discarded on close, but the backend session remains
 * available from History. Submitted text is sent through the injected
 * transport; citations from the response are rendered under the assistant
 * reply. Features 2-minute dynamic insight rotation and 5-minute graceful
 * session expiry powered by a reliable wall-clock heartbeat engine.
 */
export function ChatOverlay({
  user,
  suggestions,
  historyItems: historyItemsProp,
  requestReply,
  historyEnabled = true,
  initialOpen = false,
  embed = false,
  expandedUrl,
}: ChatOverlayProps) {
  const [phase, setPhase] = useState<OverlayPhase>(initialOpen ? 'open' : 'closed')
  const [view, setView] = useState<ChatView>('home')
  const [isSessionExpired, setIsSessionExpired] = useState(false)
  const {
    messages,
    sessionId,
    isAssistantLoading,
    isHydrating,
    sendMessage,
    loadSession,
    resetConversation,
    appendMessage,
  } = useChatSession(requestReply)
  const [selectedHistoryId, setSelectedHistoryId] = useState<string | null>(null)
  const [historyItems, setHistoryItems] = useState<ChatHistoryItem[]>(historyItemsProp ?? [])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyError, setHistoryError] = useState<string | null>(null)
  const [expandError, setExpandError] = useState('')

  const targetExpandedUrl =
    expandedUrl ||
    (typeof window !== 'undefined' && (window as any).__IDMC_WEB_URL__) ||
    import.meta.env.WXT_WEB_URL?.trim() ||
    'http://localhost:5173/'

  const maximize = targetExpandedUrl
    ? () => {
        try {
          const convId = sessionId || crypto.randomUUID()
          window.open(
            expandedChatUrl(targetExpandedUrl, {
              id: convId,
              messages,
              updatedAt: Date.now(),
            }),
            '_blank',
            'noopener,noreferrer',
          )
          setExpandError('')
        } catch (error) {
          setExpandError(error instanceof Error ? error.message : 'Tab baru gagal dibuka.')
        }
      }
    : undefined

  const panelRef = useRef<HTMLDivElement>(null)
  const launcherRef = useRef<HTMLButtonElement>(null)
  const wasActiveRef = useRef(false)
  const shownInsightIdsRef = useRef<string[]>([])

  // Wall-clock tracking refs (immune to timer drift and mousemove jitter)
  const lastActivityTimeRef = useRef<number>(Date.now())
  const lastInsightTimeRef = useRef<number>(0)
  const warningSentRef = useRef<boolean>(false)
  const customWarningMsRef = useRef<number | null>(null)
  const isSessionExpiredRef = useRef<boolean>(false)
  const messagesRef = useRef(messages)
  messagesRef.current = messages

  // Keep isSessionExpiredRef in sync
  useEffect(() => {
    isSessionExpiredRef.current = isSessionExpired
  }, [isSessionExpired])

  // The view History was opened from, so Back returns to it. Written only when History opens.
  const previousViewRef = useRef<Exclude<ChatView, 'history'>>('home')

  const recordActivity = useCallback(() => {
    if (isSessionExpiredRef.current) return
    lastActivityTimeRef.current = Date.now()
    warningSentRef.current = false
  }, [])

  // Final step of closing: unmount the panel and preserve conversation state.
  const finishClose = useCallback(() => {
    setPhase('closed')
    setSelectedHistoryId(null)
    setHistoryError(null)
  }, [])

  // Start closing: play the exit animation first, or skip it for reduced motion.
  const requestClose = useCallback(() => {
    if (prefersReducedMotion()) finishClose()
    else setPhase((current) => (current === 'open' ? 'closing' : current))
  }, [finishClose])

  // In embed mode there is nothing to close into (no launcher); the close
  // action resets to a fresh Home view instead of unmounting the panel.
  const resetToHome = useCallback(() => {
    resetConversation()
    setView('home')
    setSelectedHistoryId(null)
    setHistoryError(null)
    previousViewRef.current = 'home'
  }, [resetConversation])

  const handleClose = embed ? resetToHome : requestClose

  const INSIGHT_STORAGE_KEY = 'idmc_last_insight_idx'

  const customInsightMsRef = useRef<number | null>(null)
  const customTimeoutMsRef = useRef<number | null>(null)

  const getInactivityInsightMs = useCallback((): number => {
    if (customInsightMsRef.current != null) return customInsightMsRef.current
    if (typeof window !== 'undefined' && (window as any).__IDMC_INSIGHT_MS__) {
      return Number((window as any).__IDMC_INSIGHT_MS__)
    }
    return INACTIVITY_INSIGHT_MS
  }, [])

  const getSessionTimeoutMs = useCallback((): number => {
    if (customTimeoutMsRef.current != null) return customTimeoutMsRef.current
    if (typeof window !== 'undefined' && (window as any).__IDMC_TIMEOUT_MS__) {
      return Number((window as any).__IDMC_TIMEOUT_MS__)
    }
    return SESSION_TIMEOUT_MS
  }, [])

  // Inactivity Heartbeat: checks wall-clock time every 1,000ms
  useEffect(() => {
    if (phase !== 'open') return

    if (!lastActivityTimeRef.current) {
      lastActivityTimeRef.current = Date.now()
    }

    console.info(
      `[IDMC Chatbot] Mesin Idle Aktif: Tier 1 Insight = ${Math.floor(getInactivityInsightMs() / 1000)}s, Tier 2 Timeout = ${Math.floor(getSessionTimeoutMs() / 1000)}s.\n` +
      `Panduan Pengujian Cepat di Console:\n` +
      `  - Uji Wawasan Instan: window.postMessage({ type: 'IDMC_TRIGGER_INSIGHT' }, '*')\n` +
      `  - Uji Selesai Sesi Instan: window.postMessage({ type: 'IDMC_TRIGGER_TIMEOUT' }, '*')\n` +
      `  - Mode Cepat (5s/10s/15s): window.postMessage({ type: 'IDMC_SET_FAST_TIMERS' }, '*')`,
    )

    let lastLoggedSecond = 0

    const checkInactivity = () => {
      if (isSessionExpiredRef.current || isAssistantLoading || isHydrating) {
        return
      }

      const now = Date.now()
      const idleMs = now - lastActivityTimeRef.current
      const insightMs = getInactivityInsightMs()
      const timeoutMs = getSessionTimeoutMs()
      const warningMs =
        customWarningMsRef.current ??
        (timeoutMs > 60_000 ? timeoutMs - 60_000 : Math.floor(timeoutMs * 0.7))
      const idleSec = Math.floor(idleMs / 1000)

      // Periodic observable log every 30s
      if (idleSec > 0 && idleSec % 30 === 0 && idleSec !== lastLoggedSecond) {
        lastLoggedSecond = idleSec
        console.log(
          `[IDMC Chatbot] Waktu idle: ${idleSec}s / ${Math.floor(timeoutMs / 1000)}s (Informasi: ${Math.floor(insightMs / 1000)}s | Peringatan: ${Math.floor(warningMs / 1000)}s | Sesi Diputus: ${Math.floor(timeoutMs / 1000)}s)`,
        )
      }

      // Step 3: 5 minutes idle -> Graceful Session Expiration (Sesi Diputus)
      if (idleMs >= timeoutMs) {
        isSessionExpiredRef.current = true
        setIsSessionExpired(true)
        appendMessage('assistant', SESSION_EXPIRED_MESSAGE)
        setView((current) => (current === 'home' ? 'chat' : current))
        console.warn(`[IDMC Chatbot] Sesi diputus otomatis setelah ${idleSec}s tidak aktif.`)
        return
      }

      // Step 2: 4 minutes idle -> 1-minute warning notice
      if (idleMs >= warningMs && !warningSentRef.current) {
        warningSentRef.current = true
        if (lastInsightTimeRef.current === 0) {
          lastInsightTimeRef.current = now
        }
        appendMessage(
          'assistant',
          '**Peringatan Tidak Aktif**\n\n' +
          'Sesi percakapan Anda tidak aktif selama 4 menit. Jika tidak ada aktivitas atau pertanyaan baru, sesi akan diputus otomatis dalam 1 menit.',
        )
        setView((current) => (current === 'home' ? 'chat' : current))
        console.info(`[IDMC Chatbot] Peringatan tidak aktif ditampilkan (${idleSec}s idle).`)
        return
      }

      // Step 1: 2 minutes idle -> Proactive interesting dataset insight
      if (idleMs >= insightMs && lastInsightTimeRef.current === 0) {
        if (hasRecentInsight(messagesRef.current)) {
          return
        }
        lastInsightTimeRef.current = now
        const insight = getNextUniqueInsight(messagesRef.current, INSIGHT_STORAGE_KEY)
        appendMessage('assistant', formatInsightMessage(insight))
        setView((current) => (current === 'home' ? 'chat' : current))
        console.info(`[IDMC Chatbot] Informasi menarik ditampilkan setelah ${idleSec}s idle: "${insight.title}".`)
      }
    }

    const intervalId = window.setInterval(checkInactivity, 1_000)

    // Check immediately when tab becomes visible or receives focus (recovers from tab throttling)
    const handleVisibility = () => {
      if (!document.hidden) {
        checkInactivity()
      }
    }
    document.addEventListener('visibilitychange', handleVisibility)
    window.addEventListener('focus', handleVisibility)

    // Bridge for instant QA testing and prompt hyperlinks from any context
    const handleMessage = (event: MessageEvent) => {
      const data = event.data
      if (!data || typeof data !== 'object') return

      if (data.type === 'IDMC_TRIGGER_INSIGHT') {
        if (hasRecentInsight(messagesRef.current)) {
          console.info('[IDMC Chatbot] Manual Trigger: Insight sudah ada dalam percakapan aktif.')
          return
        }
        lastInsightTimeRef.current = Date.now()
        const insight = getNextUniqueInsight(messagesRef.current, INSIGHT_STORAGE_KEY)
        appendMessage('assistant', formatInsightMessage(insight))
        setView((current) => (current === 'home' ? 'chat' : current))
        console.info('[IDMC Chatbot] Manual Trigger: Wawasan dataset berhasil dimunculkan.')
      } else if (data.type === 'IDMC_TRIGGER_TIMEOUT') {
        isSessionExpiredRef.current = true
        setIsSessionExpired(true)
        appendMessage('assistant', SESSION_EXPIRED_MESSAGE)
        setView((current) => (current === 'home' ? 'chat' : current))
        console.warn('[IDMC Chatbot] Manual Trigger: Sesi expired berhasil dimunculkan.')
      } else if (data.type === 'IDMC_SET_FAST_TIMERS') {
        customInsightMsRef.current = 5_000
        customWarningMsRef.current = 10_000
        customTimeoutMsRef.current = 15_000
        lastActivityTimeRef.current = Date.now()
        lastInsightTimeRef.current = 0
        warningSentRef.current = false
        console.info('[IDMC Chatbot] Mode Uji Cepat Aktif: Informasi = 5s, Peringatan = 10s, Sesi Diputus = 15s.')
      } else if (data.type === 'IDMC_RESET_TIMERS') {
        customInsightMsRef.current = null
        customWarningMsRef.current = null
        customTimeoutMsRef.current = null
        lastActivityTimeRef.current = Date.now()
        lastInsightTimeRef.current = 0
        warningSentRef.current = false
        console.info('[IDMC Chatbot] Timers kembali ke standar: Informasi = 120s, Peringatan = 240s, Sesi Diputus = 300s (5 menit).')
      } else if (data.type === 'IDMC_SEND_PROMPT' && typeof data.prompt === 'string') {
        lastActivityTimeRef.current = Date.now()
        lastInsightTimeRef.current = 0
        warningSentRef.current = false
        isSessionExpiredRef.current = false
        setIsSessionExpired(false)
        void sendMessage(data.prompt)
        setView('chat')
      }
    }
    window.addEventListener('message', handleMessage)

    // User activity listener: keydown or pointerdown inside the panel resets idle timer
    const panel = panelRef.current
    const handlePanelActivity = () => {
      recordActivity()
    }

    if (panel) {
      panel.addEventListener('keydown', handlePanelActivity, { passive: true })
      panel.addEventListener('pointerdown', handlePanelActivity, { passive: true })
    }

    return () => {
      window.clearInterval(intervalId)
      document.removeEventListener('visibilitychange', handleVisibility)
      window.removeEventListener('focus', handleVisibility)
      window.removeEventListener('message', handleMessage)
      if (panel) {
        panel.removeEventListener('keydown', handlePanelActivity)
        panel.removeEventListener('pointerdown', handlePanelActivity)
      }
    }
  }, [phase, isAssistantLoading, isHydrating, recordActivity, appendMessage, getInactivityInsightMs, getSessionTimeoutMs, sendMessage])

  // Home submit or suggestion click: send the text and switch to Conversation.
  const startConversation = (text: string) => {
    lastActivityTimeRef.current = Date.now()
    lastInsightTimeRef.current = 0
    warningSentRef.current = false
    isSessionExpiredRef.current = false
    setIsSessionExpired(false)
    void sendMessage(text)
    setView('chat')
  }

  const handleSendMessage = (text: string) => {
    lastActivityTimeRef.current = Date.now()
    lastInsightTimeRef.current = 0
    warningSentRef.current = false
    isSessionExpiredRef.current = false
    setIsSessionExpired(false)
    void sendMessage(text)
  }

  const handleStartFreshSession = useCallback(() => {
    lastActivityTimeRef.current = Date.now()
    lastInsightTimeRef.current = 0
    warningSentRef.current = false
    isSessionExpiredRef.current = false
    setIsSessionExpired(false)
    resetConversation([createWelcomeMessage()])
    shownInsightIdsRef.current = []
    setView('chat')
  }, [resetConversation])

  const openHistory = () => {
    if (!historyEnabled) return
    if (view !== 'history') previousViewRef.current = view
    setView('history')
    if (historyItemsProp !== undefined) return

    setHistoryLoading(true)
    setHistoryError(null)
    void listSessions()
      .then((sessions) => {
        if (sessions.length > 0) {
          setHistoryItems(
            sessions.slice(0, 10).map((session) => ({
              id: session.id,
              title: session.title,
              updatedAt: session.updatedAt,
            })),
          )
        } else {
          const local = getLocalSessionSummaries()
          setHistoryItems(local.slice(0, 10))
        }
      })
      .catch(() => {
        const local = getLocalSessionSummaries()
        if (local.length > 0) {
          setHistoryItems(local.slice(0, 10))
          setHistoryError(null)
        } else {
          setHistoryError(HISTORY_ERROR)
        }
      })
      .finally(() => setHistoryLoading(false))
  }

  const closeHistory = () => setView(previousViewRef.current)

  const handleClearHistory = useCallback(() => {
    clearLocalSessions()
    setHistoryItems([])
    setSelectedHistoryId(null)
    setHistoryError(null)
  }, [])

  const handleSelectHistory = (id: string) => {
    setSelectedHistoryId(id)
    if (historyItemsProp !== undefined) return

    setHistoryError(null)
    void loadSession(id)
      .then(() => {
        recordActivity()
        setIsSessionExpired(false)
        setView('chat')
      })
      .catch((error) => {
        // 404 = deleted or another browser's session: drop it from the list.
        if ((error as { status?: unknown })?.status === 404) {
          setHistoryItems((prev) => prev.filter((item) => item.id !== id))
          setSelectedHistoryId(null)
          setHistoryError(null)
          return
        }
        setHistoryError(OPEN_SESSION_ERROR)
      })
  }

  const handlePanelAnimationEnd = (event: AnimationEvent<HTMLDivElement>) => {
    // Ignore bubbled events from children (e.g. a message's entrance animation).
    if (phase === 'closing' && event.target === event.currentTarget) finishClose()
  }

  // Fallback so the panel can never get stuck in `closing`.
  useEffect(() => {
    if (phase !== 'closing') return
    const timeout = window.setTimeout(finishClose, CLOSE_FALLBACK_MS)
    return () => window.clearTimeout(timeout)
  }, [phase, finishClose])

  // Escape resets the embed, or closes the floating panel.
  useEffect(() => {
    if (phase !== 'open') return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') handleClose()
    }
    // Listen inside the shadow tree when embedded in one, so portal
    // shortcuts do not receive our keys.
    const root = panelRef.current?.getRootNode() ?? document
    root.addEventListener('keydown', handleKeyDown as EventListener)
    return () => root.removeEventListener('keydown', handleKeyDown as EventListener)
  }, [phase, handleClose])

  // Move focus into the panel when it opens so keyboard users land inside it.
  useEffect(() => {
    if (phase === 'open') panelRef.current?.focus()
  }, [phase])

  // Switching views unmounts the focused button (history / back); hand focus back to the
  // panel instead of dropping it on <body>. A view that autofocuses (the composer) wins.
  useEffect(() => {
    const panel = panelRef.current
    const root = panel?.getRootNode()
    const activeElement = root instanceof ShadowRoot ? root.activeElement : document.activeElement
    if (phase === 'open' && panel && !panel.contains(activeElement)) panel.focus()
  }, [view, phase])

  // After the panel has closed and the launcher is back, hand focus to the launcher.
  useEffect(() => {
    if (phase === 'closed' && wasActiveRef.current) launcherRef.current?.focus()
    wasActiveRef.current = phase !== 'closed'
  }, [phase])

  // On phones the open panel fills the screen, so stop the portal page scrolling behind it.
  // Restored when the panel closes, the viewport grows past the phone range, or the widget unmounts.
  const isPanelShown = phase !== 'closed'
  useEffect(() => {
    if (!isPanelShown) return
    const query = window.matchMedia(PHONE_QUERY)
    const body = document.body
    const previousOverflow = body.style.overflow
    let locked = false
    const sync = () => {
      if (query.matches && !locked) {
        body.style.overflow = 'hidden'
        locked = true
      } else if (!query.matches && locked) {
        body.style.overflow = previousOverflow
        locked = false
      }
    }
    sync()
    query.addEventListener('change', sync)
    return () => {
      query.removeEventListener('change', sync)
      if (locked) body.style.overflow = previousOverflow
    }
  }, [isPanelShown])

  // On phones the on-screen keyboard usually shrinks only the visual viewport, so the full-screen
  // panel would slide under it and hide the composer. Fit the panel to the visual viewport while the
  // keyboard is open by overriding the panel's size/offset variables inline; they are cleared when it
  // closes. Pinch-zoom is ignored, and browsers that resize the layout viewport need no adjustment.
  useEffect(() => {
    const viewport = window.visualViewport
    const panel = panelRef.current
    if (!isPanelShown || !viewport || !panel) return
    const query = window.matchMedia(PHONE_QUERY)
    const clear = () => {
      panel.style.removeProperty('--idmc-overlay-panel-height')
      panel.style.removeProperty('--idmc-overlay-inset-end')
      panel.style.removeProperty('--idmc-safe-bottom')
    }
    const sync = () => {
      const layoutHeight = document.documentElement.clientHeight
      const keyboardOpen = query.matches
        && Math.abs(viewport.scale - 1) < 0.01
        && layoutHeight - viewport.height > KEYBOARD_MIN_HEIGHT
      if (!keyboardOpen) {
        clear()
        return
      }
      panel.style.setProperty('--idmc-overlay-panel-height', `${viewport.height}px`)
      panel.style.setProperty(
        '--idmc-overlay-inset-end',
        `${Math.max(0, layoutHeight - viewport.height - viewport.offsetTop)}px`,
      )
      // The keyboard covers the home-indicator area, so the footer needs no safe-area padding.
      panel.style.setProperty('--idmc-safe-bottom', '0px')
    }
    sync()
    viewport.addEventListener('resize', sync)
    viewport.addEventListener('scroll', sync)
    query.addEventListener('change', sync)
    return () => {
      viewport.removeEventListener('resize', sync)
      viewport.removeEventListener('scroll', sync)
      query.removeEventListener('change', sync)
      clear()
    }
  }, [isPanelShown])

  return (
    <div
      className={cn(
        'idmc-chatbot idmc-overlay',
        widgetClasses,
        embed
          ? '[inline-size:100%] [block-size:100%]'
          : [
              '[--idmc-overlay-gutter:var(--idmc-space-5)] [--idmc-overlay-launcher-size:var(--idmc-space-10)]',
              '[--idmc-overlay-panel-width:380px] [--idmc-overlay-panel-height:600px]',
              '[--idmc-overlay-inset-inline:max(_var(--idmc-overlay-gutter),_env(safe-area-inset-left,_0px),_env(safe-area-inset-right,_0px)_)]',
              '[--idmc-overlay-inset-start:max(var(--idmc-overlay-gutter),_env(safe-area-inset-top,_0px))]',
              '[--idmc-overlay-inset-end:max(var(--idmc-overlay-gutter),_env(safe-area-inset-bottom,_0px))]',
              'tablet:[--idmc-overlay-gutter:var(--idmc-space-4)] mobile:[--idmc-overlay-gutter:var(--idmc-space-3)]',
              'mobile:[--idmc-overlay-launcher-size:var(--idmc-space-9)] mobile:[--idmc-overlay-panel-width:100%]',
              'mobile:[--idmc-overlay-panel-height:100%] short:[--idmc-overlay-gutter:var(--idmc-space-2)]',
              'short:[--idmc-overlay-launcher-size:var(--idmc-space-9)]',
              // Fluid floating window between phone and desktop. The panel's own min() against the
              // viewport minus its insets still applies, so safe areas can never push it off-screen.
              'medium:[--idmc-overlay-panel-width:min(380px,_calc(100vw_-_32px))]',
              'medium:[--idmc-overlay-panel-height:min(560px,_calc(100dvh_-_32px))]',
            ],
      )}
    >
      {phase === 'closed' ? (
        embed ? null : (
          <ChatLauncher ref={launcherRef} onOpen={() => setPhase('open')} />
        )
      ) : (
        <div
          ref={panelRef}
          className={cn(
            'idmc-overlay__panel',
            embed
              ? [
                  'static [inline-size:100%] [block-size:100%]',
                  'overflow-hidden [background:var(--idmc-color-neutral-200)]',
                ]
              : [
                  'fixed [inset-inline-end:var(--idmc-overlay-inset-inline)]',
                  '[inset-block-end:var(--idmc-overlay-inset-end)] [z-index:1000]',
                  '[inline-size:min(_var(--idmc-overlay-panel-width),_calc(100%_-_2_*_var(--idmc-overlay-inset-inline))_)]',
                  '[block-size:min(_var(--idmc-overlay-panel-height),_calc(100%_-_var(--idmc-overlay-inset-start)_-_var(--idmc-overlay-inset-end))_)]',
                  'overflow-hidden [border-radius:var(--idmc-radius-4)] [background:var(--idmc-color-neutral-200)]',
                  '[box-shadow:var(--idmc-shadow-e3)] [transform-origin:100%_100%]',
                  '[animation:idmc-panel-in_var(--idmc-motion-duration-base)_var(--idmc-motion-ease-out)]',
                  'supports-[block-size:_100dvh]:[block-size:min(_var(--idmc-overlay-panel-height),_calc(100dvh_-_var(--idmc-overlay-inset-start)_-_var(--idmc-overlay-inset-end))_)]',
                  '[&:focus-visible]:[outline:var(--idmc-stroke-2)_solid_var(--idmc-color-primary-300)]',
                  '[&:focus-visible]:[outline-offset:calc(-1_*_var(--idmc-stroke-2))]',
                  "[&[data-state='closing']]:[animation:idmc-panel-out_var(--idmc-motion-duration-fast)_var(--idmc-motion-ease-out)_forwards]",
                  "[&[data-state='closing']]:pointer-events-none",
                  // Phone: full-screen sheet. Reuses the size/inset formulas above with zero insets, and
                  // exposes the safe areas to the header and footer (they default to 0px elsewhere).
                  'phone:[--idmc-overlay-inset-inline:0px] phone:[--idmc-overlay-inset-start:0px] phone:[--idmc-overlay-inset-end:0px]',
                  'phone:[--idmc-overlay-panel-width:100%] phone:[--idmc-overlay-panel-height:100dvh]',
                  'phone:[--idmc-safe-top:env(safe-area-inset-top,_0px)] phone:[--idmc-safe-bottom:env(safe-area-inset-bottom,_0px)]',
                  'phone:[border-radius:0]',
                ],
          )}
          data-state={phase}
          role="dialog"
          aria-label="Chatbot Data Publik"
          tabIndex={-1}
          inert={phase === 'closing'}
          onAnimationEnd={handlePanelAnimationEnd}
        >
          {view === 'home' && (
            <HomeView
              user={user}
              suggestions={suggestions}
              onSubmit={startConversation}
              onSelectSuggestion={startConversation}
              onOpenHistory={historyEnabled ? openHistory : undefined}
              onMaximize={maximize}
              maximizeDisabled={isAssistantLoading}
              onClose={handleClose}
            />
          )}
          {view === 'chat' && (
            <ConversationView
              user={user}
              messages={messages}
              isAssistantLoading={isAssistantLoading || isHydrating}
              onSend={handleSendMessage}
              onOpenHistory={historyEnabled ? openHistory : undefined}
              onMaximize={maximize}
              maximizeDisabled={isAssistantLoading}
              onClose={handleClose}
              isSessionExpired={isSessionExpired}
              onResetSession={handleStartFreshSession}
            />
          )}
          {historyEnabled && view === 'history' && (
            <HistoryView
              items={historyItems}
              selectedId={selectedHistoryId}
              onSelect={handleSelectHistory}
              onBack={closeHistory}
              onMaximize={maximize}
              maximizeDisabled={isAssistantLoading}
              onClose={handleClose}
              isLoading={historyLoading}
              error={historyError}
              onClearHistory={handleClearHistory}
            />
          )}
          {expandError && (
            <div role="alert" className="absolute bottom-0 inset-x-0 bg-white p-3 text-sm text-[var(--idmc-color-primary-500)] shadow">
              {expandError}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
