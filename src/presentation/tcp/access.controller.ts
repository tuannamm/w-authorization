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
  GetMyAccessQuery,
  ResolveAccessQuery,
} from '../../application/queries/access.queries';
import { audited } from './audit';
import { ResolveAccessInput } from './dto/inputs';
import { AuthorizationErrorFilter } from './filters/authorization-error.filter';
@Controller()
@UseFilters(AuthorizationErrorFilter)
export class AccessController {
  private readonly logger = new Logger('Authorization');
  constructor(private readonly queries: QueryBus) {}
  @MessagePattern('authorization.me.access')
  @NoInput()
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
  resolve(@GatewayInput(ResolveAccessInput) input: ResolveAccessInput) {
    return this.queries.execute(new ResolveAccessQuery(input.id));
  }
}
