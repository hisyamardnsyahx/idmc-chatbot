import { cn } from '../../lib/utils'

export interface SendButtonProps {
  label?: string
  disabled?: boolean
}

/**
 * Circle button with paper plane glyph.
 *
 * Primary active styling (red gradient / shadow) per Figma design.
 */
export function SendButton({ label = 'Kirim pesan', disabled = false }: SendButtonProps) {
  return (
    <button
      type="submit"
      className={cn(
        'idmc-send-button',
        'inline-flex flex-none items-center justify-center [inline-size:48px] [block-size:48px] [padding:0]',
        'overflow-clip [border:0] [border-radius:48px]',
        '[background:var(--idmc-color-primary-500)] [color:var(--idmc-color-neutral-100)] cursor-pointer',
        '[box-shadow:var(--idmc-shadow-e1)]',
        '[&:focus-visible]:[outline:var(--idmc-stroke-1)_solid_var(--idmc-color-secondary-500)]',
        '[&:focus-visible]:[outline-offset:var(--idmc-stroke-1)] [&:disabled]:cursor-not-allowed',
        '[&:disabled]:[opacity:0.55]',
        '[transition:opacity_var(--idmc-motion-duration-fast)_var(--idmc-motion-ease-out),_transform_var(--idmc-motion-duration-fast)_var(--idmc-motion-ease-out)]',
        '[&:enabled:hover]:[transform:translateY(calc(-1_*_var(--idmc-space-0)))]',
        '[&:enabled:active]:[transform:scale(0.94)]',
      )}
      aria-label={label}
      disabled={disabled}
    >
      <svg
        className="[inline-size:24px] [block-size:24px]"
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <path
          d="M2.01 21L23 12L2.01 3L2 10L17 12L2 14L2.01 21Z"
          fill="currentColor"
        />
      </svg>
    </button>
  )
}
