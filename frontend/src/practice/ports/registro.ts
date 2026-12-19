import type { PortaId } from './mede';
import { portaMidi } from './midi';
import type { PortaDeEntrada } from './types';

/** A porta de cada entrada; o microfone entra com a #298. */
export function portaDe(id: PortaId): PortaDeEntrada | undefined {
  return id === 'midi' ? portaMidi : undefined;
}
