import { BaseEvent, IntegrationEvent } from '@lib-infrastructure/events';
import { IsIn, IsNotEmpty, IsString } from 'class-validator';

export class UserRolesChangedData {
  @IsString() @IsNotEmpty() userId!: string;
}
export class RolesChangedData {
  @IsString() @IsNotEmpty() roleKey!: string;
  @IsIn(['created', 'updated', 'deleted']) change!:
    'created' | 'updated' | 'deleted';
}
export class CatalogSyncedData {}

@IntegrationEvent({
  type: 'authorization',
  action: 'user_roles_changed',
  version: 1,
  data: UserRolesChangedData,
})
export class UserRolesChangedEvent extends BaseEvent<UserRolesChangedData> {}
@IntegrationEvent({
  type: 'authorization',
  action: 'roles_changed',
  version: 1,
  data: RolesChangedData,
})
export class RolesChangedEvent extends BaseEvent<RolesChangedData> {}
@IntegrationEvent({
  type: 'authorization',
  action: 'catalog_synced',
  version: 1,
  data: CatalogSyncedData,
})
export class CatalogSyncedEvent extends BaseEvent<CatalogSyncedData> {}
