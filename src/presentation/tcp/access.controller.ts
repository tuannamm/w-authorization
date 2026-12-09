import { Controller, Logger, UseFilters } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { MessagePattern, Payload } from '@nestjs/microservices';
import {
  CurrentActor,
  RequestId,
} from '@lib-infrastructure/gateway-rpc/worker';
import type { Actor } from '../../application/security/actor';
import {
  GetMyAccessQuery,
  ListUsersByPermissionQuery,
  type ListUsersByPermissionResult,
  ResolveAccessQuery,
} from '../../application/queries/access.queries';
import { audited } from './audit';
import {
  HasPermissionInput,
  ResolveAccessInput,
  ListUsersByPermissionInput,
} from './dto/inputs';
import { AuthorizationErrorFilter } from './filters/authorization-error.filter';
@Controller()
@UseFilters(AuthorizationErrorFilter)
export class AccessController {
  private readonly logger = new Logger('Authorization');
  constructor(private readonly queries: QueryBus) {}
  @MessagePattern('authorization.me.access')
  myAccess(
    @CurrentActor() actor: Actor,
    @RequestId() requestId: string | undefined,
  ) {
    return audited(
      this.logger,
      actor,
      requestId,
      'authorization.me.access',
      undefined,
      () => this.queries.execute(new GetMyAccessQuery(actor)),
    );
  }
  @MessagePattern('authorization.access.resolve')
  resolve(@Payload() input: ResolveAccessInput) {
    return this.queries.execute(new ResolveAccessQuery(input.id));
  }
  /**
   * Internal service RPC, with no gateway route. Returns stored assignments only,
   * ordered by userId; cursor is the exclusive last userId from the previous page.
   * Users without assignments inherit member permissions but are not returned.
   * When member grants this permission, includesUnassignedDefaultMembers is true:
   * explicitly assigned members are returned, but the list omits unassigned members.
   * Does not consult Keycloak or filter locked/deleted accounts.
   */
  @MessagePattern('authorization.users.listByPermission')
  listByPermission(
    @Payload() input: ListUsersByPermissionInput,
  ): Promise<ListUsersByPermissionResult> {
    return this.queries.execute(new ListUsersByPermissionQuery(input));
  }
  @MessagePattern('authorization.users.hasPermission')
  async hasPermission(@Payload() input: HasPermissionInput): Promise<{ allowed: boolean }> {
    const access = await this.queries.execute(new ResolveAccessQuery(input.userId));
    return { allowed: access.permissions.includes(input.permission) };
  }
}
