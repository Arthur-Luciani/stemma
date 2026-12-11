import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import type { ReactNode } from 'react';

import type { MixStateIn } from '../../api/types';
import type { AudioEngine } from '../../audio/AudioEngine';
import { makeMix } from '../../test/fixtures';
import { testQueryClient } from '../../test/render';
import { apiError, server } from '../../test/server';
import { ToastProvider } from '../../ui/Toast';
import { useMixer } from './useMixer';

const SESSION = '00000000-0000-4000-8000-00000000abcd';

function setup({ debounceMs = 40, engine = null as AudioEngine | null } = {}) {
  const puts: MixStateIn[] = [];
  server.use(
    http.get('*/api/sessions/:id/mix', () => HttpResponse.json(makeMix())),
    http.put('*/api/sessions/:id/mix', async ({ request }) => {
      const body = (await request.json()) as MixStateIn;
      puts.push(body);
      return HttpResponse.json({ ...body, updated_at: new Date().toISOString() });
    }),
  );
  const client = testQueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  );
  const hook = renderHook(() => useMixer(SESSION, engine, { debounceMs }), { wrapper });
  return { ...hook, puts };
}

describe('useMixer', () => {
  it('carrega o mix salvo e deriva o preset', async () => {
    const { result } = setup();
    await waitFor(() => {
      expect(result.current.state).not.toBeNull();
    });
    // O mix salvo é tudo em 100 sem mute: bate com o Original da lista.
    await waitFor(() => {
      expect(result.current.preset?.name).toBe('Original');
    });
  });

  it('salva uma vez só, com o último estado, depois do debounce', async () => {
    const { result, puts } = setup();
    await waitFor(() => {
      expect(result.current.state).not.toBeNull();
    });
    act(() => {
      result.current.dispatch({ type: 'volume', stem: 'bass', value: 10 });
      result.current.dispatch({ type: 'volume', stem: 'bass', value: 20 });
      result.current.dispatch({ type: 'mute', stem: 'vocals' });
    });
    expect(result.current.preset).toBeNull();
    expect(puts).toHaveLength(0);
    await waitFor(() => {
      expect(puts).toHaveLength(1);
    });
    expect(puts[0]?.stems.bass?.volume).toBe(20);
    expect(puts[0]?.stems.vocals?.mute).toBe(true);
    expect(puts[0]).not.toHaveProperty('preset');
    // O loop não vai no mix: é o trecho ativo na tela de Trechos (ADR 0022).
    expect(puts[0]).not.toHaveProperty('loop_a_s');
  });

  it('não salva se o mix voltou ao que estava salvo', async () => {
    const { result, puts } = setup();
    await waitFor(() => {
      expect(result.current.state).not.toBeNull();
    });
    act(() => {
      result.current.dispatch({ type: 'volume', stem: 'bass', value: 10 });
      result.current.dispatch({ type: 'volume', stem: 'bass', value: 100 });
    });
    await act(() => result.current.flush());
    expect(puts).toHaveLength(0);
  });

  it('flush salva na hora (antes de exportar) e sair da tela salva o pendente', async () => {
    const { result, puts, unmount } = setup({ debounceMs: 60_000 });
    await waitFor(() => {
      expect(result.current.state).not.toBeNull();
    });
    act(() => {
      const preset = result.current.presets.find((p) => p.name === 'Sem bateria');
      if (preset) result.current.dispatch({ type: 'preset', preset });
    });
    await act(() => result.current.flush());
    expect(puts.map((p) => p.stems.drums?.mute)).toEqual([true]);

    act(() => {
      result.current.dispatch({ type: 'volume', stem: 'other', value: 40 });
    });
    unmount();
    await waitFor(() => {
      expect(puts).toHaveLength(2);
    });
    expect(puts[1]?.stems.other?.volume).toBe(40);
  });

  it('falha no save tenta de novo no próximo', async () => {
    const { result, puts } = setup({ debounceMs: 60_000 });
    await waitFor(() => {
      expect(result.current.state).not.toBeNull();
    });
    server.use(
      http.put('*/api/sessions/:id/mix', () => apiError(500, 'boom', 'Falhou.'), { once: true }),
    );
    act(() => {
      result.current.dispatch({ type: 'solo', stem: 'drums' });
    });
    let ok: boolean | undefined;
    await act(async () => {
      ok = await result.current.flush();
    });
    expect(ok).toBe(false);
    expect(puts).toHaveLength(0);
    await act(async () => {
      ok = await result.current.flush();
    });
    expect(ok).toBe(true);
    expect(puts).toHaveLength(1);
  });

  it('aplica o mix no AudioEngine e não mexe no loop', async () => {
    const engine = {
      setMix: vi.fn(),
      setLoop: vi.fn(),
      setClickLevel: vi.fn(),
      on: vi.fn(() => () => undefined),
      clickSettings: { enabled: false, countIn: false, ready: false },
    };
    const { result } = setup({ engine: engine as unknown as AudioEngine });
    await waitFor(() => {
      expect(engine.setMix).toHaveBeenCalled();
    });
    act(() => {
      result.current.dispatch({ type: 'mute', stem: 'other' });
    });
    const last = engine.setMix.mock.lastCall?.[0] as Record<string, { mute: boolean }>;
    expect(last.other?.mute).toBe(true);
    expect(engine.setLoop).not.toHaveBeenCalled();
  });
});
