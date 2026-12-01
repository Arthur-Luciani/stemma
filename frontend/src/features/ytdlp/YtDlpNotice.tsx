import aboutStyles from '../about/About.module.css';
import { strings } from '../../strings';
import { Spinner } from '../../ui/Spinner';
import { useYtDlpNotice } from './hooks';

/** Desktop: chip na topbar, ao lado do aviso de versão nova do Stemma. */
export function YtDlpChip() {
  const notice = useYtDlpNotice();
  if (!notice.show) return null;
  return (
    <button
      type="button"
      className={aboutStyles.chip}
      disabled={!notice.canStart}
      onClick={notice.start}
    >
      <span className={aboutStyles.chipInner}>
        {notice.running ? (
          <Spinner size={18} />
        ) : (
          <span className={aboutStyles.dot} aria-hidden="true" />
        )}
        {notice.running ? strings.ytdlp.updatingShort : strings.ytdlp.update}
      </span>
    </button>
  );
}
