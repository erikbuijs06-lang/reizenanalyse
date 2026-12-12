import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/fraunces'
import './index.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// Installeerbaar als app (ook op je telefoon) en werkt zonder internet. Alleen in de gebouwde versie,
// zodat tijdens het ontwikkelen niets uit een oude cache komt.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  addEventListener('load', () => { navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js?v=${encodeURIComponent(__APP_VERSION__)}`, { updateViaCache: 'none' }).catch(() => {}) })
}
