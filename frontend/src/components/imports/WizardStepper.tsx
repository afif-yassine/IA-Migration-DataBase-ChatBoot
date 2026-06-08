import { Check } from 'lucide-react'
import type { ImportSessionState } from '../../types/importWizard'
import { WIZARD_STEPS } from '../../types/importWizard'

const STATE_ORDER: ImportSessionState[] = [
  'DRAFT',
  'UPLOADED',
  'SCANNED',
  'MAPPED',
  'SUPPLIER_RESOLVED',
  'CATEGORIES_PROPOSED',
  'CATEGORIES_VALIDATED',
  'PRODUCTS_STAGED',
  'CONFLICTS_RESOLVED',
  'PRODUCTS_VALIDATED',
  'REPORT_GENERATED',
  'COMMITTED',
]

interface Props {
  state: ImportSessionState   // backend state (= furthest reached)
  viewState?: ImportSessionState  // currently displayed step (defaults to state)
  onSelect?: (state: ImportSessionState) => void
}

export default function WizardStepper({ state, viewState, onSelect }: Props) {
  const reachedIdx = STATE_ORDER.indexOf(state)
  const currentIdx = STATE_ORDER.indexOf(viewState ?? state)

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 4,
        flexWrap: 'wrap',
        padding: '12px 14px',
        background: 'var(--bg-surface)',
        border: '1px solid var(--border)',
        borderRadius: 10,
      }}
    >
      {WIZARD_STEPS.map((step, i) => {
        const stepIdx = STATE_ORDER.indexOf(step.key)
        const reached = reachedIdx >= stepIdx
        const active = currentIdx === stepIdx
        const clickable = !!onSelect && reached && !active
        return (
          <div key={step.key} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <button
              onClick={clickable ? () => onSelect!(step.key) : undefined}
              disabled={!clickable}
              title={
                clickable
                  ? `Revenir à l'étape ${step.label}`
                  : reached
                    ? `Étape courante : ${step.label}`
                    : `Étape verrouillée — non encore atteinte`
              }
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                padding: '5px 9px',
                borderRadius: 7,
                fontSize: 11.5,
                fontWeight: 500,
                background: active
                  ? 'rgba(59,130,246,0.14)'
                  : reached
                    ? 'rgba(16,185,129,0.10)'
                    : 'transparent',
                color: active
                  ? '#93c5fd'
                  : reached
                    ? '#6ee7b7'
                    : 'var(--text-muted)',
                border: '1px solid',
                borderColor: active
                  ? 'rgba(59,130,246,0.30)'
                  : reached
                    ? 'rgba(16,185,129,0.25)'
                    : 'transparent',
                cursor: clickable ? 'pointer' : 'default',
                font: 'inherit',
              }}
            >
              {reached && !active ? (
                <Check size={11} />
              ) : (
                <span
                  style={{
                    width: 16,
                    height: 16,
                    borderRadius: '50%',
                    border: '1px solid currentColor',
                    fontSize: 10,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {i + 1}
                </span>
              )}
              {step.label}
            </button>
            {i < WIZARD_STEPS.length - 1 && (
              <span style={{ width: 8, height: 1, background: 'var(--border)' }} />
            )}
          </div>
        )
      })}
    </div>
  )
}
