import { act, fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';

import { player } from '../../audio/player';
import { makeSession, sessionList, solidCover } from '../../test/fixtures';
import { setReducedMotion } from '../../test/media';
import { renderApp, renderWithProviders } from '../../test/render';
import { apiError, server } from '../../test/server';
import { door, shouldOpen } from './door';
import { DoorLayer } from './DoorLayer';
import { PANEL_WAIT_MS } from './useDoorLink';
import { cropOf, placeOn, stageFor } from './stage';

const ready = makeSession({ title: 'Moanin’', artist: 'Art Blakey', cover: solidCover(9, 9, 9) });

afterEach(() => {
  act(() => {
    door.close();
  });
  vi.restoreAllMocks();
});

describe('quando a porta abre', () => {
  it('só para a música pronta que não está no player e sem "reduzir movimento"', () => {
    expect(shouldOpen(ready)).toBe(true);
    expect(shouldOpen({ ...ready, state: 'separating' })).toBe(false);
    expect(shouldOpen({ ...ready, state: 'failed' })).toBe(false);
    expect(shouldOpen({ ...ready, state: 'draft' })).toBe(false);
    // Sem capa em LED (música antiga sem o `covers`), abre direto.
    expect(shouldOpen({ ...ready, cover: null })).toBe(false);
    vi.spyOn(player, 'getSnapshot').mockReturnValue({
      sessionId: ready.id,
      engine: null,
      error: null,
    });
    expect(shouldOpen(ready)).toBe(false);
    vi.restoreAllMocks();
    setReducedMotion(true);
    expect(shouldOpen(ready)).toBe(false);
  });
});

describe('DoorLayer', () => {
  function openDoor(go = vi.fn()) {
    const from = document.createElement('span');
    document.body.append(from);
    act(() => {
      door.open(ready, from, go);
    });
    return go;
  }

  it('mostra título e artista, abre a música por baixo e fecha sozinha', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    server.use(
      http.get('*/api/sessions/:id/cover.json', () => apiError(404, 'cover_not_found', '')),
    );
    renderWithProviders(<DoorLayer />);
    const go = openDoor();

    expect(screen.getByTestId('door')).toHaveAttribute('aria-hidden', 'true');
    // O ícone do mixer fica escondido enquanto a porta está aberta.
    expect(document.documentElement).toHaveAttribute('data-door');
    expect(screen.getByText('Moanin’')).toBeInTheDocument();
    expect(screen.getByText('Art Blakey')).toBeInTheDocument();
    // Sem os tokens no jsdom a duração é 0: navega e fecha logo.
    await vi.waitFor(() => {
      expect(go).toHaveBeenCalledTimes(1);
    });
    await vi.waitFor(
      () => {
        expect(screen.queryByTestId('door')).toBeNull();
      },
      { timeout: 2000 },
    );
    expect(document.documentElement).not.toHaveAttribute('data-door');
  });

  it('Esc e o toque pulam para o pouso', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    server.use(
      http.get('*/api/sessions/:id/cover.json', () => apiError(404, 'cover_not_found', '')),
    );
    renderWithProviders(<DoorLayer />);
    openDoor();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(door.getSnapshot()?.phase).toBe('skip');

    act(() => {
      door.close();
    });
    openDoor();
    fireEvent.pointerDown(screen.getByTestId('door'));
    expect(door.getSnapshot()?.phase).toBe('skip');
  });
});

describe('a porta na Biblioteca', () => {
  beforeEach(() => {
    server.use(
      http.get('*/api/sessions', () =>
        HttpResponse.json(sessionList([ready, makeSession({ title: 'Mama', state: 'draft' })])),
      ),
      http.get('*/api/sessions/:id/cover.json', () =>
        HttpResponse.json({ cols: 48, rows: 48, rgb: btoa('\0'.repeat(48 * 48 * 3)) }),
      ),
    );
  });

  it('tocar na música pronta abre pela porta, partindo do ícone da linha', async () => {
    const open = vi.spyOn(door, 'open').mockReturnValue(true);
    renderApp('/');
    await userEvent.click(await screen.findByText('Moanin’'));

    await vi.waitFor(() => {
      expect(open).toHaveBeenCalledTimes(1);
    });
    const [session, from, , panel] = open.mock.calls[0] ?? [];
    expect(session).toMatchObject({ id: ready.id });
    expect(from).toHaveAttribute('data-led');
    // O painel grande vai fixo na cena: a forma não muda no meio da porta.
    expect(panel).toMatchObject({ cols: 48, rows: 48 });
  });

  it('se o painel demora, a porta abre com o ícone, sem esperar mais', async () => {
    server.use(
      http.get('*/api/sessions/:id/cover.json', async () => {
        await new Promise((resolve) => setTimeout(resolve, PANEL_WAIT_MS + 400));
        return HttpResponse.json({ cols: 60, rows: 34, rgb: btoa('\0'.repeat(60 * 34 * 3)) });
      }),
    );
    const open = vi.spyOn(door, 'open').mockReturnValue(true);
    renderApp('/');
    await userEvent.click(await screen.findByText('Moanin’'));
    await vi.waitFor(
      () => {
        expect(open).toHaveBeenCalledTimes(1);
      },
      { timeout: PANEL_WAIT_MS + 200 },
    );
    expect(open.mock.calls[0]?.[3]).toBeNull();
  });

  it('com "reduzir movimento", abre direto, sem porta', async () => {
    setReducedMotion(true);
    const open = vi.spyOn(door, 'open');
    const { router } = renderApp('/');
    await userEvent.click(await screen.findByText('Mama'));
    expect(open).not.toHaveBeenCalled();
    expect(router.state.location.pathname).toMatch(/^\/sessions\//);
  });
});

describe('geometria', () => {
  it('o painel parte e pousa centrado no ícone', () => {
    const stage = stageFor(48, 48, 390, 844);
    expect(stage.panel).toMatchObject({ left: 0, top: 56, width: 390, height: 390 });
    const at = placeOn(stage.panel, { left: 16, top: 300, width: 44, height: 44 });
    expect(at.scale).toBeCloseTo(44 / 390);
    expect(at.x).toBe(16);
    expect(at.y + stage.panel.top + stage.panel.height * at.scale).toBeCloseTo(344);
  });

  it('celular deitado: painel na altura da tela e título ao lado', () => {
    const stage = stageFor(48, 48, 844, 390);
    expect(stage.panel.height).toBeLessThanOrEqual(390 - 48);
    expect(stage.names.left).toBeGreaterThan(stage.panel.left + stage.panel.width);
  });

  it('capa larga (60×34) fica com a proporção do painel', () => {
    const stage = stageFor(60, 34, 390, 844);
    expect(stage.panel.height).toBeCloseTo((390 * 34) / 60);
  });

  // Em vários celulares em pé, deitado e no PC: o quadrado do meio do painel (o recorte do ícone
  // 16×16) parte e pousa exatamente no ícone, para a capa quadrada e para a larga.
  it.each([
    [360, 740],
    [390, 844],
    [430, 932],
    [844, 390],
    [1366, 657],
  ])('o quadrado do meio cobre o ícone inteiro (%i×%i)', (width, height) => {
    const icon = { left: 31, top: 73.5, width: 44, height: 44 };
    for (const [cols, rows] of [
      [48, 48],
      [60, 34],
    ] as const) {
      const stage = stageFor(cols, rows, width, height).panel;
      const at = placeOn(stage, icon);
      const crop = cropOf(stage);
      expect(crop).toBeCloseTo(Math.max(0, (stage.width - stage.height) / 2));
      // Com transform-origin no canto: o quadrado do meio vai de `crop` a `crop + altura`.
      expect(stage.left + at.x + crop * at.scale).toBeCloseTo(icon.left);
      expect(stage.top + at.y).toBeCloseTo(icon.top);
      expect(stage.height * at.scale).toBeCloseTo(icon.height);
      expect((stage.width - 2 * crop) * at.scale).toBeCloseTo(icon.width);
    }
  });
});
