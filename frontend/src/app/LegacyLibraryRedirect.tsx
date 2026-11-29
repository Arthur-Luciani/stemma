import { Navigate, useLocation } from 'react-router';

/** `/sessions` era a Biblioteca: links e favoritos antigos vão para `/` com a mesma busca. */
export function LegacyLibraryRedirect() {
  const { search } = useLocation();
  return <Navigate to={{ pathname: '/', search }} replace />;
}
