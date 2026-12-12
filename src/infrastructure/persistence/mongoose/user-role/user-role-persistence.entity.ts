import { Entity, Field } from '@lib-infrastructure/database';

export interface UserRoleRecord {
  userId: string;
  roleKey: string;
  assignedBy: string;
  assignedAt: Date;
}

@Entity({
  collection: 'user_roles',
  versionKey: false,
  bufferCommands: false,
})
export class UserRolePersistenceEntity implements UserRoleRecord {
  // A user holds exactly one role, and assignment is an upsert on it (unique index comes from index_configs).
  @Field({ type: String, required: true })
  userId!: string;

  @Field({ type: String, required: true })
  roleKey!: string;

  @Field({ type: String, required: true })
  assignedBy!: string;

  @Field({ type: Date, required: true })
  assignedAt!: Date;
}
