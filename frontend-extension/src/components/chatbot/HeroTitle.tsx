import { cn } from '../../lib/utils'

export interface HeroTitleProps {
  title?: string
  tagline?: string
}

export function HeroTitle({
  title = 'Ada yang bisa saya bantu?',
  tagline = 'Jelajahi data publik Yogyakarta.',
}: HeroTitleProps) {
  return (
    <hgroup className={cn('idmc-hero-title', '[margin:0] [color:var(--idmc-color-primary-500)]')}>
      <h1
        className={cn(
          'idmc-hero-title__heading',
          '[margin:0] [font:var(--idmc-type-h5)] [letter-spacing:-0.015em] [text-wrap:balance]',
          'narrow:[font:var(--idmc-type-h6)] narrow:[letter-spacing:0]',
        )}
      >
        {title}
      </h1>
      <p
        className={cn(
          'idmc-hero-title__tagline',
          '[margin-block-start:var(--idmc-space-1)] [margin-block-end:0] [font:var(--idmc-type-b3)] [color:var(--idmc-color-neutral-700)]',
        )}
      >
        {tagline}
      </p>
    </hgroup>
  )
}
