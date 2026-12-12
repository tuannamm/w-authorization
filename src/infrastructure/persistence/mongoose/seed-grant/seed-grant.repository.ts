import { Injectable } from '@nestjs/common';
import { MongoDBRepository } from '@lib-infrastructure/database';
import type { SeedGrantRepositoryPort } from '../../../../application/ports/seed-grant-repository.port';
import { retryDuplicateInTransaction } from '../persistence-guard';
import {
  SeedGrantPersistenceEntity,
  type SeedGrantRecord,
} from './seed-grant-persistence.entity';

@Injectable()
export class SeedGrantRepository
  extends MongoDBRepository<SeedGrantRecord>
  implements SeedGrantRepositoryPort
{
  readonly entity = SeedGrantPersistenceEntity;

  async isApplied(id: string): Promise<boolean> {
    return this.execute(
      async () =>
        (await this.model
          .exists({ _id: id })
          .session(this.currentSession() ?? null)
          .exec()) !== null,
    );
  }

  record(id: string): Promise<boolean> {
    return this.execute(async () => {
      try {
        const result = await this.model
          .updateOne(
            { _id: id },
            { $setOnInsert: { appliedAt: new Date() } },
            { upsert: true, session: this.currentSession() },
          )
          .exec();
        return result.upsertedCount === 1;
      } catch (error) {
        retryDuplicateInTransaction(error, !!this.currentSession());
        // A replica recording the same _id at the same moment wins; that is fine.
        if ((error as { code?: number }).code === 11000) return false;
        throw error;
      }
    });
  }
}
