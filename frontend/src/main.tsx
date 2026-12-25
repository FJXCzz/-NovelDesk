import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { App } from './app/App'
import { DialogProvider } from './shared/components/Dialogs'
import './shared/styles/global.css'

const client = new QueryClient({ defaultOptions: {
  queries: { retry: false, refetchOnWindowFocus: false, staleTime: 30_000 },
} })

createRoot(document.getElementById('root')!).render(
  <StrictMode><QueryClientProvider client={client}><DialogProvider><App /></DialogProvider></QueryClientProvider></StrictMode>,
)
