import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import './styles.css'

async function start() {
  // The Windows app (vite build --mode desktop) adds the offline engine; the website has none of it.
  if (import.meta.env.MODE === 'desktop') await (await import('./mobile/boot.js')).boot()
  createRoot(document.getElementById('root')).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  )
}
start()
