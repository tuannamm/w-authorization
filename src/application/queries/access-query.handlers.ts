import type { RoleRepositoryPort } from '../ports/role-repository.port';
import type { UserRoleRepositoryPort } from '../ports/user-role-repository.port';
import { CATALOG_KEYS } from '../../domain/catalog/permission-catalog';
import { DEFAULT_ROLE_KEY } from '../../domain/catalog/default-roles';
import { resolveEffectiveAccess } from '../../domain/policies/access.policy';
import { ApplicationError } from '../errors/application-error';
import type { AccessResolver } from '../security/access-resolver';
import { AuthorizationGuard } from '../security/authorization.guard';
import {
  GetMyAccessQuery,
  GetUserAccessQuery,
  ResolveAccessQuery,
  ListUsersByPermissionQuery,
  type ListUsersByPermissionResult,
} from './access.queries';

export class GetUserAccessHandler {
  constructor(
    private readonly access: AccessResolver,
    private readonly guard: AuthorizationGuard,
  ) {}
  async execute({ input, actor }: GetUserAccessQuery) {
    await this.guard.require(actor, 'roles:read');
    const result = await this.access.resolve(input.userId);
    if (result.role === null)
      throw new ApplicationError('USER_NOT_FOUND', 'User not found');
    return result;
  }
}

/** `/me/access` needs no permission, only a trusted identity. */
export class GetMyAccessHandler {
  constructor(
    private readonly access: AccessResolver,
    private readonly guard: AuthorizationGuard,
  ) {}
  async execute({ actor }: GetMyAccessQuery) {
    this.guard.authenticated(actor);
    return this.access.resolve(actor.userId);
  }
}

export class ResolveAccessHandler {
  constructor(private readonly access: AccessResolver) {}
  /** Unknown or locked account => `permissions: []` (fail closed, not an error). */
  execute({ userId }: ResolveAccessQuery) {
    return this.access.resolve(userId);
  }
}

export class ListUsersByPermissionHandler {
  constructor(
    private readonly roles: RoleRepositoryPort,
    private readonly userRoles: UserRoleRepositoryPort,
  ) {}
  async execute({
    input,
  }: ListUsersByPermissionQuery): Promise<ListUsersByPermissionResult> {
    if (!CATALOG_KEYS.includes(input.permission))
      return { userIds: [], nextCursor: null };
    const roleKeys = (await this.roles.list())
      .filter((role) =>
        resolveEffectiveAccess('', role).permissions.includes(input.permission),
      )
      .map((role) => role.key);
    const limit = input.limit ?? 200;
    const ids = await this.userRoles.listUserIdsByRoles(
      roleKeys,
      limit + 1,
      input.cursor,
    );
    const userIds = ids.slice(0, limit);
    return {
      userIds,
      nextCursor: ids.length > limit ? userIds[userIds.length - 1] : null,
      ...(roleKeys.includes(DEFAULT_ROLE_KEY)
        ? { includesUnassignedDefaultMembers: true as const }
        : {}),
    };
  }
}
