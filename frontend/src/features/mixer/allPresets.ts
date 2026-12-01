import { useUrlParam } from '../../app/useUrlParam';

/** `?todos=1`: a gaveta com todos os presets (mixer A deitado e Mixagem). */
export const ALL_PRESETS_PARAM = 'todos';

/** A gaveta Todos na URL: o back do Android a fecha. */
export function useAllPresets() {
  const [param, open, close] = useUrlParam(ALL_PRESETS_PARAM);
  return {
    isOpen: param !== null,
    open: () => {
      open('1');
    },
    close,
  };
}
