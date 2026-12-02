import { panelKey } from './keys';

function key(keyName: string, target: EventTarget | null = document.body, extra = {}) {
  return {
    key: keyName,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    target,
    ...extra,
  };
}

describe('panelKey (Adicionar do PC)', () => {
  it('↑↓ andam pela lista sem passar das pontas', () => {
    expect(panelKey(key('ArrowDown'), { count: 3, index: null })).toEqual({
      type: 'move',
      index: 0,
    });
    expect(panelKey(key('ArrowDown'), { count: 3, index: 1 })).toEqual({ type: 'move', index: 2 });
    expect(panelKey(key('ArrowDown'), { count: 3, index: 2 })).toEqual({ type: 'move', index: 2 });
    expect(panelKey(key('ArrowUp'), { count: 3, index: 0 })).toEqual({ type: 'move', index: 0 });
    expect(panelKey(key('ArrowDown'), { count: 0, index: null })).toBeNull();
  });

  it('dentro de campos de texto as teclas são do campo', () => {
    const input = document.createElement('input');
    expect(panelKey(key('ArrowDown', input), { count: 3, index: 0 })).toBeNull();
    expect(panelKey(key('Enter', input), { count: 3, index: 0 })).toBeNull();
  });

  it('Enter separa fora de botões; num resultado da lista também', () => {
    expect(panelKey(key('Enter'), { count: 3, index: 0 })).toEqual({ type: 'separate' });
    expect(panelKey(key('Enter'), { count: 3, index: null })).toBeNull();
    const button = document.createElement('button');
    expect(panelKey(key('Enter', button), { count: 3, index: 0 })).toBeNull();
    button.dataset.result = '0';
    expect(panelKey(key('Enter', button), { count: 3, index: 0 })).toEqual({ type: 'separate' });
  });

  it('num resultado com foco: Enter escolhe ele antes de separar; as setas partem dele', () => {
    const button = document.createElement('button');
    button.dataset.result = '2';
    expect(panelKey(key('Enter', button), { count: 4, index: 0 })).toEqual({
      type: 'move',
      index: 2,
    });
    expect(panelKey(key('ArrowDown', button), { count: 4, index: 0 })).toEqual({
      type: 'move',
      index: 3,
    });
  });

  it('Espaço ouve a prévia do escolhido (#79); em outro botão ou campo, é dele', () => {
    expect(panelKey(key(' '), { count: 3, index: 1 })).toEqual({ type: 'preview' });
    expect(panelKey(key(' '), { count: 3, index: null })).toBeNull();
    const result = document.createElement('button');
    result.dataset.result = '1';
    expect(panelKey(key(' ', result), { count: 3, index: 1 })).toEqual({ type: 'preview' });
    result.dataset.result = '2';
    expect(panelKey(key(' ', result), { count: 3, index: 1 })).toBeNull();
    expect(panelKey(key(' ', document.createElement('button')), { count: 3, index: 1 })).toBeNull();
    expect(panelKey(key(' ', document.createElement('input')), { count: 3, index: 1 })).toBeNull();
  });

  it('com Ctrl, Alt ou ⌘, nada', () => {
    expect(
      panelKey(key('ArrowDown', document.body, { ctrlKey: true }), { count: 3, index: 0 }),
    ).toBeNull();
  });
});
