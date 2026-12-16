import {
  Global,
  Inject,
  Injectable,
  Module,
} from '@nestjs/common';
import {
  getDatabaseConnectionToken,
  UnitOfWork,
  type DatabaseConnection,
} from '@lib-infrastructure/database';

@Injectable()
export class OperationReceipts {
  constructor(
    @Inject(getDatabaseConnectionToken())
    private readonly db: DatabaseConnection,
    private readonly uow: UnitOfWork,
  ) {}
  private get collection() {
    return this.db.collection('operation_receipts');
  }
  async find(
    operationKey: string,
    command: string,
  ): Promise<Record<string, unknown> | undefined> {
    const row = await this.collection.findOne(
      { _id: operationKey as never },
      { session: this.uow.currentSession() },
    );
    if (row && row.command !== command)
      throw new Error('Operation key belongs to another command');
    return row?.resultPayload as Record<string, unknown> | undefined;
  }
  async claim(operationKey: string, command: string): Promise<void> {
    try {
      await this.collection.insertOne(
        {
          _id: operationKey as never,
          operationKey,
          command,
          createdAt: new Date(),
        },
        { session: this.uow.currentSession() },
      );
    } catch (error) {
      if ((error as { code?: number }).code === 11000) {
        const retry = new Error('Concurrent operation receipt');
        Object.defineProperty(retry, 'errorLabels', {
          value: ['TransientTransactionError'],
        });
        throw retry;
      }
      throw error;
    }
  }
  async finish(operationKey: string, resultPayload: object): Promise<void> {
    await this.collection.updateOne(
      { _id: operationKey as never },
      { $set: { resultPayload } },
      { session: this.uow.currentSession() },
    );
  }
}
@Global()
@Module({ providers: [OperationReceipts], exports: [OperationReceipts] })
export class OperationReceiptsModule {}
