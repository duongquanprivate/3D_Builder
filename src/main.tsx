import { createRoot } from 'react-dom/client'
import App from './App'
import './styles.css'
import { startSliders } from './sliders'
import { startTheme } from './theme'
import { startExtensions } from './extensions/store'
startTheme()
startExtensions()
startSliders()
createRoot(document.getElementById('root')!).render(<App />)
