import { Navigate, useLocation, useParams } from 'react-router';

import { sessionPath } from '../lib/session';

/**
 * `/sessions/:id/mix` era o mixer: desde a #92 a tela da música é uma só (`/sessions/:id`).
 * Links antigos, favoritos e o bundle velho do PWA caem aqui, com a mesma query (`?view=` etc.).
 */
export function LegacyMixRedirect() {
  const { id = '' } = useParams();
  const { search, hash } = useLocation();
  return <Navigate to={{ pathname: sessionPath(id), search, hash }} replace />;
}
