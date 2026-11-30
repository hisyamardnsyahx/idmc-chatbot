import { cn } from '../../lib/utils'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import Markdown, { defaultUrlTransform } from 'react-markdown'
import type { Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { remarkSpacedBold } from './remarkSpacedBold'

export interface MarkdownContentProps {
  text: string
  /** Optional handler when a dynamic prompt hyperlink is clicked */
  onSendPrompt?: (prompt: string) => void
}

function customUrlTransform(url: string): string {
  if (url.startsWith('idmc-prompt:') || url.startsWith('#prompt:')) {
    return url
  }
  return defaultUrlTransform(url)
}

const tableButtonClasses = [
  'inline-grid size-8 place-items-center cursor-pointer aria-disabled:cursor-default aria-disabled:opacity-40',
  '[border:1px_solid_var(--idmc-color-neutral-400)] [border-radius:var(--idmc-radius-2)]',
  '[background:var(--idmc-color-neutral-100)] [color:var(--idmc-color-neutral-800)]',
  'aria-[disabled=false]:hover:[background:var(--idmc-color-secondary-200)]',
].join(' ')

function ScrollableTable({ children }: { children: ReactNode }) {
  const regionId = useId()
  const regionRef = useRef<HTMLDivElement>(null)
  const tableRef = useRef<HTMLTableElement>(null)
  const [edges, setEdges] = useState({ left: false, right: false })

  useEffect(() => {
    const region = regionRef.current
    const table = tableRef.current
    if (!region || !table) return
    const updateEdges = () =>
      setEdges({
        left: region.scrollLeft > 1,
        right: region.scrollLeft + region.clientWidth < region.scrollWidth - 1,
      })
    const observer = new ResizeObserver(updateEdges)
    observer.observe(region)
    observer.observe(table)
    region.addEventListener('scroll', updateEdges, { passive: true })
    updateEdges()
    return () => {
      observer.disconnect()
      region.removeEventListener('scroll', updateEdges)
    }
  }, [])

  const scroll = (direction: -1 | 1) => {
    const region = regionRef.current
    region?.scrollBy({ left: direction * region.clientWidth * 0.8, behavior: 'smooth' })
  }

  return (
    <div className="my-3 min-w-0 max-w-full">
      <div
        ref={regionRef}
        id={regionId}
        className={cn(
          'idmc-markdown__table min-w-0 max-w-full overflow-x-auto',
          '[overscroll-behavior-inline:contain] [overscroll-behavior-y:auto]',
        )}
        role="region"
        aria-label="Tabel jawaban"
        tabIndex={0}
      >
        <table ref={tableRef} className="w-max min-w-full">
          {children}
        </table>
      </div>
      {(edges.left || edges.right) && (
        <div className="mt-2 flex items-center justify-end gap-1">
          <button
            type="button"
            className={tableButtonClasses}
            aria-controls={regionId}
            aria-label="Geser tabel ke kiri"
            aria-disabled={!edges.left}
            onClick={() => edges.left && scroll(-1)}
          >
            <ChevronLeft aria-hidden="true" size={16} />
          </button>
          <button
            type="button"
            className={tableButtonClasses}
            aria-controls={regionId}
            aria-label="Geser tabel ke kanan"
            aria-disabled={!edges.right}
            onClick={() => edges.right && scroll(1)}
          >
            <ChevronRight aria-hidden="true" size={16} />
          </button>
        </div>
      )}
    </div>
  )
}

export function MarkdownContent({ text, onSendPrompt }: MarkdownContentProps) {
  const sanitizedText = useMemo(() => {
    if (!text) return ''
    return text
      .replace(/Jumlah\s+Kendaraan\s*\(\s*[`']?SUM\(vehicle_count\)[`']?\s*\)/gi, 'Jumlah Kendaraan')
      .replace(/Jumlah\s*\(\s*[`']?SUM\(vehicle_count\)[`']?\s*\)/gi, 'Jumlah Kendaraan')
      .replace(/\(?\s*[`']?SUM\(vehicle_count\)[`']?\s*\)?/gi, 'Jumlah Kendaraan')
      .replace(/`SUM\([^)]+\)`/gi, 'Jumlah')
      .replace(/SUM\([^)]+\)/gi, 'Jumlah')
      .replace(/`cctv-uptmalioboro`/gi, 'Kamera CCTV Malioboro')
      .replace(/`cctv-atcs`/gi, 'Kamera CCTV ATCS')
      .replace(/`cctv-kominfogk`/gi, 'Kamera CCTV Kominfo Gunungkidul')
      .replace(/`cctv-kominfosleman`/gi, 'Kamera CCTV Kominfo Sleman')
      .replace(/`cctv-kp`/gi, 'Kamera CCTV Kulon Progo')
      .replace(/`cctv-bantul`/gi, 'Kamera CCTV Bantul')
      .replace(/`cctv-sleman`/gi, 'Kamera CCTV Sleman')
      .replace(/`cctv-sungai`/gi, 'Kamera CCTV Pemantauan Sungai')
      .replace(/`cctv-public`/gi, 'Kamera CCTV Fasilitas Publik')
      .replace(/`cd-[a-z0-9]+`/gi, 'Tabel Rencana SPBE')
  }, [text])

  const components: Components = useMemo(
    () => ({
      a: ({ children, href, title }) => {
        if (href && (href.startsWith('idmc-prompt:') || href.startsWith('#prompt:'))) {
          const raw = href.replace(/^(idmc-prompt:|#prompt:)/, '')
          let promptText = raw
          try {
            promptText = decodeURIComponent(raw)
          } catch {
            // Fallback to raw if decodeURIComponent throws
          }
          promptText = promptText.trim().replace(/^["']|["']$/g, '')

          const handleTrigger = (e: React.MouseEvent | React.KeyboardEvent) => {
            e.preventDefault()
            e.stopPropagation()
            if (onSendPrompt) {
              onSendPrompt(promptText)
            } else if (typeof window !== 'undefined') {
              window.postMessage({ type: 'IDMC_SEND_PROMPT', prompt: promptText }, '*')
            }
          }

          return (
            <button
              type="button"
              onClick={handleTrigger}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  handleTrigger(e)
                }
              }}
              className={cn(
                'cursor-pointer text-left font-semibold text-[var(--idmc-color-primary-600)]',
                'underline hover:text-[var(--idmc-color-primary-800)] hover:underline',
                'focus-visible:outline-2 focus-visible:outline-[var(--idmc-color-primary-500)]',
                'transition-colors inline font-sans p-0 m-0 bg-transparent border-0',
              )}
              title={title ?? `Tanyakan: "${promptText}"`}
            >
              {children}
            </button>
          )
        }
        return href ? (
          <a href={href} title={title} target="_blank" rel="noopener noreferrer">
            {children}
          </a>
        ) : (
          <span>{children}</span>
        )
      },
      table: ({ children }) => <ScrollableTable>{children}</ScrollableTable>,
      // Replies should not load arbitrary remote images/tracking pixels.
      img: ({ alt }) => (alt ? <span>{alt}</span> : null),
    }),
    [onSendPrompt],
  )

  return (
    <div
      className={cn(
        'idmc-markdown',
        '[min-inline-size:0] [overflow-wrap:anywhere] [&_>_:first-child]:[margin-block-start:0]',
        '[&_>_:last-child]:[margin-block-end:0]',
        '[&_:is(p,_ul,_ol,_pre,_blockquote,_h1,_h2,_h3,_h4,_h5,_h6)]:[margin-block:var(--idmc-space-3)]',
        '[&_:is(h1,_h2,_h3,_h4,_h5,_h6)]:[font:var(--idmc-type-b1)]',
        '[&_:is(h1,_h2,_h3,_h4,_h5,_h6)]:[&]:[font-weight:700]',
        '[&_:is(ul,_ol)]:[padding-inline-start:var(--idmc-space-6)]',
        '[&_li_+_li]:[margin-block-start:var(--idmc-space-1)] [&_li_>_p]:[margin-block:var(--idmc-space-1)]',
        '[&_a]:[color:var(--idmc-color-primary-700)] [&_a]:[text-underline-offset:3px]',
        '[&_:is(a,_.idmc-markdown__table):focus-visible]:[outline:var(--idmc-stroke-1)_solid_var(--idmc-color-primary-500)]',
        '[&_:is(a,_.idmc-markdown__table):focus-visible]:[outline-offset:var(--idmc-space-0)]',
        '[&_code]:[padding:var(--idmc-space-0)_var(--idmc-space-1)]',
        '[&_code]:[border-radius:var(--idmc-radius-1)] [&_code]:[background:var(--idmc-color-neutral-200)]',
        '[&_code]:[font-family:ui-monospace,_Consolas,_monospace] [&_code]:[font-size:0.875em]',
        '[&_pre]:[max-inline-size:100%] [&_pre]:[padding:var(--idmc-space-3)] [&_pre]:overflow-x-auto',
        '[&_pre]:[border-radius:var(--idmc-radius-2)] [&_pre]:[background:var(--idmc-color-neutral-200)]',
        '[&_pre]:[overscroll-behavior-inline:contain] [&_pre_code]:[padding:0] [&_pre_code]:whitespace-pre',
        '[&_pre_code]:[overflow-wrap:normal] [&_blockquote]:[margin-inline:0]',
        '[&_blockquote]:[padding-inline-start:var(--idmc-space-3)]',
        '[&_blockquote]:[border-inline-start:var(--idmc-stroke-1)_solid_var(--idmc-color-secondary-400)]',
        '[&_blockquote]:[color:var(--idmc-color-neutral-700)] [&_strong]:[font-weight:700] [&_table]:[inline-size:100%]',
        '[&_table]:border-collapse [&_table]:[font:var(--idmc-type-b3)] [&_:is(th,_td)]:[min-inline-size:80px]',
        '[&_:is(th,_td)]:[padding:var(--idmc-space-2)]',
        '[&_:is(th,_td)]:[border:var(--idmc-stroke-0)_solid_var(--idmc-color-neutral-400)]',
        '[&_:is(th,_td)]:align-top [&_:is(th,_td)]:text-start [&_:is(th,_td)]:[overflow-wrap:normal]',
        '[&_:is(th,_td)_code]:[background:transparent] [&_:is(th,_td)_code]:[padding:0] [&_:is(th,_td)_code]:[font-family:inherit]',
        '[&_th]:[background:var(--idmc-color-secondary-200)] [&_th]:[font-weight:700] [&_hr]:[border:0]',
        // Top border must survive Tailwind's shorthand/longhand utility ordering.
        '[&_hr]:[border-block-start:var(--idmc-stroke-0)_solid_var(--idmc-color-neutral-400)]!',
        '[&_.contains-task-list]:[padding-inline-start:var(--idmc-space-1)] [&_.contains-task-list]:list-none',
        "[&_input[type='checkbox']]:[margin-inline-end:var(--idmc-space-2)]",
        "[&_input[type='checkbox']]:[accent-color:var(--idmc-color-primary-500)]",
      )}
    >
      <Markdown
        remarkPlugins={[remarkGfm, remarkSpacedBold]}
        urlTransform={customUrlTransform}
        components={components}
        skipHtml
      >
        {sanitizedText}
      </Markdown>
    </div>
  )
}
