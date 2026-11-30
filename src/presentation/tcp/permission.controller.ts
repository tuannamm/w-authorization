import { Controller, Logger, UseFilters } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { MessagePattern } from '@nestjs/microservices';
import {
  CurrentActor,
  GatewayInput,
  NoInput,
  RequestId,
} from '@lib-infrastructure/gateway-rpc/worker';
import type { Actor } from '../../application/security/actor';
import {
  GetPermissionQuery,
  ListPermissionsQuery,
} from '../../application/queries/permission.queries';
import { audited } from './audit';
import { GetPermissionInput } from './dto/inputs';
import { AuthorizationErrorFilter } from './filters/authorization-error.filter';
@Controller()
@UseFilters(AuthorizationErrorFilter)
export class PermissionController {
  private readonly logger = new Logger('Authorization');
  constructor(private readonly queries: QueryBus) {}
  @MessagePattern('authorization.permissions.list')
  @NoInput()
  list(
    @CurrentActor() actor: Actor,
    @RequestId() requestId: string | undefined,
  ) {
    return audited(
      this.logger,
      actor,
      requestId,
      'authorization.permissions.list',
      undefined,
      () => this.queries.execute(new ListPermissionsQuery(actor)),
    );
  }
  @MessagePattern('authorization.permissions.get')
  get(
    @GatewayInput(GetPermissionInput) input: GetPermissionInput,
    @CurrentActor() actor: Actor,
    @RequestId() requestId: string | undefined,
  ) {
    return audited(
      this.logger,
      actor,
      requestId,
      'authorization.permissions.get',
      input.key,
      () =>
        this.queries.execute(new GetPermissionQuery({ key: input.key }, actor)),
    );
  }
}
