import { useEffect } from 'react';
import { Outlet } from 'react-router';

import { drumSetup, type DrumSetup } from '../../practice/DrumSetup';

/**
 * As telas da Prática (#332): enquanto uma delas está aberta, a bateria conectada fica no kit da
 * Prática; sair para outra parte do app volta ao kit de antes. Trocar de tela aqui dentro não mexe.
 */
export function PracticeArea({ setup = drumSetup }: { setup?: DrumSetup }) {
  useEffect(() => {
    setup.enter();
    return () => {
      setup.leave();
    };
  }, [setup]);
  return <Outlet />;
}
