import { invoke } from '@forge/bridge';

export async function invokeHub<T>(
  functionKey: string,
  payload?: Record<string, unknown>
): Promise<T> {
  const res = (await invoke(functionKey, payload)) as T | { payload?: T; body?: T };
  if (res && typeof res === 'object' && 'payload' in res && res.payload !== undefined) {
    return res.payload;
  }
  return res as T;
}

export function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}
