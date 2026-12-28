import { createRoot } from 'react-dom/client'
import App from './App'
import './styles.css'
import { startSliders } from './sliders'

startSliders()

createRoot(document.getElementById('root')!).render(<App />)
