import App from './App'
import ReadmePage from './pages/ReadmePage'

export default function RootPage() {
  const path = typeof window === 'undefined' ? '/' : window.location.pathname
  return path.replace(/\/+$/, '') === '/readme' ? <ReadmePage /> : <App />
}
