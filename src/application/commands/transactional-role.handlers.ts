import * as RoleCommandHandlers from './role-command.handlers';
import * as RoleCommands from './role.commands';
import type { RoleRepositoryPort } from '../ports/role-repository.port';
import type { UserRoleRepositoryPort } from '../ports/user-role-repository.port';
import type { UserDirectoryPort } from '../ports/user-directory.port';
import type { AuthorizationGuard } from '../security/authorization.guard';

export interface TransactionRunner {
  run<T>(operation: () => Promise<T>): Promise<T>;
}

export interface AuthorizationEvents {
  roleChanged(roleKey: string, change: 'created' | 'updated' | 'deleted'): void;
  userRolesChanged(userId: string): void;
}

export class TransactionalCreateRoleHandler
  extends RoleCommandHandlers.CreateRoleHandler
{
  constructor(
    roles: RoleRepositoryPort,
    userRoles: UserRoleRepositoryPort,
    guard: AuthorizationGuard,
    private readonly uow: TransactionRunner,
    private readonly events: AuthorizationEvents,
  ) {
    super(roles, userRoles, guard);
  }
  override execute(command: RoleCommands.CreateRoleCommand) {
    return this.uow.run(async () => {
      const result = await super.execute(command);
      this.events.roleChanged(command.input.key, 'created');
      return result;
    });
  }
}
export class TransactionalUpdateRoleHandler
  extends RoleCommandHandlers.UpdateRoleHandler
{
  constructor(
    roles: RoleRepositoryPort,
    userRoles: UserRoleRepositoryPort,
    guard: AuthorizationGuard,
    private readonly uow: TransactionRunner,
    private readonly events: AuthorizationEvents,
  ) {
    super(roles, userRoles, guard);
  }
  override execute(command: RoleCommands.UpdateRoleCommand) {
    return this.uow.run(async () => {
      const result = await super.execute(command);
      this.events.roleChanged(command.input.key, 'updated');
      return result;
    });
  }
}
export class TransactionalDeleteRoleHandler
  extends RoleCommandHandlers.DeleteRoleHandler
{
  constructor(
    roles: RoleRepositoryPort,
    userRoles: UserRoleRepositoryPort,
    guard: AuthorizationGuard,
    private readonly uow: TransactionRunner,
    private readonly events: AuthorizationEvents,
  ) {
    super(roles, userRoles, guard);
  }
  override execute(command: RoleCommands.DeleteRoleCommand) {
    return this.uow.run(async () => {
      const result = await super.execute(command);
      this.events.roleChanged(command.input.key, 'deleted');
      return result;
    });
  }
}
export class TransactionalAddRolePermissionsHandler
  extends RoleCommandHandlers.AddRolePermissionsHandler
{
  constructor(
    roles: RoleRepositoryPort,
    userRoles: UserRoleRepositoryPort,
    guard: AuthorizationGuard,
    private readonly uow: TransactionRunner,
    private readonly events: AuthorizationEvents,
  ) {
    super(roles, userRoles, guard);
  }
  override execute(command: RoleCommands.AddRolePermissionsCommand) {
    return this.uow.run(async () => {
      const result = await super.execute(command);
      this.events.roleChanged(command.input.key, 'updated');
      return result;
    });
  }
}
export class TransactionalRemoveRolePermissionsHandler
  extends RoleCommandHandlers.RemoveRolePermissionsHandler
{
  constructor(
    roles: RoleRepositoryPort,
    userRoles: UserRoleRepositoryPort,
    guard: AuthorizationGuard,
    private readonly uow: TransactionRunner,
    private readonly events: AuthorizationEvents,
  ) {
    super(roles, userRoles, guard);
  }
  override execute(command: RoleCommands.RemoveRolePermissionsCommand) {
    return this.uow.run(async () => {
      const result = await super.execute(command);
      this.events.roleChanged(command.input.key, 'updated');
      return result;
    });
  }
}
export class TransactionalAssignUserRoleHandler
  extends RoleCommandHandlers.AssignUserRoleHandler
{
  constructor(
    directory: UserDirectoryPort,
    roles: RoleRepositoryPort,
    userRoles: UserRoleRepositoryPort,
    guard: AuthorizationGuard,
    private readonly uow: TransactionRunner,
    private readonly events: AuthorizationEvents,
  ) {
    super(directory, roles, userRoles, guard);
  }
  override execute(command: RoleCommands.AssignUserRoleCommand) {
    return this.uow.run(async () => {
      const result = await super.execute(command);
      this.events.userRolesChanged(result.userId);
      return result;
    });
  }
}

