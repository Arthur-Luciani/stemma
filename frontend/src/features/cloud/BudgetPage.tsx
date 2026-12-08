import { useState, type FormEvent } from 'react';

import { useGoBack } from '../../app/useGoBack';
import { useIsDesktop } from '../../ui/useMediaQuery';
import { strings } from '../../strings';
import { Button } from '../../ui/Button';
import { Spinner } from '../../ui/Spinner';
import { TextField } from '../../ui/TextField';
import { useToast } from '../../ui/toastContext';
import styles from './Cloud.module.css';
import { CloudBackdrop } from './CloudPage';
import { useCloud, useSetCloudBudget } from './hooks';

/** GB decimal, como o `formatBytes` mostra em todo o app. */
const GB = 1_000_000_000;
const PRESETS_GB = [1, 2, 5, 10, 20, 50];
const MAX_GB = 100_000;

/** Aceita `2`, `2,5` e `2.5`; vazio ou fora de 1–100000 vira `null`. */
function parseGb(text: string): number | null {
  const value = Number(text.trim().replace(',', '.'));
  if (!Number.isFinite(value) || value < 1 || value > MAX_GB) return null;
  return Math.round(value * GB);
}

/**
 * `/nuvem/orcamento` (#175): o limite de espaço que as músicas ocupam no PC. Tela própria com URL
 * (o back do Android volta para `/nuvem`); no PC é uma troca de tela dentro do painel da nuvem.
 */
export function BudgetPage() {
  const goBack = useGoBack('/nuvem');
  const isDesktop = useIsDesktop();
  const t = strings.cloud.budget;
  if (isDesktop) return <CloudBackdrop />;
  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <Button
          variant="ghost"
          icon="chevron_left"
          iconOnly
          label={strings.cloud.title}
          onClick={goBack}
        />
        <h1 className={styles.title}>{t.editTitle}</h1>
      </header>
      <div className={styles.content}>
        <BudgetContent />
      </div>
    </div>
  );
}

/** O formulário do limite, igual na tela cheia do celular e no painel do PC. */
export function BudgetContent() {
  const goBack = useGoBack('/nuvem');
  const { data } = useCloud();
  return data ? <BudgetForm current={data.library.budget_bytes} onDone={goBack} /> : <Spinner />;
}

function BudgetForm({ current, onDone }: { current: number; onDone: () => void }) {
  const t = strings.cloud.budget;
  const [text, setText] = useState(String(Math.round((current / GB) * 10) / 10).replace('.', ','));
  const save = useSetCloudBudget();
  const toast = useToast();
  const bytes = parseGb(text);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (bytes === null || save.isPending) return;
    save.mutate(bytes, {
      onSuccess: () => {
        toast.show({ tone: 'good', message: t.saved });
        onDone();
      },
    });
  };

  return (
    <form className={styles.card} onSubmit={submit} noValidate>
      <p className={styles.text}>{t.editHint}</p>
      <div className={styles.presets} role="group" aria-label={t.editTitle}>
        {PRESETS_GB.map((gb) => (
          <Button
            key={gb}
            type="button"
            size="sm"
            variant={bytes === gb * GB ? 'primary' : 'secondary'}
            aria-pressed={bytes === gb * GB}
            onClick={() => {
              setText(String(gb));
            }}
          >
            {t.preset(gb)}
          </Button>
        ))}
      </div>
      <TextField
        label={t.custom}
        inputMode="decimal"
        autoComplete="off"
        value={text}
        aria-invalid={bytes === null}
        onChange={(event) => {
          setText(event.target.value);
        }}
      />
      {bytes === null && (
        <p className={styles.muted} role="alert">
          {t.invalid}
        </p>
      )}
      <Button
        type="submit"
        variant="primary"
        size="lg"
        block
        disabled={bytes === null || save.isPending}
      >
        {t.save}
      </Button>
    </form>
  );
}
