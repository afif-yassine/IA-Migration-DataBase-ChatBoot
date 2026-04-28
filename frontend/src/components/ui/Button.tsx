import React from 'react'
import { cn } from '../../lib/utils'

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline'
  size?: 'xs' | 'sm' | 'md' | 'lg'
  loading?: boolean
  icon?: React.ReactNode
}

const VARIANTS: Record<string, React.CSSProperties> = {
  primary: {
    background: 'linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)',
    color: '#fff',
    border: '1px solid rgba(37,99,235,0.6)',
    boxShadow: '0 1px 3px rgba(37,99,235,0.3), inset 0 1px 0 rgba(255,255,255,0.08)',
  },
  secondary: {
    background: 'var(--bg-elevated)',
    color: 'var(--text-primary)',
    border: '1px solid var(--border-strong)',
  },
  ghost: {
    background: 'transparent',
    color: 'var(--text-secondary)',
    border: '1px solid transparent',
  },
  danger: {
    background: 'rgba(239,68,68,0.15)',
    color: '#f87171',
    border: '1px solid rgba(239,68,68,0.3)',
  },
  outline: {
    background: 'transparent',
    color: 'var(--text-primary)',
    border: '1px solid var(--border-strong)',
  },
}

const SIZES: Record<string, React.CSSProperties> = {
  xs: { fontSize: 11, padding: '3px 8px',  borderRadius: 5, gap: 4 },
  sm: { fontSize: 12, padding: '5px 10px', borderRadius: 7, gap: 5 },
  md: { fontSize: 13, padding: '7px 14px', borderRadius: 8, gap: 6 },
  lg: { fontSize: 14, padding: '9px 18px', borderRadius: 9, gap: 7 },
}

export default function Button({
  variant = 'primary',
  size = 'sm',
  loading = false,
  icon,
  children,
  className,
  disabled,
  style,
  ...props
}: ButtonProps) {
  const varStyle = VARIANTS[variant]
  const sizeStyle = SIZES[size]

  return (
    <button
      {...props}
      disabled={disabled || loading}
      className={cn('inline-flex items-center justify-center font-medium select-none', className)}
      style={{
        ...varStyle,
        ...sizeStyle,
        fontWeight: 500,
        cursor: disabled || loading ? 'not-allowed' : 'pointer',
        opacity: disabled || loading ? 0.5 : 1,
        transition: 'background var(--transition-fast), box-shadow var(--transition-fast), opacity var(--transition-fast)',
        whiteSpace: 'nowrap',
        letterSpacing: '-0.01em',
        display: 'inline-flex',
        alignItems: 'center',
        gap: sizeStyle.gap as number,
        ...style,
      }}
      onMouseEnter={(e) => {
        if (disabled || loading) return
        const el = e.currentTarget
        if (variant === 'primary') el.style.boxShadow = '0 2px 8px rgba(37,99,235,0.4), inset 0 1px 0 rgba(255,255,255,0.12)'
        if (variant === 'secondary') el.style.background = 'var(--bg-hover)'
        if (variant === 'ghost') el.style.background = 'var(--bg-elevated)'
        if (variant === 'outline') el.style.background = 'var(--bg-elevated)'
      }}
      onMouseLeave={(e) => {
        if (disabled || loading) return
        const el = e.currentTarget
        Object.assign(el.style, varStyle)
      }}
    >
      {loading ? (
        <span style={{ width: 13, height: 13, border: '2px solid currentColor', borderTopColor: 'transparent', borderRadius: '50%', display: 'inline-block', animation: 'spin 0.7s linear infinite', flexShrink: 0 }} />
      ) : icon ? (
        <span style={{ display: 'flex', flexShrink: 0 }}>{icon}</span>
      ) : null}
      {children}
    </button>
  )
}
