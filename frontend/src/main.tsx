import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter } from 'react-router';
// O da `react-router/dom` traz o `flushSync`, que as View Transitions do roteador pedem.
import { RouterProvider } from 'react-router/dom';

import './styles/fonts.css';
import './styles/tokens.css';
import './styles/global.css';
import './styles/viewTransitions.css';
import { createQueryClient } from './app/queryClient';
import { RootErrorBoundary } from './app/RouteError';
import { routes } from './app/routes';
import { installViewTransitions } from './app/viewTransitions';
import { installStandaloneMode } from './lib/standaloneMode';
import { applyTheme, readThemePreference } from './lib/theme';

const root = document.getElementById('root');
if (!root) throw new Error('Elemento #root não encontrado');

installStandaloneMode();
// O index.html já aplicou o data-theme; aqui também ajusta as metas de theme-color.
applyTheme(readThemePreference());
const queryClient = createQueryClient();
const router = createBrowserRouter(routes);
// Antes do RouterProvider: o tipo da troca vai para o <html> antes de a transição começar.
installViewTransitions(router);

createRoot(root).render(
  <StrictMode>
    <RootErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </RootErrorBoundary>
  </StrictMode>,
);
