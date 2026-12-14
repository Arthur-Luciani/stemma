import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';

import type { CoverChoice, CoverOption, CoverOptions, Session } from '../../api/types';
import { makeSession, sessionList, solidCover } from '../../test/fixtures';
import { renderApp } from '../../test/render';
import { apiError, server } from '../../test/server';

function option(key: string, label: string, rgb: [number, number, number]): CoverOption {
  const panel = btoa(String.fromCharCode(...Array.from({ length: 48 * 48 }, () => rgb).flat()));
  const [kind, ...rest] = key.split(':');
  return {
    key,
    ref: kind === 'album' || kind === 'frame' ? rest.join(':') : null,
    label,
    icon: solidCover(...rgb),
    panel: { cols: 48, rows: 48, rgb: panel },
  };
}

const ready = makeSession({
  code: 'ST-042',
  title: 'Invisible Touch',
  artist: 'Genesis',
  cover: solidCover(40, 80, 200),
  cover_source: 'thumb',
});
const separating = makeSession({ code: 'ST-043', title: 'Mama', state: 'separating' });

function options(overrides: Partial<CoverOptions> = {}): CoverOptions {
  return {
    current: { source: 'thumb', manual: false, seed: null, style: null },
    auto: option('auto', 'Thumb do vídeo', [40, 80, 200]),
    auto_source: 'thumb',
    album: [
      option('album:group:rg-1', '1986 · principal', [190, 60, 40]),
      option('album:rel-1986', '1986 · GB', [208, 96, 47]),
      option('album:rel-2007', '2007 · XE', [200, 40, 40]),
    ],
    frames: [
      option('frame:1', 'Início', [10, 140, 110]),
      option('frame:2', 'Meio', [20, 150, 120]),
      option('frame:3', 'Fim', [30, 160, 130]),
    ],
    generated_available: true,
    ...overrides,
  };
}

interface Calls {
  choices: CoverChoice[];
  seeds: number[];
}

function serve(session: Session, coverOptions: CoverOptions = options()): Calls {
  const calls: Calls = { choices: [], seeds: [] };
  server.use(
    http.get('*/api/sessions', () => HttpResponse.json(sessionList([session, separating]))),
    http.get('*/api/jobs', () => HttpResponse.json({ items: [] })),
    http.get('*/api/sessions/:id/cover.json', () =>
      HttpResponse.json(option('x', 'x', [40, 80, 200]).panel),
    ),
    http.get('*/api/sessions/:id/cover/options', () => HttpResponse.json(coverOptions)),
    http.get('*/api/sessions/:id/cover/generated/:seed', ({ params }) => {
      const seed = Number(params.seed);
      calls.seeds.push(seed);
      return HttpResponse.json(
        option(`generated:${String(seed)}`, `Faixas nº ${String(seed)}`, [seed % 255, 100, 100]),
      );
    }),
    http.put('*/api/sessions/:id/cover', async ({ request }) => {
      const choice = (await request.json()) as CoverChoice;
      calls.choices.push(choice);
      return HttpResponse.json({
        ...session,
        cover_source: choice.choice === 'auto' ? 'thumb' : choice.choice,
        cover_manual: choice.choice !== 'auto',
      });
    }),
  );
  return calls;
}

async function openFromLibrary(title: string) {
  await userEvent.click(await screen.findByRole('button', { name: `Mais ações: ${title}` }));
  await userEvent.click(screen.getByRole('button', { name: 'Trocar capa' }));
  return screen.findByRole('dialog', { name: 'Trocar capa' });
}

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Trocar capa', () => {
  it('celular: abre em tela cheia pelo ⋯, com prévia e as opções; escolhe outra do álbum', async () => {
    const calls = serve(ready);
    const { router } = renderApp('/');

    const dialog = await openFromLibrary('Invisible Touch');

    expect(router.state.location.search).toBe(`?act=cover%3A${ready.id}`);
    expect(within(dialog).getByText('Invisible Touch · Genesis')).toBeInTheDocument();
    expect(await within(dialog).findByText('Outras capas do álbum')).toBeInTheDocument();
    expect(within(dialog).getByText('Quadros do vídeo')).toBeInTheDocument();
    // Começa na automática.
    expect(within(dialog).getByText('Thumb do vídeo')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Manter a automática' })).toBeEnabled();

    const other = within(dialog).getByRole('button', { name: 'Capa Outra capa: 2007 · XE' });
    await userEvent.click(other);

    expect(other).toHaveAttribute('aria-pressed', 'true');
    expect(within(dialog).getByText('Outra capa: 2007 · XE')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Usar esta capa' }));
    expect(await screen.findByText('Capa trocada.')).toBeInTheDocument();
    expect(calls.choices).toEqual([{ choice: 'album', ref: 'rel-2007' }]);
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Trocar capa' })).not.toBeInTheDocument();
    });
  });

  it('enquanto as opções chegam, a prévia já é a capa atual, buscando', async () => {
    serve(ready);
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.get('*/api/sessions/:id/cover/options', async () => {
        await gate;
        return HttpResponse.json(options());
      }),
    );
    renderApp('/');

    const dialog = await openFromLibrary('Invisible Touch');

    expect(within(dialog).getByText('Thumb do vídeo')).toBeInTheDocument();
    expect(within(dialog).getByText('Buscando outras capas…')).toBeInTheDocument();
    expect(within(dialog).queryByText('Sem capa')).not.toBeInTheDocument();
    expect(within(dialog).getByRole('status')).toHaveAttribute('aria-busy', 'true');
    release();
    expect(await within(dialog).findByText('Outras capas do álbum')).toBeInTheDocument();
    expect(within(dialog).queryByText('Buscando outras capas…')).not.toBeInTheDocument();
  });

  it('a capa principal do disco (id com ":") vai com o ref inteiro', async () => {
    const calls = serve(ready);
    renderApp('/');
    const dialog = await openFromLibrary('Invisible Touch');

    await userEvent.click(
      await within(dialog).findByRole('button', { name: 'Capa Outra capa: 1986 · principal' }),
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Usar esta capa' }));

    await waitFor(() => {
      expect(calls.choices).toEqual([{ choice: 'album', ref: 'group:rg-1' }]);
    });
  });

  it('quadro do vídeo', async () => {
    const calls = serve(ready);
    renderApp('/');
    const dialog = await openFromLibrary('Invisible Touch');

    await userEvent.click(
      await within(dialog).findByRole('button', { name: 'Capa Quadro do vídeo · Meio' }),
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Usar esta capa' }));

    await waitFor(() => {
      expect(calls.choices).toEqual([{ choice: 'frame', ref: '2' }]);
    });
  });

  it('gerar: Sortear de novo pede outro nº e ↶ volta ao anterior', async () => {
    const calls = serve(ready);
    renderApp('/');
    const dialog = await openFromLibrary('Invisible Touch');

    await waitFor(() => {
      expect(calls.seeds).toHaveLength(1);
    });
    const [first] = calls.seeds as [number];
    expect(first).toBeGreaterThanOrEqual(1);
    expect(first).toBeLessThanOrEqual(9999);
    expect(await within(dialog).findByText(`Faixas nº ${String(first)}`)).toBeInTheDocument();
    const undo = within(dialog).getByRole('button', { name: 'Voltar ao sorteio anterior' });
    expect(undo).toBeDisabled();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Sortear de novo' }));
    await waitFor(() => {
      expect(calls.seeds).toHaveLength(2);
    });
    const second = calls.seeds[1] as number;
    expect(second).not.toBe(first);
    expect(
      await within(dialog).findByText(`Gerada · Faixas nº ${String(second)}`),
    ).toBeInTheDocument();

    await userEvent.click(undo);
    expect(
      await within(dialog).findByText(`Gerada · Faixas nº ${String(first)}`),
    ).toBeInTheDocument();
    expect(undo).toBeDisabled();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Usar esta capa' }));
    await waitFor(() => {
      expect(calls.choices).toEqual([{ choice: 'generated', seed: first }]);
    });
  });

  it('sem os stems, gerar fica indisponível', async () => {
    serve(ready, options({ generated_available: false }));
    renderApp('/');
    const dialog = await openFromLibrary('Invisible Touch');

    expect(
      await within(dialog).findByText('Precisa dos stems: reprocesse a música para gerar.'),
    ).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Sortear de novo' })).toBeNull();
  });

  it('sem capas do álbum: Buscar de novo pede refresh e mostra o que achou', async () => {
    const queries: string[] = [];
    serve(ready, options({ album: [] }));
    server.use(
      http.get('*/api/sessions/:id/cover/options', ({ request }) => {
        queries.push(new URL(request.url).search);
        const refresh = new URL(request.url).searchParams.get('refresh') === 'true';
        return HttpResponse.json(options(refresh ? {} : { album: [] }));
      }),
    );
    renderApp('/');
    const dialog = await openFromLibrary('Invisible Touch');

    expect(
      await within(dialog).findByText('Não achamos a capa do álbum desta música.'),
    ).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Buscar de novo' }));

    expect(
      await within(dialog).findByRole('button', { name: 'Capa Outra capa: 2007 · XE' }),
    ).toBeInTheDocument();
    expect(queries).toEqual(['', '?refresh=true']);
    expect(within(dialog).queryByRole('button', { name: 'Buscar de novo' })).toBeNull();
  });

  it('imagem do aparelho: o erro do servidor aparece; a válida vira a prévia e é usada', async () => {
    const calls = serve(ready);
    let attempt = 0;
    const bodies: string[] = [];
    server.use(
      http.post('*/api/sessions/:id/cover/upload', async ({ request }) => {
        bodies.push(request.headers.get('content-type') ?? '');
        await request.arrayBuffer();
        attempt += 1;
        if (attempt === 1)
          return apiError(415, 'cover_invalid_type', 'Use uma imagem JPEG, PNG ou WebP.');
        return HttpResponse.json(option('upload', 'Imagem do aparelho', [150, 90, 160]));
      }),
    );
    renderApp('/');
    const dialog = await openFromLibrary('Invisible Touch');
    const input = within(dialog).getByLabelText<HTMLInputElement>('Imagem do aparelho');

    await userEvent.upload(input, new File(['x'], 'capa.png', { type: 'image/png' }));
    expect(
      await within(dialog).findByText('Use uma imagem JPEG, PNG ou WebP.'),
    ).toBeInTheDocument();

    await userEvent.upload(input, new File(['y'], 'capa.jpg', { type: 'image/jpeg' }));
    const chosen = await within(dialog).findByRole('button', { name: 'Usar a imagem escolhida' });
    expect(chosen).toHaveAttribute('aria-pressed', 'true');
    expect(within(dialog).getByRole('button', { name: 'Escolher outra…' })).toBeInTheDocument();
    expect(bodies).toEqual(['image/png', 'image/jpeg']);

    await userEvent.click(within(dialog).getByRole('button', { name: 'Usar esta capa' }));
    await waitFor(() => {
      expect(calls.choices).toEqual([{ choice: 'upload' }]);
    });
  });

  it('capa escolhida à mão: Voltar para a automática', async () => {
    const manual = { ...ready, cover_source: 'upload' as const, cover_manual: true };
    const calls = serve(
      manual,
      options({ current: { source: 'upload', manual: true, seed: null, style: null } }),
    );
    renderApp('/');
    const dialog = await openFromLibrary('Invisible Touch');

    // Começa na atual (não dá para "usar" de novo a mesma).
    expect(within(dialog).getByRole('button', { name: 'Usar esta capa' })).toBeDisabled();
    await userEvent.click(
      await within(dialog).findByRole('button', { name: 'Voltar para a automática' }),
    );
    expect(within(dialog).queryByRole('button', { name: 'Voltar para a automática' })).toBeNull();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Usar esta capa' }));

    await waitFor(() => {
      expect(calls.choices).toEqual([{ choice: 'auto' }]);
    });
  });

  it('Cancelar fecha sem trocar', async () => {
    const calls = serve(ready);
    const { router } = renderApp('/');
    const dialog = await openFromLibrary('Invisible Touch');

    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));

    await waitFor(() => {
      expect(router.state.location.search).toBe('');
    });
    expect(calls.choices).toEqual([]);
  });

  it('música processando não tem o item no ⋯', async () => {
    serve(ready);
    renderApp('/');

    await userEvent.click(await screen.findByRole('button', { name: 'Mais ações: Mama' }));
    const sheet = screen.getByRole('dialog', { name: 'Mama' });

    expect(within(sheet).queryByRole('button', { name: 'Trocar capa' })).toBeNull();
  });

  it('PC: o menu ⋯ abre o diálogo', async () => {
    serve(ready);
    renderApp('/', { desktop: true });
    const table = await screen.findByRole('table');
    const rows = within(table).getAllByRole('row');
    const row = rows.find((r) => r.textContent.includes('ST-042'));
    if (!row) throw new Error('linha não achada');

    await userEvent.click(within(row).getByRole('button', { name: 'Mais ações' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Trocar capa' }));

    const dialog = await screen.findByRole('dialog', { name: 'Trocar capa' });
    expect(await within(dialog).findByText('Outras capas do álbum')).toBeInTheDocument();
    // No PC não há o ‹ da tela cheia.
    expect(within(dialog).queryByRole('button', { name: 'Fechar' })).toBeNull();
  });
});
