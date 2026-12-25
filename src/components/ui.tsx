import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { ChevronRightIcon } from './icons.tsx'

/** Shared look for every text field. */
export const inputClass =
  'w-full rounded-control border border-line bg-card px-3.5 py-3 text-base text-ink outline-none placeholder:text-muted focus:border-accent'

export const labelClass = 'block text-xs font-medium text-muted'

const VARIANTS = {
  primary: 'bg-brand text-card active:bg-brand-strong',
  soft: 'border border-edge bg-card text-ink',
  outline: 'border border-edge bg-card text-ink',
  danger: 'bg-danger text-card',
  dangerOutline: 'border border-danger text-danger',
} as const

const SIZES = {
  lg: 'h-control w-full px-4 text-base',
  md: 'h-10 px-4 text-sm',
  sm: 'h-8 px-3 text-xs',
} as const

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: keyof typeof VARIANTS
  size?: keyof typeof SIZES
}

export function Button({ variant = 'primary', size = 'lg', className = '', type = 'button', ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-1.5 rounded-control font-bold transition-colors disabled:opacity-40 ${VARIANTS[variant]} ${SIZES[size]} ${className}`}
      {...rest}
    />
  )
}

/** The dimmed page behind a full phone screen when it is a centered window on a computer. */
export const DeskScrim = ({ className }: { className: string }) => <div className={`fixed inset-0 hidden bg-scrim desk:block ${className}`} />

/** How a full phone screen becomes a centered window on a computer. */
export const deskWindow = 'desk:my-auto desk:h-fit desk:max-h-[85vh] desk:w-[34rem] desk:max-w-none! desk:rounded-card desk:px-6 desk:pb-6! desk:shadow-toast'

export function Card({ className = '', children }: { className?: string; children: ReactNode }) {
  return <section className={`rounded-card border border-line bg-card shadow-card ${className}`}>{children}</section>
}

/** Big page title with a small gray line above it, as on every main screen. */
export function ScreenHeader({
  eyebrow,
  title,
  subtitle,
  right,
}: {
  eyebrow?: string
  title: string
  subtitle?: ReactNode
  right?: ReactNode
}) {
  return (
    <header className="flex items-start justify-between gap-3 px-page pt-6 desk:sticky desk:top-0 desk:z-20 desk:min-h-15 desk:items-center desk:border-b desk:border-line desk:bg-card desk:py-2.5">
      <div className="min-w-0 desk:flex desk:items-baseline desk:gap-3">
        {eyebrow && <p className="text-eyebrow font-bold uppercase tracking-wider text-muted desk:hidden">{eyebrow}</p>}
        <h1 className="text-hero font-extrabold tracking-tight desk:text-[1.1875rem] desk:leading-7 desk:font-semibold">{title}</h1>
        {typeof subtitle === 'string' ? <p className="mt-0.5 text-sm text-muted desk:mt-0">{subtitle}</p> : subtitle}
      </div>
      {right}
    </header>
  )
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between">
      <h2 className="text-title font-extrabold tracking-tight">{children}</h2>
      {action}
    </div>
  )
}

/** A list row that opens something: icon, title, small detail, arrow. */
export function ActionRow({ icon, title, detail, onClick }: { icon: ReactNode; title: string; detail: string; onClick: () => void }) {
  return (
    <li>
      <button onClick={onClick} className="flex w-full items-center gap-3 py-3 text-left">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-control border border-edge bg-card text-ink">{icon}</span>
        <span className="min-w-0 flex-1">
          <span className="block font-bold">{title}</span>
          <span className="block text-xs text-muted">{detail}</span>
        </span>
        <ChevronRightIcon className="size-4 shrink-0 text-muted" />
      </button>
    </li>
  )
}

/** Small brand-colored text button ("More", "See all"). */
export function LinkButton({ className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className={`text-sm font-bold text-accent ${className}`} {...rest} />
}
