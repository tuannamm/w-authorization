import { Inject, Injectable } from '@nestjs/common';
import { UnitOfWork } from '@lib-infrastructure/database';
import { EventBus } from '@nestjs/cqrs';
import type { PermissionRepositoryPort } from '../application/ports/permission-repository.port';
import type { RoleRepositoryPort } from '../application/ports/role-repository.port';
import type { SeedGrantRepositoryPort } from '../application/ports/seed-grant-repository.port';
import type { UserRoleRepositoryPort } from '../application/ports/user-role-repository.port';
import { resolveEffectiveAccess } from '../domain/policies/access.policy';
import {
  CatalogSyncedEvent,
  UserRolesChangedEvent,
} from '../infrastructure/events/authorization.events';
import { RbacSeeder } from './rbac.seeder';
import {
  PERMISSION_REPOSITORY,
  ROLE_REPOSITORY,
  SEED_GRANT_REPOSITORY,
  USER_ROLE_REPOSITORY,
} from './tokens';

@Injectable()
export class TransactionalRbacSeeder extends RbacSeeder {
  constructor(
    @Inject(PERMISSION_REPOSITORY)
    private readonly catalog: PermissionRepositoryPort,
    @Inject(ROLE_REPOSITORY) private readonly roleStore: RoleRepositoryPort,
    @Inject(USER_ROLE_REPOSITORY)
    private readonly assignments: UserRoleRepositoryPort,
    @Inject(SEED_GRANT_REPOSITORY) grants: SeedGrantRepositoryPort,
    private readonly uow: UnitOfWork,
    private readonly events: EventBus,
  ) {
    super(catalog, roleStore, assignments, grants);
  }

  override seed() {
    return this.uow.run(async () => {
      const beforeCatalog = (await this.catalog.list()).map(
        (permission) => permission.key,
      );
      const beforeRoles = await this.roleStore.list();
      const adminId = process.env.BOOTSTRAP_ADMIN_USER_ID?.trim();
      const beforeAdmin = adminId
        ? await this.assignments.findByUserId(adminId)
        : null;
      await super.seed();
      const afterCatalog = (await this.catalog.list()).map(
        (permission) => permission.key,
      );
      const afterRoles = await this.roleStore.list();
      const effective = (roles: typeof beforeRoles, catalog: string[]) =>
        JSON.stringify(
          roles
            .map((role) => [
              role.key,
              resolveEffectiveAccess('', role, catalog).permissions,
            ])
            .filter(([, permissions]) => permissions.length),
        );
      if (
        effective(beforeRoles, beforeCatalog) !==
        effective(afterRoles, afterCatalog)
      ) {
        this.events.publish(new CatalogSyncedEvent({}));
      }
      if (
        adminId &&
        beforeAdmin?.roleKey !==
          (await this.assignments.findByUserId(adminId))?.roleKey
      ) {
        this.events.publish(new UserRolesChangedEvent({ userId: adminId }));
      }
    });
  }
}
