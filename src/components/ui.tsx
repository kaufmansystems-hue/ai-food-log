import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { ArrowLeftIcon, ChevronRightIcon } from './icons.tsx'

/** Shared look for every text field: soft gray, fully rounded, no outline. */
export const inputClass = 'w-full rounded-control bg-soft px-4 py-3 text-base text-ink placeholder:text-muted'

export const labelClass = 'block text-xs font-medium text-muted'

const VARIANTS = {
  primary: 'bg-brand text-on-brand active:bg-brand-strong',
  soft: 'bg-soft text-ink',
  outline: 'bg-accent-soft text-blue-ink',
  danger: 'bg-danger text-on-danger',
  dangerOutline: 'bg-danger-soft text-pink-ink',
} as const

const SIZES = {
  lg: 'h-control w-full px-5 text-base',
  md: 'h-11 px-4 text-sm',
  sm: 'h-11 px-4 text-sm',
} as const

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: keyof typeof VARIANTS
  size?: keyof typeof SIZES
}

export function Button({ variant = 'primary', size = 'lg', className = '', type = 'button', ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-2 rounded-full font-medium transition-colors disabled:opacity-40 ${VARIANTS[variant]} ${SIZES[size]} ${className}`}
      {...rest}
    />
  )
}

/**
 * A screen's one main button, 72px tall. On the phone it stays put above the tabs, however far the page scrolls;
 * on a computer it sits in the page. `docked` is for screens without tabs.
 */
export function BigButton({ danger = false, className = '', children, type = 'button', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { danger?: boolean }) {
  return (
    <button
      type={type}
      className={`big-button flex w-full items-center justify-center gap-2.5 rounded-full text-xl font-medium disabled:opacity-40 ${danger ? 'bg-danger text-on-danger' : 'bg-brand text-on-brand active:bg-brand-strong'} ${className}`}
      {...rest}
    >
      {children}
    </button>
  )
}

export function MainAction({ children }: { children: ReactNode }) {
  return (
    <div className="fixed inset-x-0 z-30 mx-auto bg-(--g-bg) px-page py-3 md:max-w-app desk:static desk:mx-0 desk:max-w-sm! desk:pt-4" style={{ bottom: 'calc(var(--spacing-nav) + env(safe-area-inset-bottom))' }}>
      {children}
    </div>
  )
}

/** The dimmed page behind a full phone screen when it is a centered window on a computer. */
export const DeskScrim = ({ className }: { className: string }) => <div className={`fixed inset-0 hidden bg-scrim desk:block ${className}`} />

/** How a full phone screen becomes a centered window on a computer. */
export const deskWindow = 'desk:my-auto desk:h-fit desk:max-h-[85vh] desk:w-[34rem] desk:max-w-none! desk:rounded-card desk:px-6 desk:pb-6! desk:shadow-toast'

export function Card({ className = '', children }: { className?: string; children: ReactNode }) {
  return <section className={`on-card rounded-card bg-card ${className}`}>{children}</section>
}

/** The top of a screen: a tab's big title, or a smaller one with a back arrow for anything opened on top. */
export function ScreenHeader({ title, subtitle, right, onBack }: { title: string; subtitle?: ReactNode; right?: ReactNode; onBack?: () => void }) {
  return (
    <header className={`flex min-h-16 items-center gap-1 pr-page ${onBack ? 'pl-1' : 'pl-page'} short:min-h-13 desk:sticky desk:top-0 desk:z-20 desk:bg-page desk:pl-page`}>
      {onBack && <BackButton onClick={onBack} />}
      <div className="min-w-0 flex-1 py-2">
        <h1 className={`truncate font-medium ${onBack ? 'text-screen' : 'text-hero'}`}>{title}</h1>
        {typeof subtitle === 'string' ? <p className="text-sm text-muted">{subtitle}</p> : subtitle}
      </div>
      {right}
    </header>
  )
}

/** The top of a full screen over the app: a back arrow and its name, staying put while it scrolls. */
export function TopBar({ title, onBack, backLabel, note, right }: { title: string; onBack: () => void; backLabel?: string; note?: string; right?: ReactNode }) {
  return (
    <header className="sticky top-0 z-10 flex min-h-16 items-center gap-1 bg-page pr-page pl-1 short:min-h-13">
      <BackButton onClick={onBack} label={backLabel} />
      <div className="min-w-0 flex-1 py-2">
        {note && <p className="text-xs text-muted">{note}</p>}
        <h1 className="truncate text-screen font-medium">{title}</h1>
      </div>
      {right}
    </header>
  )
}

export function BackButton({ onClick, label = 'Back' }: { onClick: () => void; label?: string }) {
  return (
    <button onClick={onClick} aria-label={label} className="flex size-12 shrink-0 items-center justify-center rounded-full text-ink">
      <ArrowLeftIcon />
    </button>
  )
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-2 flex min-h-8 items-center justify-between gap-3">
      <h2 className="text-sm font-strong">{children}</h2>
      {action}
    </div>
  )
}

export type Tone = 'blue' | 'green' | 'yellow' | 'pink' | 'purple' | 'teal'
export const TONES: Record<Tone, string> = {
  blue: 'bg-blue text-blue-ink',
  green: 'bg-green text-green-ink',
  yellow: 'bg-yellow text-yellow-ink',
  pink: 'bg-pink text-pink-ink',
  purple: 'bg-purple text-purple-ink',
  teal: 'bg-teal text-teal-ink',
}

/** A 44px round picture in a soft color. */
export function Round({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={`flex size-11 shrink-0 items-center justify-center rounded-full ${TONES[tone]}`}>{children}</span>
}

/** A list row that opens something: a round picture, the name, one line under it, and an arrow. */
export function ActionRow({ icon, title, detail, onClick, tone = 'blue' }: { icon: ReactNode; title: string; detail: string; onClick: () => void; tone?: Tone }) {
  return (
    <li>
      <button onClick={onClick} className="flex min-h-16 w-full items-center gap-3 py-2 text-left">
        <Round tone={tone}>{icon}</Round>
        <span className="min-w-0 flex-1">
          <span className="block text-name font-medium">{title}</span>
          <span className="block text-sm text-muted">{detail}</span>
        </span>
        <ChevronRightIcon className="size-6 shrink-0 text-muted" />
      </button>
    </li>
  )
}

/** Small text button in the main blue ("More", "See all"). */
export function LinkButton({ className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className={`text-sm font-medium text-accent ${className}`} {...rest} />
}

/** The look of a choice in a row of rounded choices: blue when it's the one picked. */
export const pillClass = (on: boolean): string => `h-11 shrink-0 rounded-full px-4.5 text-sm font-medium whitespace-nowrap ${on ? 'bg-accent-soft text-blue-ink' : 'bg-soft text-ink'}`
