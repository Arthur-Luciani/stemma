import type { RouteObject } from 'react-router';

import { AboutPage } from '../features/about/AboutPage';
import { AddPage } from '../features/add/AddPage';
import { BudgetPage } from '../features/cloud/BudgetPage';
import { CloudLayout, CloudPage } from '../features/cloud/CloudPage';
import { RestorePage } from '../features/cloud/RestorePage';
import { LibraryPage } from '../features/library/LibraryPage';
import { PracticeArea } from '../features/practice/PracticeArea';
import { PracticeHistoryPage } from '../features/practice/PracticeHistoryPage';
import { PracticeListPage } from '../features/practice/PracticeListPage';
import { PracticeResultPage } from '../features/practice/PracticeResultPage';
import { PracticeTrainingPage } from '../features/practice/PracticeTrainingPage';
import { PracticeRudimentPage } from '../features/practice/PracticeRudimentPage';
import { SheetsPage } from '../features/sections/SheetsPage';
import { SessionPage } from '../features/session/SessionPage';
import { AppLayout } from './AppLayout';
import { LegacyLibraryRedirect } from './LegacyLibraryRedirect';
import { LegacyMixRedirect } from './LegacyMixRedirect';
import { NotFound, RouteError } from './RouteError';

/** Página técnica do AudioEngine (F4a): só existe em dev e fica fora do bundle de produção. */
const devRoutes: RouteObject[] = import.meta.env.DEV
  ? [
      {
        path: 'dev/engine',
        lazy: () =>
          import('../features/devEngine/DevEnginePage').then((m) => ({
            Component: m.DevEnginePage,
          })),
      },
    ]
  : [];

/**
 * `handle` das rotas: `fullscreen` esconde as abas e a linha de pé no celular (a música, o Sobre); `home` marca
 * a Biblioteca, onde fica o Adicionar do celular (ADR 0020).
 */
export interface RouteHandle {
  fullscreen?: boolean;
  home?: boolean;
  /** No PC, a tela abre em painel sobre a Biblioteca (o Adicionar, #115; a nuvem, #190). */
  overLibrary?: boolean;
}

/** Toda tela tem URL. `:id` é sempre o UUID; o `ST-###` só é exibido. */
export const routes: RouteObject[] = [
  {
    element: <AppLayout />,
    errorElement: <RouteError />,
    children: [
      {
        errorElement: <RouteError />,
        children: [
          { index: true, element: <LibraryPage />, handle: { home: true } },
          // No PC, o Adicionar é um painel sobre a Biblioteca (#115); no celular, tela própria.
          { path: 'add', element: <AddPage />, handle: { overLibrary: true } },
          // Sobre o Stemma (#83): tela cheia no celular; no PC vira o diálogo `?sobre=1`.
          { path: 'sobre', element: <AboutPage />, handle: { fullscreen: true } },
          // Armazenamento na nuvem (ADR 0030): sai do Sobre; tela cheia no celular e, no PC,
          // painel sobre a Biblioteca (o diálogo do Sobre, #190). O limite de espaço (#175) e a
          // restauração (#176) têm URL própria: o back do Android volta para /nuvem.
          {
            path: 'nuvem',
            element: <CloudLayout />,
            handle: { fullscreen: true, overLibrary: true },
            children: [
              { index: true, element: <CloudPage /> },
              { path: 'orcamento', element: <BudgetPage /> },
              // Restaurar a biblioteca da nuvem num PC novo (#176): o andamento tem URL própria.
              { path: 'restaurar', element: <RestorePage /> },
            ],
          },
          // As outras duas seções (ADR 0038): cada aba tem a sua raiz; as subtelas da Prática
          // entram sob /pratica/….
          { path: 'partituras', element: <SheetsPage /> },
          // A Prática inteira sob uma rota só: é ela que diz quando a pessoa entrou ou saiu (#332).
          {
            path: 'pratica',
            element: <PracticeArea />,
            children: [
              // A lista dos rudimentos e a tela de praticar um (#292); os Ajustes são `?ajustes=1`.
              { index: true, element: <PracticeListPage /> },
              { path: ':n', element: <PracticeRudimentPage /> },
              // O resultado de uma tentativa guardada (#296); a aba aberta é `?aba=`.
              { path: ':n/tentativas/:id', element: <PracticeResultPage /> },
              // O histórico de um rudimento e o Seu treino (#297); a aba aberta é `?aba=`.
              { path: ':n/historico', element: <PracticeHistoryPage /> },
              { path: 'treino', element: <PracticeTrainingPage /> },
            ],
          },
          { path: 'sessions', element: <LegacyLibraryRedirect /> },
          // A tela da música (#92): processando, falhou, rascunho ou o mixer, na mesma URL.
          { path: 'sessions/:id', element: <SessionPage />, handle: { fullscreen: true } },
          { path: 'sessions/:id/mix', element: <LegacyMixRedirect /> },
          ...devRoutes,
          { path: '*', element: <NotFound /> },
        ],
      },
    ],
  },
];
