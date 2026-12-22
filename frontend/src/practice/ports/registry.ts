import type { PortId } from './measures';
import { micPort } from './mic';
import { midiPort } from './midi';
import type { InputPort } from './types';

/** A porta de cada entrada. */
export function portById(id: PortId): InputPort {
  return id === 'midi' ? midiPort : micPort;
}
