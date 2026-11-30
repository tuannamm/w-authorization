import { Controller, Logger, UseFilters } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { MessagePattern } from '@nestjs/microservices';
import {
  CurrentActor,
  GatewayInput,
  NoInput,
  RequestId,
} from '@lib-infrastructure/gateway-rpc/worker';
import type { Actor } from '../../application/security/actor';
import * as Commands from '../../application/commands/role.commands';
import * as Queries from '../../application/queries/role.queries';
import { audited } from './audit';
import {
  AddRolePermissionsInput,
  CreateRoleInput,
  DeleteRoleInput,
  GetRoleInput,
  ListRoleUsersInput,
  RemoveRolePermissionsInput,
  UpdateRoleInput,
} from './dto/inputs';
import { AuthorizationErrorFilter } from './filters/authorization-error.filter';
@Controller()
@UseFilters(AuthorizationErrorFilter)
export class RoleController {
  private readonly logger = new Logger('Authorization');
  constructor(
    private readonly commands: CommandBus,
    private readonly queries: QueryBus,
  ) {}
  @MessagePattern('authorization.roles.list')
  @NoInput()
  list(
    @CurrentActor() actor: Actor,
    @RequestId() requestId: string | undefined,
  ) {
    return audited(
      this.logger,
      actor,
      requestId,
      'authorization.roles.list',
      undefined,
      () => this.queries.execute(new Queries.ListRolesQuery(actor)),
    );
  }
  @MessagePattern('authorization.roles.get')
  get(
    @GatewayInput(GetRoleInput) input: GetRoleInput,
    @CurrentActor() actor: Actor,
    @RequestId() requestId: string | undefined,
  ) {
    return audited(
      this.logger,
      actor,
      requestId,
      'authorization.roles.get',
      input.key,
      () =>
        this.queries.execute(
          new Queries.GetRoleQuery({ key: input.key }, actor),
        ),
    );
  }
  @MessagePattern('authorization.roles.listUsers')
  listUsers(
    @GatewayInput(ListRoleUsersInput) input: ListRoleUsersInput,
    @CurrentActor() actor: Actor,
    @RequestId() requestId: string | undefined,
  ) {
    return audited(
      this.logger,
      actor,
      requestId,
      'authorization.roles.listUsers',
      input.key,
      () =>
        this.queries.execute(
          new Queries.ListRoleUsersQuery(
            { key: input.key, page: input.page, limit: input.limit },
            actor,
          ),
        ),
    );
  }
  @MessagePattern('authorization.roles.create')
  create(
    @GatewayInput(CreateRoleInput) input: CreateRoleInput,
    @CurrentActor() actor: Actor,
    @RequestId() requestId: string | undefined,
  ) {
    return audited(
      this.logger,
      actor,
      requestId,
      'authorization.roles.create',
      input.key,
      () =>
        this.commands.execute(
          new Commands.CreateRoleCommand({ ...input }, actor),
        ),
    );
  }
  @MessagePattern('authorization.roles.update')
  update(
    @GatewayInput(UpdateRoleInput) input: UpdateRoleInput,
    @CurrentActor() actor: Actor,
    @RequestId() requestId: string | undefined,
  ) {
    const { key, ...patch } = input;
    return audited(
      this.logger,
      actor,
      requestId,
      'authorization.roles.update',
      key,
      () =>
        this.commands.execute(
          new Commands.UpdateRoleCommand({ key, patch }, actor),
        ),
    );
  }
  @MessagePattern('authorization.roles.delete')
  delete(
    @GatewayInput(DeleteRoleInput) input: DeleteRoleInput,
    @CurrentActor() actor: Actor,
    @RequestId() requestId: string | undefined,
  ) {
    return audited(
      this.logger,
      actor,
      requestId,
      'authorization.roles.delete',
      input.key,
      () =>
        this.commands.execute(
          new Commands.DeleteRoleCommand({ key: input.key }, actor),
        ),
    );
  }
  @MessagePattern('authorization.roles.addPermissions')
  addPermissions(
    @GatewayInput(AddRolePermissionsInput) input: AddRolePermissionsInput,
    @CurrentActor() actor: Actor,
    @RequestId() requestId: string | undefined,
  ) {
    return audited(
      this.logger,
      actor,
      requestId,
      'authorization.roles.addPermissions',
      input.key,
      () =>
        this.commands.execute(
          new Commands.AddRolePermissionsCommand(
            { key: input.key, permissionKeys: input.permissionKeys },
            actor,
          ),
        ),
    );
  }
  @MessagePattern('authorization.roles.removePermissions')
  removePermissions(
    @GatewayInput(RemoveRolePermissionsInput) input: RemoveRolePermissionsInput,
    @CurrentActor() actor: Actor,
    @RequestId() requestId: string | undefined,
  ) {
    return audited(
      this.logger,
      actor,
      requestId,
      'authorization.roles.removePermissions',
      input.key,
      () =>
        this.commands.execute(
          new Commands.RemoveRolePermissionsCommand(
            { key: input.key, permissionKeys: input.permissionKeys },
            actor,
          ),
        ),
    );
  }
}
