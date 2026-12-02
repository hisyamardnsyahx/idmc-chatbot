import { cn } from '../../lib/utils'

export interface SuggestionChipProps {
  label: string
  onClick: () => void
}

/**
 * Interactive pill that seeds the composer with a prompt.
 *
 * Uses the Figma design tokens: primary-10-a10 tinted background, rounded-full,
 * small uppercase/caption typography, and primary focus ring.
 */
export function SuggestionChip({ label, onClick }: SuggestionChipProps) {
  return (
    <button
      type="button"
      className={cn(
        'idmc-suggestion-chip',
        'inline-flex [flex:0_1_auto] items-center justify-center [gap:var(--idmc-space-1)] [max-inline-size:100%]',
        '[min-block-size:var(--idmc-space-7)] [padding:var(--idmc-space-1)_var(--idmc-space-2)]',
        '[border:var(--idmc-stroke-0)_solid_var(--idmc-color-primary-200)] [border-radius:var(--idmc-radius-full)]',
        '[background:var(--idmc-color-primary-10-a10)] [color:var(--idmc-color-primary-700)] [font:var(--idmc-type-b4)]',
        '[&]:[font-weight:500] [letter-spacing:0] text-start [overflow-wrap:anywhere] cursor-pointer',
        'transition-colors [transition-duration:var(--idmc-motion-duration-fast)]',
        '[&:hover]:[background:var(--idmc-color-primary-100)] [&:hover]:[border-color:var(--idmc-color-primary-400)] [&:hover]:[color:var(--idmc-color-primary-800)]',
        '[&:focus-visible]:[background:var(--idmc-color-primary-100)]',
        '[&:active]:[transform:scale(0.97)]',
        '[&:focus-visible]:[outline:var(--idmc-stroke-1)_solid_var(--idmc-color-primary-500)]',
        '[&:focus-visible]:[outline-offset:calc(-1_*_var(--idmc-stroke-1))]',
      )}
      onClick={onClick}
    >
      <span>{label}</span>
    </button>
  )
}
