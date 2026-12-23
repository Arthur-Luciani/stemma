/** Quanto esperar o PC (ms): com ele fora do ar, a conexão pode ficar minutos pendurada. */
export const PC_TIMEOUT_MS = 8000;

/** Pede algo ao PC com prazo; quem desiste antes aborta o mesmo `abort`. */
export async function askPc<T>(
  abort: AbortController,
  request: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const timeout = setTimeout(() => {
    abort.abort(new DOMException('O PC não respondeu.', 'TimeoutError'));
  }, PC_TIMEOUT_MS);
  try {
    return await request(abort.signal);
  } finally {
    clearTimeout(timeout);
  }
}
