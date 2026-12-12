import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import MobileApp from './MobileApp.jsx'
import ReportPage from './ReportPage.jsx'

const consultant = location.pathname.startsWith('/consultant')

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {location.pathname.startsWith('/report') ? <ReportPage /> : consultant ? <MobileApp /> : <App />}
  </StrictMode>,
)
