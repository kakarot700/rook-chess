import { createRoot } from 'react-dom/client'
import '@fontsource-variable/dm-sans'
import '@fontsource-variable/lora'
import './styles.css'
import './app/phone.css'
import { App } from './app/App'
import { registerServiceWorker } from './app/pwa'

createRoot(document.getElementById('root')!).render(<App />)
registerServiceWorker()
