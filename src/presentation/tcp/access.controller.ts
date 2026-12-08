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
  ResolveAccessQuery,
} from '../../application/queries/access.queries';
import { audited } from './audit';
import { HasPermissionInput, ResolveAccessInput } from './dto/inputs';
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
  @MessagePattern('authorization.users.hasPermission')
  async hasPermission(@Payload() input: HasPermissionInput): Promise<{ allowed: boolean }> {
    const access = await this.queries.execute(new ResolveAccessQuery(input.userId));
    return { allowed: access.permissions.includes(input.permission) };
  }
}
