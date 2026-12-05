import { useCallback } from 'react';

import { useUrlParam } from '../../app/useUrlParam';
import { SECTION_CREATE, SECTION_EDIT, SECTION_EDIT_PARAM } from './views';

/** O diálogo do nome (criar) ou de editar, na URL (`?trecho=novo` ou `?trecho=1`). */
export function useSectionDialogs() {
  const [value, set, close] = useUrlParam(SECTION_EDIT_PARAM);
  const openNew = useCallback(() => {
    set(SECTION_CREATE);
  }, [set]);
  const openEdit = useCallback(() => {
    set(SECTION_EDIT);
  }, [set]);
  return { value, openNew, openEdit, close };
}
