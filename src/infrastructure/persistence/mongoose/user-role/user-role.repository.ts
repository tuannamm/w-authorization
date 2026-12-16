import { Injectable } from '@nestjs/common';
import { MongoDBRepository } from '@lib-infrastructure/database';
import type {
  UserRolePage,
  UserRoleRepositoryPort,
} from '../../../../application/ports/user-role-repository.port';
import type { UserRole } from '../../../../domain/models/user-role';
import { retryDuplicateInTransaction } from '../persistence-guard';
import {
  UserRolePersistenceEntity,
  type UserRoleRecord,
} from './user-role-persistence.entity';

@Injectable()
export class UserRoleRepository
  extends MongoDBRepository<UserRoleRecord>
  implements UserRoleRepositoryPort
{
  readonly entity = UserRolePersistenceEntity;
  async listUserIdsByRoles(
    roleKeys: string[],
    limit: number,
    cursor?: string,
  ): Promise<string[]> {
    const uniqueRoleKeys = [...new Set(roleKeys)];
    if (uniqueRoleKeys.length === 0 || limit <= 0) {
      return [];
    }
    if (uniqueRoleKeys.length === 1) {
      const rows = await this.execute(() =>
        this.model
          .find({
            roleKey: uniqueRoleKeys[0],
            ...(cursor === undefined ? {} : { userId: { $gt: cursor } }),
          })
          .select({ userId: 1, _id: 0 })
          .sort({ userId: 1 })
          .limit(limit)
          .lean<{ userId: string }[]>()
          .exec(),
      );
      return rows.map((row) => row.userId);
    }
    // Single $in aggregation grouped by userId so concurrent role reassignments
    // across matching roles never emit duplicates or skew keyset page sizes.
    const rows = await this.execute(() =>
      this.model
        .aggregate<{ _id: string }>([
          {
            $match: {
              roleKey: { $in: uniqueRoleKeys },
              ...(cursor === undefined ? {} : { userId: { $gt: cursor } }),
            },
          },
          { $group: { _id: '$userId' } },
          { $sort: { _id: 1 } },
          { $limit: limit },
        ])
        .exec(),
    );
    return rows.map((row) => row._id);
  }
  private toDomain(record: UserRoleRecord): UserRole {
    return {
      userId: record.userId,
      roleKey: record.roleKey,
      assignedBy: record.assignedBy,
      assignedAt: record.assignedAt.toISOString(),
    };
  }
  async findByUserId(userId: string): Promise<UserRole | null> {
    const record = await this.findOne({ userId });
    return record ? this.toDomain(record) : null;
  }
  async removeByUserId(userId: string): Promise<UserRole | null> {
    const record = await this.execute(() =>
      this.model
        .findOneAndDelete({ userId }, { session: this.currentSession() })
        .lean<UserRoleRecord | null>()
        .exec(),
    );
    return record ? this.toDomain(record) : null;
  }
  async assign(
    userId: string,
    roleKey: string,
    assignedBy: string,
  ): Promise<UserRole> {
    const filter = { userId };
    const update = { $set: { roleKey, assignedBy, assignedAt: new Date() } };
    const record = await this.execute(async () => {
      try {
        return await this.model
          .findOneAndUpdate(filter, update, {
            upsert: true,
            returnDocument: 'after',
            runValidators: true,
            session: this.currentSession(),
          })
          .lean<UserRoleRecord | null>()
          .exec();
      } catch (error) {
        retryDuplicateInTransaction(error, !!this.currentSession());
        // Two first-time assignments racing on the unique index: the loser just updates.
        if ((error as { code?: number }).code !== 11000) throw error;
        return this.model
          .findOneAndUpdate(filter, update, {
            returnDocument: 'after',
            runValidators: true,
            session: this.currentSession(),
          })
          .lean<UserRoleRecord | null>()
          .exec();
      }
    });
    if (!record) throw new Error('Missing user role');
    return this.toDomain(record);
  }
  async assignIfMissing(
    userId: string,
    roleKey: string,
    assignedBy: string,
  ): Promise<boolean> {
    return this.execute(async () => {
      try {
        const result = await this.model
          .updateOne(
            { userId },
            {
              $setOnInsert: {
                userId,
                roleKey,
                assignedBy,
                assignedAt: new Date(),
              },
            },
            {
              upsert: true,
              session: this.currentSession(),
              runValidators: true,
            },
          )
          .exec();
        return result.upsertedCount === 1;
      } catch (error) {
        retryDuplicateInTransaction(error, !!this.currentSession());
        if ((error as { code?: number }).code === 11000) return false;
        throw error;
      }
    });
  }
  countByRole(roleKey: string): Promise<number> {
    return this.count({ roleKey });
  }
  async countsByRole(): Promise<Record<string, number>> {
    const rows = await this.execute(() =>
      this.model
        .aggregate<{ _id: string; count: number }>([
          { $group: { _id: '$roleKey', count: { $sum: 1 } } },
        ])
        .exec(),
    );
    return Object.fromEntries(rows.map((row) => [row._id, row.count]));
  }
  async listByRole(
    roleKey: string,
    page: number,
    limit: number,
  ): Promise<UserRolePage> {
    const [records, total] = await Promise.all([
      this.find(
        { roleKey },
        { sort: { userId: 1 }, skip: (page - 1) * limit, limit },
      ),
      this.count({ roleKey }),
    ]);
    return { items: records.map((record) => this.toDomain(record)), total };
  }
}
