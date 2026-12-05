import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import { setToken } from './lib/api'
import './index.css'

// Pairing link: /#token=... The fragment is never sent to the server; drop it from history.
const pairing = new URLSearchParams(location.hash.slice(1)).get('token')
if (pairing) {
  history.replaceState(null, '', `${location.pathname}#/`)
  setToken(pairing)
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
