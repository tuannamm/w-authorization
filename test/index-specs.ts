import type { TestIndexSpec } from '@lib-infrastructure/jest-preset/test-infra';

/**
 * Indexes this service's suites rely on (unique, query-plan). The service creates none at runtime;
 * production gets them from w-index-generator, so tests create them in their own setup.
 */
export const AUTHORIZATION_TEST_INDEXES: readonly TestIndexSpec[] = [
  { collection: 'operation_receipts', keys: { createdAt: 1 }, options: { name: 'operation_receipts_createdAt' } },
  {
    collection: 'roles',
    keys: {
      key: 1
    },
    options: {
      unique: true
    }
  },
  {
    collection: 'user_roles',
    keys: {
      userId: 1
    },
    options: {
      unique: true
    }
  },
  {
    collection: 'user_roles',
    keys: {
      roleKey: 1
    },
    options: {}
  },
  {
    collection: 'permissions',
    keys: {
      key: 1
    },
    options: {
      unique: true
    }
  },
  {
    collection: 'user_roles',
    keys: {
      roleKey: 1,
      userId: 1
    },
    options: {}
  }
];
