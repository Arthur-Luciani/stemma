import { render, screen } from '@testing-library/react';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { installMatchMedia, resetViewport, setPhoneLandscape } from '../test/media';
import { RotateNotice } from './RotateNotice';

describe('RotateNotice', () => {
  beforeEach(() => {
    installMatchMedia();
  });
  afterEach(() => {
    resetViewport();
  });

  it('não aparece com o celular em pé', () => {
    render(<RotateNotice />);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('cobre a tela com o celular deitado e some ao virar', () => {
    setPhoneLandscape(true);
    render(<RotateNotice />);
    expect(screen.getByRole('alert')).toHaveTextContent('Gire o celular');

    act(() => {
      setPhoneLandscape(false);
    });
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
