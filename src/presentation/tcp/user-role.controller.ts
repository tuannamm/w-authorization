import { Controller, Logger, UseFilters } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { MessagePattern } from '@nestjs/microservices';
import {
  CurrentActor,
  GatewayInput,
  RequestId,
} from '@lib-infrastructure/gateway-rpc/worker';
import type { Actor } from '../../application/security/actor';
import { AssignUserRoleCommand } from '../../application/commands/role.commands';
import { GetUserAccessQuery } from '../../application/queries/access.queries';
import { GetUserRoleQuery } from '../../application/queries/role.queries';
import { audited } from './audit';
import {
  AssignUserRoleInput,
  GetUserAccessInput,
  GetUserRoleInput,
} from './dto/inputs';
import { AuthorizationErrorFilter } from './filters/authorization-error.filter';
@Controller()
@UseFilters(AuthorizationErrorFilter)
export class UserRoleController {
  private readonly logger = new Logger('Authorization');
  constructor(
    private readonly commands: CommandBus,
    private readonly queries: QueryBus,
  ) {}
  @MessagePattern('authorization.users.getRole')
  getRole(
    @GatewayInput(GetUserRoleInput) input: GetUserRoleInput,
    @CurrentActor() actor: Actor,
    @RequestId() requestId: string | undefined,
  ) {
    return audited(
      this.logger,
      actor,
      requestId,
      'authorization.users.getRole',
      input.id,
      () =>
        this.queries.execute(new GetUserRoleQuery({ userId: input.id }, actor)),
    );
  }
  @MessagePattern('authorization.users.assignRole')
  assignRole(
    @GatewayInput(AssignUserRoleInput) input: AssignUserRoleInput,
    @CurrentActor() actor: Actor,
    @RequestId() requestId: string | undefined,
  ) {
    return audited(
      this.logger,
      actor,
      requestId,
      'authorization.users.assignRole',
      input.id,
      () =>
        this.commands.execute(
          new AssignUserRoleCommand(
            { userId: input.id, roleKey: input.roleKey },
            actor,
          ),
        ),
    );
  }
  @MessagePattern('authorization.users.getAccess')
  getAccess(
    @GatewayInput(GetUserAccessInput) input: GetUserAccessInput,
    @CurrentActor() actor: Actor,
    @RequestId() requestId: string | undefined,
  ) {
    return audited(
      this.logger,
      actor,
      requestId,
      'authorization.users.getAccess',
      input.id,
      () =>
        this.queries.execute(
          new GetUserAccessQuery({ userId: input.id }, actor),
        ),
    );
  }
}
