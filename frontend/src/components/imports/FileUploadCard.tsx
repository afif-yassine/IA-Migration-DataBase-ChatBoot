import { useRef, useState } from 'react'
import { UploadCloud, FileSpreadsheet } from 'lucide-react'
import Button from '../ui/Button'
import { uploadImportFile } from '../../api/importWizard'
import type { ImportSession, SupplierMatch } from '../../types/importWizard'

interface Props {
  session: ImportSession
  onUploaded: (session: ImportSession, match: SupplierMatch | null) => void
}

const ACCEPT = '.xlsx,.xls,.xlsm'

export default function FileUploadCard({ session, onUploaded }: Props) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragOver, setDragOver] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleFile = async (file: File) => {
    try {
      setError(null)
      setUploading(true)
      const res = await uploadImportFile(session.id, file)
      onUploaded(res.session, res.supplier_match)
    } catch (e: any) {
      setError(e.message)
    } finally {
      setUploading(false)
    }
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault()
        setDragOver(true)
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setDragOver(false)
        const f = e.dataTransfer.files?.[0]
        if (f) handleFile(f)
      }}
      onClick={() => inputRef.current?.click()}
      style={{
        cursor: 'pointer',
        border: `2px dashed ${dragOver ? 'rgba(59,130,246,0.6)' : 'var(--border-strong)'}`,
        background: dragOver ? 'rgba(59,130,246,0.06)' : 'var(--bg-surface)',
        borderRadius: 12,
        padding: '48px 24px',
        textAlign: 'center',
        transition: 'all 150ms ease',
      }}
    >
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) handleFile(f)
          e.target.value = ''
        }}
      />

      <div
        style={{
          width: 56,
          height: 56,
          borderRadius: 14,
          background: 'var(--bg-elevated)',
          border: '1px solid var(--border)',
          margin: '0 auto 14px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'var(--accent-light)',
        }}
      >
        {session.file ? <FileSpreadsheet size={26} /> : <UploadCloud size={26} />}
      </div>

      <p style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 4 }}>
        {session.file
          ? session.file.original_name
          : 'Glissez un fichier Excel fournisseur ou cliquez pour parcourir'}
      </p>
      <p style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 14 }}>
        Formats acceptés : .xlsx, .xls, .xlsm — taille max 50 MB
      </p>

      <Button
        variant="primary"
        size="md"
        loading={uploading}
        icon={<UploadCloud size={14} />}
        onClick={(e) => {
          e.stopPropagation()
          inputRef.current?.click()
        }}
      >
        {session.file ? 'Remplacer le fichier' : 'Choisir un fichier'}
      </Button>

      {error && (
        <p style={{ marginTop: 14, fontSize: 12, color: 'var(--danger)' }}>{error}</p>
      )}
    </div>
  )
}
