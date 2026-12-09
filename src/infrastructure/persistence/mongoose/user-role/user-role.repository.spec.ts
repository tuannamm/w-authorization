import type { Connection, Model } from 'mongoose';
import { UserRoleRepository } from './user-role.repository';

function createRepositoryWithModel(model: Partial<Model<any>>) {
  const connection = {
    models: {
      UserRolePersistenceEntity: model,
    },
    model: jest.fn(() => model),
  } as unknown as Connection;
  const repo = new UserRoleRepository(connection);
  (repo as unknown as { model: unknown }).model = model;
  return repo;
}

describe('UserRoleRepository.listUserIdsByRoles', () => {
  it('returns empty immediately for empty roleKeys or non-positive limit', async () => {
    const find = jest.fn();
    const aggregate = jest.fn();
    const repo = createRepositoryWithModel({ find, aggregate });

    expect(await repo.listUserIdsByRoles([], 10)).toEqual([]);
    expect(await repo.listUserIdsByRoles(['senior-manager'], 0)).toEqual([]);
    expect(await repo.listUserIdsByRoles(['senior-manager'], -1)).toEqual([]);
    expect(find).not.toHaveBeenCalled();
    expect(aggregate).not.toHaveBeenCalled();
  });

  it('deduplicates repeated roleKeys and uses indexed find for a single role', async () => {
    const exec = jest.fn(async () => [{ userId: 'u-1' }, { userId: 'u-2' }]);
    const chain = {
      select: jest.fn().mockReturnThis(),
      sort: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      lean: jest.fn().mockReturnThis(),
      exec,
    };
    const find = jest.fn(() => chain);
    const aggregate = jest.fn();
    const repo = createRepositoryWithModel({ find, aggregate });

    expect(
      await repo.listUserIdsByRoles(['senior-manager', 'senior-manager'], 2, 'u-0'),
    ).toEqual(['u-1', 'u-2']);
    expect(find).toHaveBeenCalledTimes(1);
    expect(find).toHaveBeenCalledWith({
      roleKey: 'senior-manager',
      userId: { $gt: 'u-0' },
    });
    expect(chain.sort).toHaveBeenCalledWith({ userId: 1 });
    expect(chain.limit).toHaveBeenCalledWith(2);
    expect(aggregate).not.toHaveBeenCalled();
  });

  it('runs a single $in aggregation grouped and sorted by userId across multiple roles', async () => {
    const exec = jest.fn(async () => [{ _id: 'u-2' }, { _id: 'u-3' }]);
    const aggregate = jest.fn(() => ({ exec }));
    const find = jest.fn();
    const repo = createRepositoryWithModel({ find, aggregate });

    expect(
      await repo.listUserIdsByRoles(
        ['custom-a', 'senior-manager', 'custom-a'],
        2,
        'u-1',
      ),
    ).toEqual(['u-2', 'u-3']);
    expect(find).not.toHaveBeenCalled();
    expect(aggregate).toHaveBeenCalledTimes(1);
    expect(aggregate).toHaveBeenCalledWith([
      {
        $match: {
          roleKey: { $in: ['custom-a', 'senior-manager'] },
          userId: { $gt: 'u-1' },
        },
      },
      { $group: { _id: '$userId' } },
      { $sort: { _id: 1 } },
      { $limit: 2 },
    ]);
  });
});
