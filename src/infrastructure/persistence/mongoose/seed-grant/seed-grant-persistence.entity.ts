import { Entity, Field } from '@lib-infrastructure/database';

export interface SeedGrantRecord {
  _id: string;
  appliedAt: Date;
}

@Entity({
  collection: 'authorization_seed_grants',
  autoIndex: true,
  versionKey: false,
  bufferCommands: false,
})
export class SeedGrantPersistenceEntity implements SeedGrantRecord {
  // The grant id is the _id: the unique primary key is what makes "apply once" race-safe.
  @Field({ type: String, required: true })
  _id!: string;

  @Field({ type: Date, required: true })
  appliedAt!: Date;
}
