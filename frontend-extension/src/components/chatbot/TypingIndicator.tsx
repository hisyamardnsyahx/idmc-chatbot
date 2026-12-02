import { cn } from '../../lib/utils'
import { MessageBubble } from './MessageBubble'

export interface TypingIndicatorProps {
  label?: string
}

/**
 * Assistant-side bubble with three animated dots. Pure presentation: it does not
 * know why the assistant is loading, and nothing here fakes a delay or a reply.
 */
export function TypingIndicator({ label = 'Menyiapkan jawaban…' }: TypingIndicatorProps) {
  return (
    <MessageBubble role="assistant">
      <span
        className={cn(
          'idmc-typing',
          'inline-flex flex-wrap items-center [gap:var(--idmc-space-1)] [--idmc-typing-dot-size:6px]',
          '[font:var(--idmc-type-b3)] [color:var(--idmc-color-neutral-700)]',
        )}
        role="status"
      >
        <span
          className={cn(
            'idmc-typing__dot inline-block [inline-size:var(--idmc-typing-dot-size)] [block-size:var(--idmc-typing-dot-size)]',
            '[border-radius:var(--idmc-radius-full)] [background:var(--idmc-color-neutral-600)]',
            'animate-[idmc-bounce_1.4s_infinite_ease-in-out_both]',
          )}
          aria-hidden="true"
        />
        <span
          className={cn(
            'idmc-typing__dot inline-block [inline-size:var(--idmc-typing-dot-size)] [block-size:var(--idmc-typing-dot-size)]',
            '[border-radius:var(--idmc-radius-full)] [background:var(--idmc-color-neutral-600)]',
            'animate-[idmc-bounce_1.4s_infinite_ease-in-out_both_200ms]',
          )}
          aria-hidden="true"
        />
        <span
          className={cn(
            'idmc-typing__dot inline-block [inline-size:var(--idmc-typing-dot-size)] [block-size:var(--idmc-typing-dot-size)]',
            '[border-radius:var(--idmc-radius-full)] [background:var(--idmc-color-neutral-600)]',
            'animate-[idmc-bounce_1.4s_infinite_ease-in-out_both_400ms]',
          )}
          aria-hidden="true"
        />
        <span className="[margin-inline-start:var(--idmc-space-1)]">{label}</span>
      </span>
    </MessageBubble>
  )
}
