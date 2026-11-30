import { findHandlersMissingInput } from '@lib-infrastructure/gateway-rpc/worker';
import { AccessController } from './access.controller';
import { PermissionController } from './permission.controller';
import { RoleController } from './role.controller';
import { UserRoleController } from './user-role.controller';
import {
  PATTERN_HANDLER_METADATA,
  PATTERN_METADATA,
} from '@nestjs/microservices/constants';
import { PatternHandler } from '@nestjs/microservices/enums/pattern-handler.enum';

it('covers every expected message handler with a valid input declaration', () => {
  const controllers = [
    AccessController,
    PermissionController,
    RoleController,
    UserRoleController,
  ];
  expect(findHandlersMissingInput(controllers)).toEqual([]);
  const patterns = controllers
    .flatMap(({ prototype }) =>
      Object.getOwnPropertyNames(prototype).flatMap((key) => {
        const handler = Reflect.get(prototype, key);
        return Reflect.getMetadata(PATTERN_HANDLER_METADATA, handler) ===
          PatternHandler.MESSAGE
          ? Reflect.getMetadata(PATTERN_METADATA, handler)
          : [];
      }),
    )
    .sort();
  expect(patterns).toEqual([
    'authorization.access.resolve',
    'authorization.me.access',
    'authorization.permissions.get',
    'authorization.permissions.list',
    'authorization.roles.addPermissions',
    'authorization.roles.create',
    'authorization.roles.delete',
    'authorization.roles.get',
    'authorization.roles.list',
    'authorization.roles.listUsers',
    'authorization.roles.removePermissions',
    'authorization.roles.update',
    'authorization.users.assignRole',
    'authorization.users.getAccess',
    'authorization.users.getRole',
  ]);
});
