import type { PortId } from '../../practice/ports/measures';

/** O ícone de cada entrada: o Bluetooth do MIDI e o microfone, em traço como os do app. */
export function PortIcon({ port, size = 22 }: { port: PortId; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      aria-hidden="true"
      focusable="false"
    >
      {port === 'midi' ? (
        <path d="M7 7l10 10-5 4V3l5 4L7 17" />
      ) : (
        <>
          <rect x="9" y="3" width="6" height="11" />
          <path d="M5 11c0 4 3 6 7 6s7-2 7-6M12 17v4M8 21h8" />
        </>
      )}
    </svg>
  );
}
