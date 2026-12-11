import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App.jsx'
import DeviceFrame from './components/DeviceFrame.jsx'
import SaveGate from './components/SaveGate.jsx'
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css'
import '@fontsource/barlow-condensed/600.css'
import '@fontsource/barlow-condensed/700.css'
import '@fontsource/barlow-condensed/800.css'
import './styles.css'

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '') || '/'}>
      <SaveGate>
        <DeviceFrame>
          <App />
        </DeviceFrame>
      </SaveGate>
    </BrowserRouter>
  </React.StrictMode>,
)
