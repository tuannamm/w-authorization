import {
  findGatewayRpcIssues,
  readPayloadParams,
} from '@lib-infrastructure/gateway-rpc/worker';
import { AccessController } from './access.controller';
import { CanRevokeRoleController } from './can-revoke-role.controller';
import { PermissionController } from './permission.controller';
import { RoleController } from './role.controller';
import { UserRoleController } from './user-role.controller';
import {
  AddRolePermissionsInput,
  AssignUserRoleInput,
  CreateRoleInput,
  DeleteRoleInput,
  GetPermissionInput,
  GetRoleInput,
  GetUserAccessInput,
  GetUserRoleInput,
  HasPermissionInput,
  CanRevokeRoleInput,
  ListUsersByPermissionInput,
  ListRoleUsersInput,
  RemoveRolePermissionsInput,
  ResolveAccessInput,
  UpdateRoleInput,
} from './dto/inputs';
import {
  PATTERN_HANDLER_METADATA,
  PATTERN_METADATA,
} from '@nestjs/microservices/constants';
import { PatternHandler } from '@nestjs/microservices/enums/pattern-handler.enum';

const EXPECTED_INPUT_HANDLERS: Record<string, new () => object> = {
  'authorization.access.resolve': ResolveAccessInput,
  'authorization.permissions.get': GetPermissionInput,
  'authorization.roles.get': GetRoleInput,
  'authorization.roles.listUsers': ListRoleUsersInput,
  'authorization.roles.create': CreateRoleInput,
  'authorization.roles.update': UpdateRoleInput,
  'authorization.roles.delete': DeleteRoleInput,
  'authorization.roles.addPermissions': AddRolePermissionsInput,
  'authorization.roles.removePermissions': RemoveRolePermissionsInput,
  'authorization.users.getRole': GetUserRoleInput,
  'authorization.users.assignRole': AssignUserRoleInput,
  'authorization.users.getAccess': GetUserAccessInput,
  'authorization.users.hasPermission': HasPermissionInput,
  'authorization.users.canRevokeRole': CanRevokeRoleInput,
  'authorization.users.listByPermission': ListUsersByPermissionInput,
};

const EXPECTED_NO_INPUT_PATTERNS = [
  'authorization.me.access',
  'authorization.permissions.list',
  'authorization.roles.list',
] as const;

it('covers every expected message handler against explicit per-pattern @Payload and no-input inventory', () => {
  const controllers = [
    AccessController,
    CanRevokeRoleController,
    PermissionController,
    RoleController,
    UserRoleController,
  ];
  expect(findGatewayRpcIssues(controllers)).toEqual([]);

  const discovered = new Map<string, ReturnType<typeof readPayloadParams>>();
  for (const controller of controllers) {
    const prototype = controller.prototype as unknown as Record<string, object>;
    for (const key of Object.getOwnPropertyNames(prototype)) {
      if (key === 'constructor') continue;
      const handler = prototype[key];
      if (
        typeof handler !== 'function' ||
        Reflect.getMetadata(PATTERN_HANDLER_METADATA, handler) !==
          PatternHandler.MESSAGE
      )
        continue;
      const patterns = (Reflect.getMetadata(PATTERN_METADATA, handler) ??
        []) as string[];
      const payloadParams = readPayloadParams(prototype, key);
      for (const pattern of patterns) {
        expect(discovered.has(pattern)).toBe(false);
        discovered.set(pattern, payloadParams);
      }
    }
  }

  expect([...discovered.keys()].sort()).toEqual(
    [
      ...Object.keys(EXPECTED_INPUT_HANDLERS),
      ...EXPECTED_NO_INPUT_PATTERNS,
    ].sort(),
  );

  for (const [pattern, expectedDto] of Object.entries(
    EXPECTED_INPUT_HANDLERS,
  )) {
    const params = discovered.get(pattern) ?? [];
    expect({ pattern, count: params.length }).toEqual({ pattern, count: 1 });
    expect({
      pattern,
      data: params[0].data,
      metatype: params[0].metatype,
    }).toEqual({
      pattern,
      data: undefined,
      metatype: expectedDto,
    });
  }

  for (const pattern of EXPECTED_NO_INPUT_PATTERNS) {
    const params = discovered.get(pattern) ?? [];
    expect({ pattern, count: params.length }).toEqual({ pattern, count: 0 });
  }
});
