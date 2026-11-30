import {
  Inject,
  Injectable,
  Logger,
  Optional,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import type { PermissionRepositoryPort } from '../application/ports/permission-repository.port';
import type { RoleRepositoryPort } from '../application/ports/role-repository.port';
import type { SeedGrantRepositoryPort } from '../application/ports/seed-grant-repository.port';
import type { UserRoleRepositoryPort } from '../application/ports/user-role-repository.port';
import {
  ADMIN_ROLE_KEY,
  SEED_GRANTS,
  SEED_ROLES,
} from '../domain/catalog/default-roles';
import { PERMISSION_CATALOG } from '../domain/catalog/permission-catalog';
import {
  PERMISSION_REPOSITORY,
  ROLE_REPOSITORY,
  SEED_GRANT_REPOSITORY,
  USER_ROLE_REPOSITORY,
} from './tokens';

export const BOOTSTRAP_ACTOR = 'bootstrap';

/**
 * Runs at every start. Idempotent, so it is safe when several replicas boot together:
 * 1. catalog in code -> `permissions` collection; keys that left the code are
 *    removed there and pulled from every role (so a role never holds a dead key);
 * 2. the three seed roles are written only when missing (admin edits survive);
 * 3. one-time seed grants add keys to roles that already exist, once per grant id;
 *    later admin edits are never overwritten;
 * 4. BOOTSTRAP_ADMIN_USER_ID is promoted to admin (also the way to recover from
 *    a lost last admin: set the variable and restart).
 */
@Injectable()
export class RbacSeeder implements OnApplicationBootstrap {
  private readonly logger = new Logger('RbacSeeder');
  constructor(
    @Inject(PERMISSION_REPOSITORY)
    private readonly permissions: PermissionRepositoryPort,
    @Inject(ROLE_REPOSITORY) private readonly roles: RoleRepositoryPort,
    @Inject(USER_ROLE_REPOSITORY)
    private readonly userRoles: UserRoleRepositoryPort,
    @Inject(SEED_GRANT_REPOSITORY)
    private readonly seedGrants: SeedGrantRepositoryPort,
    // Not a DI token: @Optional lets Nest pass undefined so the env default applies.
    @Optional()
    private readonly bootstrapAdminUserId: string | undefined = process.env
      .BOOTSTRAP_ADMIN_USER_ID,
  ) {}

  onApplicationBootstrap() {
    return this.seed();
  }

  async seed() {
    const removed = await this.permissions.sync(PERMISSION_CATALOG);
    if (removed.length) {
      await this.roles.pullPermissionsEverywhere(removed);
      this.logger.warn(
        `Permissions removed from the catalog and from all roles: ${removed.join(', ')}`,
      );
    }
    for (const role of SEED_ROLES) await this.roles.insertIfMissing(role);
    await this.applySeedGrants();

    const adminId = this.bootstrapAdminUserId?.trim();
    if (!adminId) return;
    const current = await this.userRoles.findByUserId(adminId);
    if (current?.roleKey !== ADMIN_ROLE_KEY)
      await this.userRoles.assign(adminId, ADMIN_ROLE_KEY, BOOTSTRAP_ACTOR);
  }

  /**
   * Apply first, record after: if the process dies in between, the grant is simply
   * applied again at the next boot ($addToSet is idempotent), never lost. Replicas
   * booting together may all apply it, but only one record is written.
   */
  private async applySeedGrants() {
    for (const grant of SEED_GRANTS) {
      if (await this.seedGrants.isApplied(grant.id)) continue;
      const role = await this.roles.addPermissions(grant.roleKey, [
        ...grant.permissionKeys,
      ]);
      if (!role)
        this.logger.warn(
          `Seed grant ${grant.id}: role "${grant.roleKey}" is missing or system; nothing to add`,
        );
      await this.seedGrants.record(grant.id);
    }
  }
}
