import { StrictMode } from 'react'
import { createRoot, hydrateRoot } from 'react-dom/client'
import './index.css'
import { I18nProvider } from './i18n'
import { ThemeProvider } from './theme'
import RootPage from './RootPage'

const container = document.getElementById('root')!
const tree = (
  <StrictMode>
    <ThemeProvider>
      <I18nProvider>
        <RootPage />
      </I18nProvider>
    </ThemeProvider>
  </StrictMode>
)

if (container.hasChildNodes()) {
  hydrateRoot(container, tree)
} else {
  createRoot(container).render(tree)
}
