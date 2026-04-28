import React from 'react'
import { cn } from '../../lib/utils'

/* ── Base Card ─────────────────────────────────────────────────────── */
interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  padded?: boolean
  hover?: boolean
}

export function Card({ className, padded = true, hover = false, children, ...props }: CardProps) {
  return (
    <div
      {...props}
      className={cn(
        'rounded-xl border',
        'transition-shadow duration-200',
        padded && 'p-5',
        hover && 'hover:shadow-[var(--shadow-md)] cursor-pointer',
        className
      )}
      style={{
        background: 'var(--bg-surface)',
        borderColor: 'var(--border)',
        boxShadow: 'var(--shadow-xs)',
        ...(props.style),
      }}
    >
      {children}
    </div>
  )
}

/* ── Section heading used inside cards ────────────────────────────── */
interface CardHeaderProps {
  title: string
  icon?: React.ReactNode
  action?: React.ReactNode
}
export function CardHeader({ title, icon, action }: CardHeaderProps) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        {icon && (
          <span style={{ color: 'var(--accent-light)', display: 'flex' }}>{icon}</span>
        )}
        <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', letterSpacing: '-0.01em' }}>
          {title}
        </span>
      </div>
      {action}
    </div>
  )
}

/* ── Page-level section header ─────────────────────────────────────── */
interface PageHeaderProps {
  title: string
  description?: string
  action?: React.ReactNode
}
export function PageHeader({ title, description, action }: PageHeaderProps) {
  return (
    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, marginBottom: 24 }}>
      <div>
        <h2 style={{ fontSize: 20, fontWeight: 700, color: 'var(--text-primary)', letterSpacing: '-0.03em', lineHeight: 1.2 }}>
          {title}
        </h2>
        {description && (
          <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 4 }}>{description}</p>
        )}
      </div>
      {action}
    </div>
  )
}

/* ── Stat Card ─────────────────────────────────────────────────────── */
interface StatCardProps {
  label: string
  value: string | number
  icon: React.ReactNode
  sub?: string
  trend?: { value: string; up: boolean }
  accent?: 'blue' | 'cyan' | 'green' | 'amber' | 'purple'
}

const ACCENT_STYLES = {
  blue:   { bg: 'rgba(59,130,246,0.10)', color: '#60a5fa', border: 'rgba(59,130,246,0.20)', glow: 'rgba(59,130,246,0.15)' },
  cyan:   { bg: 'rgba(6,182,212,0.10)',  color: '#22d3ee', border: 'rgba(6,182,212,0.20)',  glow: 'rgba(6,182,212,0.12)' },
  green:  { bg: 'rgba(16,185,129,0.10)', color: '#34d399', border: 'rgba(16,185,129,0.20)', glow: 'rgba(16,185,129,0.12)' },
  amber:  { bg: 'rgba(245,158,11,0.10)', color: '#fbbf24', border: 'rgba(245,158,11,0.20)', glow: 'rgba(245,158,11,0.12)' },
  purple: { bg: 'rgba(139,92,246,0.10)', color: '#a78bfa', border: 'rgba(139,92,246,0.20)', glow: 'rgba(139,92,246,0.12)' },
}

export function StatCard({ label, value, icon, sub, trend, accent = 'blue' }: StatCardProps) {
  const a = ACCENT_STYLES[accent]
  return (
    <div
      style={{
        background: 'var(--bg-surface)',
        border: '1px solid var(--border)',
        borderRadius: 12,
        padding: '20px 22px',
        boxShadow: 'var(--shadow-xs)',
        display: 'flex',
        flexDirection: 'column',
        gap: 14,
        transition: 'box-shadow var(--transition-base)',
        position: 'relative',
        overflow: 'hidden',
      }}
      onMouseEnter={(e) => { e.currentTarget.style.boxShadow = 'var(--shadow-md)' }}
      onMouseLeave={(e) => { e.currentTarget.style.boxShadow = 'var(--shadow-xs)' }}
    >
      {/* Subtle top-left glow */}
      <div style={{
        position: 'absolute', top: 0, left: 0, width: 120, height: 60,
        background: `radial-gradient(ellipse at top left, ${a.glow} 0%, transparent 70%)`,
        pointerEvents: 'none',
      }} />

      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
        <div>
          <p style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 10 }}>
            {label}
          </p>
          <p style={{ fontSize: 28, fontWeight: 700, color: 'var(--text-primary)', letterSpacing: '-0.04em', lineHeight: 1, fontVariantNumeric: 'tabular-nums' }}>
            {value}
          </p>
          {sub && (
            <p style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 6 }}>{sub}</p>
          )}
          {trend && (
            <p style={{ fontSize: 11.5, color: trend.up ? 'var(--success)' : 'var(--danger)', marginTop: 5, display: 'flex', alignItems: 'center', gap: 3 }}>
              {trend.up ? '↑' : '↓'} {trend.value}
            </p>
          )}
        </div>

        {/* Icon badge */}
        <div style={{
          width: 40,
          height: 40,
          borderRadius: 10,
          background: a.bg,
          border: `1px solid ${a.border}`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: a.color,
          flexShrink: 0,
        }}>
          {icon}
        </div>
      </div>
    </div>
  )
}

export default Card
