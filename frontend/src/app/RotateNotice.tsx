import { strings } from '../strings';
import { Icon } from '../ui/Icon';
import { ROTATE_QUERY, useMediaQuery } from '../ui/useMediaQuery';
import styles from './RotateNotice.module.css';

/**
 * Aviso de tela cheia para o celular deitado (#201). O app é só em pé: o manifesto do PWA trava
 * a orientação no Android instalado; onde a trava não vale (iPhone e qualquer navegador), este
 * aviso cobre a tela até virar o celular. Desktop e tablet (altura ≥ 600px) não são afetados.
 */
export function RotateNotice() {
  if (!useMediaQuery(ROTATE_QUERY)) return null;
  return (
    <div className={styles.notice} role="alert">
      <Icon name="screen_rotation" className={styles.icon} />
      <h1 className={styles.title}>{strings.rotate.title}</h1>
      <p className={styles.text}>{strings.rotate.text}</p>
    </div>
  );
}
