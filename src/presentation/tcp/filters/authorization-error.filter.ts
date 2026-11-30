import { DatabaseError } from '@lib-infrastructure/database';
import {
  createGatewayErrorFilter,
  statusFromTable,
} from '@lib-infrastructure/gateway-rpc/worker';
import { ApplicationError } from '../../../application/errors/application-error';
import { DomainError } from '../../../domain/errors/domain-error';

const applicationStatus = statusFromTable({
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  VALIDATION_ERROR: 400,
  USER_NOT_FOUND: 404,
  ROLE_NOT_FOUND: 404,
  PERMISSION_NOT_FOUND: 404,
  ROLE_CONFLICT: 409,
  ROLE_IN_USE: 409,
  DEPENDENCY_UNAVAILABLE: 503,
  DEPENDENCY_FORBIDDEN: 503,
  OPERATION_UNCERTAIN: 502,
});
const domainStatus = statusFromTable(
  {
    SYSTEM_ROLE_PROTECTED: 409,
    DEFAULT_ROLE_PROTECTED: 409,
    LAST_ADMIN_PROTECTED: 409,
  },
  400,
);
export function rpcError(error: unknown) {
  if (error instanceof DomainError)
    return {
      statusCode: domainStatus(error.code),
      code: error.code,
      message: error.message,
    };
  if (error instanceof DatabaseError)
    return { statusCode: 503, code: error.code, message: error.message };
  if (error instanceof ApplicationError)
    return {
      statusCode: applicationStatus(error.code),
      code: error.code,
      message: error.message,
      ...(error.details ? { details: error.details } : {}),
    };
  return undefined;
}
export const AuthorizationErrorFilter = createGatewayErrorFilter({
  service: 'authorization service',
  map: rpcError,
});
