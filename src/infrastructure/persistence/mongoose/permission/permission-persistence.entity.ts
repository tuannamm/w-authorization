import { Entity, Field } from '@lib-infrastructure/database';

export interface PermissionRecord {
  key: string;
  description: string;
}

@Entity({
  collection: 'permissions',
  versionKey: false,
  bufferCommands: false,
})
export class PermissionPersistenceEntity implements PermissionRecord {
  @Field({ type: String, required: true })
  key!: string;

  @Field({ type: String, required: true })
  description!: string;
}
