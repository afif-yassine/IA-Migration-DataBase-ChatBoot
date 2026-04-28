import React from 'react'
import { cn } from '../../lib/utils'

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string
  error?: string
  icon?: React.ReactNode
  suffix?: React.ReactNode
}

export default function Input({ label, error, icon, suffix, className, id, ...props }: InputProps) {
  const inputId = id || label?.toLowerCase().replace(/\s+/g, '-')
  return (
    <div className="flex flex-col gap-1.5">
      {label && (
        <label htmlFor={inputId} className="text-xs font-medium text-[var(--text-subtle)] uppercase tracking-wide">
          {label}
        </label>
      )}
      <div className="relative flex items-center">
        {icon && (
          <span className="absolute left-3 text-[var(--text-muted)] pointer-events-none">{icon}</span>
        )}
        <input
          id={inputId}
          {...props}
          className={cn(
            'w-full bg-[var(--bg-elevated)] border border-[var(--border)] rounded-lg',
            'text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]',
            'py-2 px-3 transition-all duration-150',
            'focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/30',
            icon && 'pl-9',
            suffix && 'pr-9',
            error && 'border-red-500 focus:border-red-500 focus:ring-red-500/20',
            className
          )}
        />
        {suffix && (
          <span className="absolute right-3 text-[var(--text-muted)] pointer-events-none">{suffix}</span>
        )}
      </div>
      {error && <p className="text-xs text-red-400">{error}</p>}
    </div>
  )
}
