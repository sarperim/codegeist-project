import { invoke } from '@forge/bridge';

export async function invokeRpc<T>(
  functionKey: string,
  payload?: Record<string, unknown>
): Promise<T> {
  const result = await invoke<T>(functionKey, payload);
  if (
    result !== null &&
    typeof result === 'object' &&
    'body' in result &&
    Object.keys(result).includes('metadata')
  ) {
    return (result as unknown as { body: T }).body;
  }
  return result as T;
}
