import { act, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';

import { connectDrum } from '../../test/midi';
import { renderApp } from '../../test/render';
import { server } from '../../test/server';

describe('o kit da Prática segue as telas dela (#332)', () => {
  it('prepara uma vez ao entrar, não ao trocar de tela, e volta ao sair', async () => {
    const setups: unknown[] = [];
    server.use(
      http.post('*/api/practice/drums/setup', async ({ request }) => {
        setups.push(await request.json());
        return HttpResponse.json({
          profile: 'td07',
          session: '6f1c0c5e-3b1b-4a52-9d0e-0d7a6a1f2b11',
          send: ['C9 31'],
          await_replies: 0,
          timeout_ms: 0,
          wait_ms: 0,
          restore: ['C9 0B'],
          done: true,
        });
      }),
    );
    const drum = await connectDrum();
    const { router } = renderApp('/');
    expect(setups).toEqual([]);

    await act(() => router.navigate('/pratica'));
    await waitFor(() => {
      expect(drum.received).toEqual([[0xc9, 0x31]]);
    });
    expect(setups).toEqual([{ device_name: 'TD-07', replies: [] }]);
    await act(() => router.navigate('/pratica/16'));
    expect(await screen.findByText('MIDI · TD-07')).toBeInTheDocument();
    await act(() => router.navigate('/pratica/treino'));
    expect(drum.received).toHaveLength(1);

    await act(() => router.navigate('/'));
    await waitFor(() => {
      expect(drum.received.at(-1)).toEqual([0xc9, 0x0b]);
    });
    expect(setups).toHaveLength(1);
  });
});
