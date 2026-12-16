import type {
  DatabaseConnection,
  UnitOfWork,
} from '@lib-infrastructure/database';
import { OperationReceipts } from './operation-receipts';

describe('OperationReceipts', () => {
  function setup(session: unknown = { id: 'sess-1' }) {
    const collection = {
      createIndex: jest.fn().mockResolvedValue('operation_receipts_createdAt'),
      findOne: jest.fn(),
      insertOne: jest.fn().mockResolvedValue({ acknowledged: true }),
      updateOne: jest.fn().mockResolvedValue({ matchedCount: 1 }),
    };
    const db = {
      collection: jest.fn().mockReturnValue(collection),
    } as unknown as DatabaseConnection;
    const uow = {
      currentSession: jest.fn().mockReturnValue(session),
    } as unknown as UnitOfWork;
    const receipts = new OperationReceipts(db, uow);
    return { receipts, collection, db, uow, session };
  }

  it('finds stored payloads, returns undefined when missing, and rejects command mismatch', async () => {
    const { receipts, collection, session } = setup();
    collection.findOne.mockResolvedValueOnce(null);
    await expect(
      receipts.find('op-1', 'authorization.revoke_user_role'),
    ).resolves.toBeUndefined();
    expect(collection.findOne).toHaveBeenCalledWith(
      { _id: 'op-1' },
      { session },
    );

    collection.findOne.mockResolvedValueOnce({
      _id: 'op-1',
      operationKey: 'op-1',
      command: 'authorization.revoke_user_role',
      resultPayload: { ok: true, alreadyDone: false, previousRoleId: 'admin' },
    });
    await expect(
      receipts.find('op-1', 'authorization.revoke_user_role'),
    ).resolves.toEqual({
      ok: true,
      alreadyDone: false,
      previousRoleId: 'admin',
    });

    collection.findOne.mockResolvedValueOnce({
      _id: 'op-1',
      command: 'authorization.restore_user_role',
    });
    await expect(
      receipts.find('op-1', 'authorization.revoke_user_role'),
    ).rejects.toThrow('Operation key belongs to another command');
  });

  it('claims a receipt with the current session and turns duplicate keys into TransientTransactionError', async () => {
    const { receipts, collection, session } = setup();
    await receipts.claim('op-2', 'authorization.restore_user_role');
    expect(collection.insertOne).toHaveBeenCalledWith(
      {
        _id: 'op-2',
        operationKey: 'op-2',
        command: 'authorization.restore_user_role',
        createdAt: expect.any(Date),
      },
      { session },
    );

    collection.insertOne.mockRejectedValueOnce({ code: 11000 });
    await expect(
      receipts.claim('op-2', 'authorization.restore_user_role'),
    ).rejects.toMatchObject({
      message: 'Concurrent operation receipt',
      errorLabels: ['TransientTransactionError'],
    });

    const dbError = new Error('connection lost');
    collection.insertOne.mockRejectedValueOnce(dbError);
    await expect(
      receipts.claim('op-2', 'authorization.restore_user_role'),
    ).rejects.toBe(dbError);
  });

  it('finishes a receipt by setting resultPayload in the current session', async () => {
    const { receipts, collection, session } = setup();
    const payload = { ok: true, alreadyDone: false };
    await receipts.finish('op-3', payload);
    expect(collection.updateOne).toHaveBeenCalledWith(
      { _id: 'op-3' },
      { $set: { resultPayload: payload } },
      { session },
    );
  });
});
