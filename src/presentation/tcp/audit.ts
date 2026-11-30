import type { Logger } from '@nestjs/common';
import type { Actor } from '../../application/security/actor';

export async function audited<T>(
  logger: Logger,
  actor: Actor,
  requestId: string | undefined,
  operation: string,
  target: string | undefined,
  action: () => Promise<T>,
): Promise<T> {
  const result = await action();
  logger.log(
    JSON.stringify({
      requestId,
      actor: actor.userId,
      operation,
      target,
      result: 'success',
    }),
  );
  return result;
}
