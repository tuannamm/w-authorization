import {
  ApplicationError,
  type ErrorCode,
} from '../../../application/errors/application-error';

/**
 * Maps the shared repository's duplicate-key signal to a stable application error;
 * every other storage failure is already sanitized by MongoDBRepository.execute.
 */
export async function guardConflict<T>(
  operation: () => Promise<T>,
  code: Extract<ErrorCode, 'ROLE_CONFLICT'>,
  message: string,
): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if ((error as { code?: string })?.code === 'DATABASE_CONFLICT')
      throw new ApplicationError(code, message);
    throw error;
  }
}

/** Duplicate-key races abort MongoDB transactions, so retry the whole transaction. */
export function retryDuplicateInTransaction(
  error: unknown,
  inTransaction: boolean,
): void {
  if (inTransaction && (error as { code?: number })?.code === 11000) {
    const retry = new Error('Concurrent write');
    Object.defineProperty(retry, 'errorLabels', {
      value: ['TransientTransactionError'],
    });
    throw retry;
  }
}
