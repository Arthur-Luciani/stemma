import { fireEvent, render } from '@testing-library/react';

import { isTypingTarget, keyToAction, useMixerShortcuts, type ShortcutAction } from './shortcuts';

const key = (code: string, key: string, mods: Partial<KeyboardEvent> = {}) => ({
  code,
  key,
  shiftKey: false,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  ...mods,
});

describe('keyToAction', () => {
  it('mapeia os atalhos do desktop', () => {
    expect(keyToAction(key('Space', ' '))).toEqual({ type: 'toggle' });
    expect(keyToAction(key('ArrowLeft', 'ArrowLeft'))).toEqual({ type: 'skip', delta: -5 });
    expect(keyToAction(key('ArrowRight', 'ArrowRight'))).toEqual({ type: 'skip', delta: 5 });
    expect(keyToAction(key('Digit1', '1'))).toEqual({ type: 'mute', stem: 'vocals' });
    expect(keyToAction(key('Numpad4', '4'))).toEqual({ type: 'mute', stem: 'other' });
    // Com Shift, `key` vira "@"/"!"; o `code` continua sendo o dígito.
    expect(keyToAction(key('Digit2', '@', { shiftKey: true }))).toEqual({
      type: 'solo',
      stem: 'drums',
    });
    expect(keyToAction(key('KeyA', 'a'))).toEqual({ type: 'markStart' });
    expect(keyToAction(key('KeyB', 'B', { shiftKey: true }))).toEqual({ type: 'markEnd' });
    // ⇧← ⇧→: o cursor anda 0,1 s (e pausa); Esc cancela o trecho novo (ADR 0027).
    expect(keyToAction(key('ArrowLeft', 'ArrowLeft', { shiftKey: true }))).toEqual({
      type: 'fine',
      delta: -0.1,
    });
    expect(keyToAction(key('ArrowRight', 'ArrowRight', { shiftKey: true }))).toEqual({
      type: 'fine',
      delta: 0.1,
    });
    expect(keyToAction(key('Escape', 'Escape'))).toEqual({ type: 'cancel' });
    expect(keyToAction(key('KeyP', 'p'))).toEqual({ type: 'nextPreset' });
    expect(keyToAction(key('KeyT', 't'))).toEqual({ type: 'nextSection' });
    expect(keyToAction(key('KeyL', 'l'))).toEqual({ type: 'loop' });
    expect(keyToAction(key('Digit0', '0'))).toEqual({ type: 'resetSpeed' });
    expect(keyToAction(key('Numpad0', '0'))).toEqual({ type: 'resetSpeed' });
    // Treino (#215): V abre/fecha, C liga o clique, [ ] mexem na velocidade (por `key`: no ABNT2
    // o `code` do "[" é BracketRight).
    expect(keyToAction(key('KeyV', 'v'))).toEqual({ type: 'training' });
    expect(keyToAction(key('KeyC', 'c'))).toEqual({ type: 'click' });
    expect(keyToAction(key('BracketLeft', '['))).toEqual({ type: 'speedStep', direction: -1 });
    expect(keyToAction(key('BracketRight', '['))).toEqual({ type: 'speedStep', direction: -1 });
    expect(keyToAction(key('Backslash', ']'))).toEqual({ type: 'speedStep', direction: 1 });
  });

  it('ignora modificadores do sistema e teclas sem atalho', () => {
    expect(keyToAction(key('KeyA', 'a', { ctrlKey: true }))).toBeNull();
    expect(keyToAction(key('Digit1', '1', { metaKey: true }))).toBeNull();
    expect(keyToAction(key('Digit5', '5'))).toBeNull();
    expect(keyToAction(key('KeyC', 'c', { ctrlKey: true }))).toBeNull();
    expect(keyToAction(key('KeyV', 'v', { metaKey: true }))).toBeNull();
    expect(keyToAction(key('BracketLeft', '{', { shiftKey: true }))).toBeNull();
    expect(keyToAction(key('KeyP', 'p', { ctrlKey: true }))).toBeNull();
  });
});

describe('isTypingTarget', () => {
  it('campos de texto sim; botões e sliders não', () => {
    const text = document.createElement('input');
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    expect(isTypingTarget(text)).toBe(true);
    expect(isTypingTarget(document.createElement('textarea'))).toBe(true);
    expect(isTypingTarget(checkbox)).toBe(false);
    expect(isTypingTarget(document.createElement('button'))).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});

describe('useMixerShortcuts', () => {
  function Harness({
    onAction,
    enabled = true,
  }: {
    onAction: (a: ShortcutAction) => void;
    enabled?: boolean;
  }) {
    useMixerShortcuts(enabled, onAction);
    return (
      <>
        <input aria-label="campo" />
        <button type="button">botão</button>
        <div role="slider" tabIndex={0} aria-label="fader" aria-valuenow={1} />
        <div role="dialog">
          <button type="button">no diálogo</button>
        </div>
        <div role="dialog" data-training-shortcuts="">
          <button type="button">no Treino</button>
        </div>
      </>
    );
  }

  it('dispara na janela, mas não em campo de texto, diálogo, repetição ou desligado', () => {
    const onAction = vi.fn();
    const { getByLabelText, getByText, rerender } = render(<Harness onAction={onAction} />);

    fireEvent.keyDown(document.body, { code: 'Space', key: ' ' });
    expect(onAction).toHaveBeenLastCalledWith({ type: 'toggle' });

    fireEvent.keyDown(getByLabelText('campo'), { code: 'KeyA', key: 'a' });
    fireEvent.keyDown(getByText('no diálogo'), { code: 'Space', key: ' ' });
    fireEvent.keyDown(document.body, { code: 'Digit1', key: '1', repeat: true });
    expect(onAction).toHaveBeenCalledOnce();

    fireEvent.keyDown(document.body, { code: 'ArrowRight', key: 'ArrowRight', repeat: true });
    expect(onAction).toHaveBeenLastCalledWith({ type: 'skip', delta: 5 });

    // Espaço num botão é do botão; num slider continua sendo play. Outros atalhos valem.
    fireEvent.keyDown(getByText('botão'), { code: 'Space', key: ' ' });
    expect(onAction).toHaveBeenCalledTimes(2);
    fireEvent.keyDown(getByText('botão'), { code: 'Digit1', key: '1' });
    expect(onAction).toHaveBeenLastCalledWith({ type: 'mute', stem: 'vocals' });
    fireEvent.keyDown(getByLabelText('fader'), { code: 'Space', key: ' ' });
    expect(onAction).toHaveBeenLastCalledWith({ type: 'toggle' });

    // Segurar ⇧← repete o 0,1 s; o Esc de um diálogo aberto é do diálogo.
    fireEvent.keyDown(document.body, {
      code: 'ArrowLeft',
      key: 'ArrowLeft',
      shiftKey: true,
      repeat: true,
    });
    expect(onAction).toHaveBeenLastCalledWith({ type: 'fine', delta: -0.1 });
    fireEvent.keyDown(getByText('no diálogo'), { code: 'Escape', key: 'Escape' });
    expect(onAction).toHaveBeenCalledTimes(5);

    rerender(<Harness onAction={onAction} enabled={false} />);
    fireEvent.keyDown(document.body, { code: 'Space', key: ' ' });
    expect(onAction).toHaveBeenCalledTimes(5);
  });

  it('a janelinha do Treino deixa passar só as teclas do Treino', () => {
    const onAction = vi.fn();
    const { getByText } = render(<Harness onAction={onAction} />);
    const inTraining = getByText('no Treino');

    fireEvent.keyDown(inTraining, { code: 'KeyV', key: 'v' });
    expect(onAction).toHaveBeenLastCalledWith({ type: 'training' });
    fireEvent.keyDown(inTraining, { code: 'KeyC', key: 'c' });
    expect(onAction).toHaveBeenLastCalledWith({ type: 'click' });
    // Segurar o ] repete o passo (e diz que é repetição: ela para no 100%, #249); o Espaço e o L continuam do diálogo.
    fireEvent.keyDown(inTraining, { code: 'BracketRight', key: ']', repeat: true });
    expect(onAction).toHaveBeenLastCalledWith({ type: 'speedStep', direction: 1, repeat: true });
    expect(onAction).toHaveBeenCalledTimes(3);
    fireEvent.keyDown(inTraining, { code: 'Space', key: ' ' });
    fireEvent.keyDown(inTraining, { code: 'KeyL', key: 'l' });
    fireEvent.keyDown(inTraining, { code: 'KeyV', key: 'v', repeat: true });
    expect(onAction).toHaveBeenCalledTimes(3);
  });
});
