import { QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import type { ReactNode } from 'react';

import { makeSession, solidCover, solidPanel } from '../../test/fixtures';
import { testQueryClient } from '../../test/render';
import { apiError, server } from '../../test/server';
import { APP_ARTWORK, useMediaArtwork } from './hooks';

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={testQueryClient()}>{children}</QueryClientProvider>;
}

/** Canvas falso: o PNG diz o tamanho da grade e a cor do 1º LED desenhado. */
function fakeCanvas() {
  const fills: string[] = [];
  const context = {
    fillStyle: '',
    fillRect() {
      fills.push(context.fillStyle);
    },
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    context as unknown as CanvasRenderingContext2D,
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(
    () => `data:image/png;base64,${fills[2] ?? ''}`,
  );
}

describe('useMediaArtwork (#195)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sem capa, o ícone do app', () => {
    fakeCanvas();
    const { result } = renderHook(() => useMediaArtwork(makeSession({ cover: null })), { wrapper });
    expect(result.current).toEqual(APP_ARTWORK);
  });

  it('com capa, a capa grande em LED (o painel do cover.json) em 512px', async () => {
    fakeCanvas();
    server.use(
      http.get('*/api/sessions/:id/cover.json', () => HttpResponse.json(solidPanel(0, 0, 0))),
    );
    const session = makeSession({ cover: solidCover(200, 60, 40) });
    const { result } = renderHook(() => useMediaArtwork(session), { wrapper });
    // Enquanto o painel chega, o ícone do app; depois, o painel (preto = LED apagado).
    expect(result.current).toEqual(APP_ARTWORK);
    await waitFor(() => {
      expect(result.current).toEqual({
        src: 'data:image/png;base64,rgb(34,32,27)',
        sizes: '512x512',
        type: 'image/png',
      });
    });
  });

  it('sem o painel, o ícone 16×16 da sessão', async () => {
    fakeCanvas();
    server.use(
      http.get('*/api/sessions/:id/cover.json', () => apiError(404, 'cover_not_found', '')),
    );
    const session = makeSession({ cover: solidCover(0, 0, 0) });
    const { result } = renderHook(() => useMediaArtwork(session), { wrapper });
    await waitFor(() => {
      expect(result.current.src).toBe('data:image/png;base64,rgb(34,32,27)');
    });
  });

  it('sem canvas, o ícone do app', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    server.use(
      http.get('*/api/sessions/:id/cover.json', () => HttpResponse.json(solidPanel(1, 2, 3))),
    );
    const { result } = renderHook(
      () => useMediaArtwork(makeSession({ cover: solidCover(1, 2, 3) })),
      { wrapper },
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(result.current).toEqual(APP_ARTWORK);
  });
});
