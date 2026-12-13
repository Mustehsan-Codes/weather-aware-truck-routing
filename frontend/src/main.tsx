import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import App from './App.tsx'
import { ConfigErrorScreen } from './components/ConfigErrorScreen.tsx'
import { configResult } from './config.ts'
import { ApiClientContext } from './hooks/apiClientContext.ts'
import './index.css'
import { createApiClient } from './services/apiClient.ts'

const root = createRoot(document.getElementById('root') as HTMLElement)

if (configResult.ok) {
  const client = createApiClient({ baseUrl: configResult.config.apiBaseUrl })
  root.render(
    <StrictMode>
      <ApiClientContext value={client}>
        <App />
      </ApiClientContext>
    </StrictMode>,
  )
} else {
  root.render(<ConfigErrorScreen message={configResult.error} />)
}
