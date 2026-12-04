import { useState } from 'react'
import { downloadBackup, lastBackupAt, lastImportAt } from '../lib/backup'

/** Een rustige herinnering als er nieuwe gegevens zijn sinds de laatste back-up (of als er nog nooit een was). */
export function BackupReminder({ hasData, dataVersion }: { hasData: boolean; dataVersion: number }) {
  const [hidden, setHidden] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [now] = useState(() => Date.now())
  const last = lastBackupAt()
  const imported = lastImportAt()
  const stale = !last || (imported !== undefined && imported > last) || now - last > 30 * 86400000
  if (!hasData || !stale || hidden === dataVersion) return null
  return (
    <div className="banner" role="note">
      <span>💾 {last ? 'Je hebt nieuwe gegevens sinds je laatste back-up.' : 'Je hebt nog geen back-up.'} Je gegevens staan alleen in deze browser: met een back-up raak je ze nooit kwijt.</span>
      <span className="import-actions">
        <button disabled={busy} onClick={async () => { setBusy(true); try { await downloadBackup(true) } finally { setBusy(false); setHidden(dataVersion) } }}>
          {busy ? 'Bezig…' : 'Nu back-up maken'}
        </button>
        <button className="link" onClick={() => setHidden(dataVersion)}>Later</button>
      </span>
    </div>
  )
}
