import type { PortaId } from './mede';
import { portaMicrofone } from './mic';
import { portaMidi } from './midi';
import type { PortaDeEntrada } from './types';

/** A porta de cada entrada. */
export function portaDe(id: PortaId): PortaDeEntrada {
  return id === 'midi' ? portaMidi : portaMicrofone;
}
