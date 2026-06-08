import React from 'react'

type BadgeVariant = 'default' | 'blue' | 'cyan' | 'green' | 'amber' | 'red' | 'purple' | 'success' | 'danger'

interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant
  size?: 'sm' | 'md'
}

const STYLES: Record<BadgeVariant, React.CSSProperties> = {
  default: { background: 'rgba(71,85,105,0.3)',  color: '#94a3b8', borderColor: 'rgba(71,85,105,0.3)' },
  blue:    { background: 'rgba(59,130,246,0.12)', color: '#93c5fd', borderColor: 'rgba(59,130,246,0.25)' },
  cyan:    { background: 'rgba(6,182,212,0.12)',  color: '#67e8f9', borderColor: 'rgba(6,182,212,0.25)' },
  green:   { background: 'rgba(16,185,129,0.12)', color: '#6ee7b7', borderColor: 'rgba(16,185,129,0.25)' },
  amber:   { background: 'rgba(245,158,11,0.12)', color: '#fcd34d', borderColor: 'rgba(245,158,11,0.25)' },
  red:     { background: 'rgba(239,68,68,0.12)',  color: '#fca5a5', borderColor: 'rgba(239,68,68,0.25)' },
  purple:  { background: 'rgba(139,92,246,0.12)', color: '#c4b5fd', borderColor: 'rgba(139,92,246,0.25)' },
  success: { background: 'rgba(16,185,129,0.12)', color: '#6ee7b7', borderColor: 'rgba(16,185,129,0.25)' },
  danger:  { background: 'rgba(239,68,68,0.12)',  color: '#fca5a5', borderColor: 'rgba(239,68,68,0.25)' },
}

export default function Badge({ variant = 'default', size = 'md', children, style, ...props }: BadgeProps) {
  const vs = STYLES[variant]
  return (
    <span
      {...props}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 4,
        padding: size === 'sm' ? '1px 6px' : '2px 7px',
        borderRadius: 5,
        fontSize: size === 'sm' ? 10 : 11,
        fontWeight: 500,
        lineHeight: 1.6,
        border: '1px solid',
        whiteSpace: 'nowrap',
        ...vs,
        ...style,
      }}
    >
      {children}
    </span>
  )
}

