export default function LoadingState({ message = 'Chargement…' }: { message?: string }) {
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '80px 24px',
        gap: 16,
      }}
    >
      {/* Ring */}
      <div style={{ position: 'relative', width: 36, height: 36 }}>
        <div style={{
          position: 'absolute', inset: 0,
          border: '2px solid rgba(59,130,246,0.15)',
          borderRadius: '50%',
        }} />
        <div style={{
          position: 'absolute', inset: 0,
          border: '2px solid transparent',
          borderTopColor: '#3b82f6',
          borderRadius: '50%',
          animation: 'spin 0.7s linear infinite',
        }} />
      </div>
      <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>{message}</p>
    </div>
  )
}
