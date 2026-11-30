import { cn } from '../../lib/utils'
import { Glyph } from './Glyph'
import type { ReactNode } from 'react'

export interface IconButtonProps {
  label: string
  children?: ReactNode
  iconSrc?: string
  iconInset?: string
  onClick?: () => void
  disabled?: boolean
}

/**
 * Circle icon button for header actions (back, close, history).
 *
 * Sized via tokens with primary focus ring and disabled styling.
 */
export function IconButton({
  label,
  children,
  iconSrc,
  iconInset = '8.33% 8.33% 8.33% 12.5%',
  onClick,
  disabled = false,
}: IconButtonProps) {
  return (
    <button
      type="button"
      className={cn(
        'idmc-icon-button',
        'inline-flex flex-none items-center justify-center [inline-size:var(--idmc-header-action-size)]',
        '[block-size:var(--idmc-header-action-size)] [padding:0] overflow-clip [border:0] [border-radius:44px]',
        '[background:var(--idmc-color-neutral-100)] cursor-pointer',
        '[box-shadow:inset_0_0_0_var(--idmc-stroke-0)_var(--idmc-color-neutral-300)]',
        '[transition:background-color_var(--idmc-motion-duration-fast)_var(--idmc-motion-ease-out),_transform_var(--idmc-motion-duration-fast)_var(--idmc-motion-ease-out)]',
        '[&:hover]:[background:var(--idmc-color-primary-10-a10)]',
        '[&:active]:[transform:scale(0.94)]',
        '[&:focus-visible]:[outline:var(--idmc-stroke-1)_solid_var(--idmc-color-primary-500)]',
        '[&:focus-visible]:[outline-offset:var(--idmc-stroke-1)]',
      )}
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
    >
      {children ?? (iconSrc ? <Glyph src={iconSrc} size={24} inset={iconInset} /> : null)}
    </button>
  )
}
