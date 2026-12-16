import { CanRevokeRoleController } from './can-revoke-role.controller';
import type { UserRoleRepositoryPort } from '../../application/ports/user-role-repository.port';

it('checks the last-admin policy without modifying an assignment', async () => {
  const roles = {
    findByUserId: jest.fn().mockResolvedValue({ roleKey: 'admin' }),
    countByRole: jest.fn().mockResolvedValue(1),
    removeByUserId: jest.fn(),
  };
  const controller = new CanRevokeRoleController(
    roles as unknown as UserRoleRepositoryPort,
  );
  expect(await controller.canRevoke({ userId: 'u' })).toEqual({
    ok: false,
    reason: 'LAST_ADMIN_PROTECTED',
  });
  roles.countByRole.mockResolvedValue(2);
  expect(await controller.canRevoke({ userId: 'u' })).toEqual({ ok: true });
  roles.findByUserId.mockResolvedValue(null);
  expect(await controller.canRevoke({ userId: 'u' })).toEqual({ ok: true });
  expect(roles.removeByUserId).not.toHaveBeenCalled();
});
