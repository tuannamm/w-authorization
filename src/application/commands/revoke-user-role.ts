import {
  ADMIN_ROLE_KEY,
  DEFAULT_ROLE_KEY,
} from '../../domain/catalog/default-roles';
import { assertNotLastAdmin } from '../../domain/policies/access.policy';
import type { UserRoleRepositoryPort } from '../ports/user-role-repository.port';

export async function revokeUserRole(
  roles: UserRoleRepositoryPort,
  userId: string,
) {
  await assertCanRevokeUserRole(roles, userId);
  // Removing an assignment restores the default member role.
  return roles.removeByUserId(userId);
}

export async function assertCanRevokeUserRole(
  roles: UserRoleRepositoryPort,
  userId: string,
): Promise<void> {
  const current = await roles.findByUserId(userId);
  if (current)
    assertNotLastAdmin(
      current.roleKey,
      DEFAULT_ROLE_KEY,
      await roles.countByRole(ADMIN_ROLE_KEY),
    );
}
