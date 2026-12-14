import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { App } from './App'
import { DialogProvider } from './Dialogs'
import './styles.css'

const client = new QueryClient({ defaultOptions: {
  queries: { retry: false, refetchOnWindowFocus: false, staleTime: 30_000 },
} })

createRoot(document.getElementById('root')!).render(
  <StrictMode><QueryClientProvider client={client}><DialogProvider><App /></DialogProvider></QueryClientProvider></StrictMode>,
)
