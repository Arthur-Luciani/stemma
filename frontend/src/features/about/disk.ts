import type { DiskUsage } from '../../api/types';
import { strings } from '../../strings';

export interface DiskPart {
  key: 'stems' | 'sources' | 'exports' | 'backups' | 'others' | 'free';
  name: string;
  bytes: number;
}

/** As partes da barra: o que é do Stemma, o resto do disco e o livre. */
export function diskParts(data: DiskUsage): DiskPart[] {
  const used = data.stems_bytes + data.sources_bytes + data.exports_bytes + data.backups_bytes;
  const others = Math.max(0, data.total_bytes - data.free_bytes - used);
  return [
    { key: 'stems', name: strings.disk.stems, bytes: data.stems_bytes },
    { key: 'sources', name: strings.disk.sources, bytes: data.sources_bytes },
    { key: 'exports', name: strings.disk.exports, bytes: data.exports_bytes },
    { key: 'backups', name: strings.about.backups, bytes: data.backups_bytes },
    { key: 'others', name: strings.about.others, bytes: others },
    { key: 'free', name: strings.disk.free, bytes: data.free_bytes },
  ];
}
