import type { CloudLibrary } from '../../api/types';
import { formatBytes } from '../../lib/format';
import { strings } from '../../strings';
import { useDiskUsage } from '../disk/hooks';

/** Quanto das músicas ocupa o PC contra o limite escolhido (só consulta com a tela aberta). */
export function usePcUsage(lib: CloudLibrary) {
  const disk = useDiskUsage(true);
  const used = disk.data?.local_bytes;
  const pct = used === undefined ? 0 : (used / Math.max(1, lib.budget_bytes)) * 100;
  const over = used !== undefined && used > lib.budget_bytes && !lib.budget_suspended;
  const caption =
    used === undefined
      ? '…'
      : strings.cloud.budget.usageOf(formatBytes(used), formatBytes(lib.budget_bytes));
  return { used, pct, over, caption, ready: used !== undefined };
}

/** O Drive inteiro da conta: só tem barra quando o Google informa o limite. */
export function driveUsage(lib: CloudLibrary) {
  const { drive_usage_bytes: used, drive_limit_bytes: limit } = lib;
  if (used === null || limit === null || limit <= 0) return null;
  const pct = (used / limit) * 100;
  return {
    pct,
    caption: strings.cloud.budget.usageOf(formatBytes(used), formatBytes(limit)),
    tone: pct >= 90 ? ('warn' as const) : ('good' as const),
  };
}
