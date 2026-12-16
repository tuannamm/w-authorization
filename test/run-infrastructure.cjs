'use strict';

const { spawnSync } = require('node:child_process');
const { resolve } = require('node:path');
const {
  acquireTestInfra,
} = require('@lib-infrastructure/jest-preset/test-infra');

const mode = process.argv[2];
const env = { ...process.env };

(async () => {
  const services = mode === 'e2e' ? ['mongo', 'rabbitmq', 'keycloak'] : ['mongo', 'rabbitmq'];
  const infra = await acquireTestInfra({
    project: 'w-authorization',
    suite: mode || 'integration',
    services,
  });
  try {
    const uri = infra.mongo.baseUri;
    Object.assign(env, {
      IDENTITY_TEST_MONGO_URI: uri,
      AUTHORIZATION_TEST_MONGO_URI: uri,
      AUTHORIZATION_TEST_RABBITMQ_URI: infra.rabbitmq.uri,
      W1_MONGO_URI: infra.mongo.databaseUri('w1'),
      TIME_TRACKING_MONGO_URI: uri,
    });
    if (mode === 'e2e') {
      Object.assign(env, {
        IDENTITY_TEST_KEYCLOAK_URL: infra.keycloak.url,
        RESOURCE_E2E_KEYCLOAK_URL: infra.keycloak.url,
        RESOURCE_E2E_MONGO_URI: uri,
        IDENTITY_TEST_RABBITMQ_URI: infra.rabbitmq.uri,
        RESOURCE_E2E_RABBITMQ_URI: infra.rabbitmq.uri,
      });
    }
    const result = spawnSync(
      process.execPath,
      [
        require.resolve('@lib-infrastructure/jest-preset/run-jest'),
        '--config',
        resolve(`jest.${mode}.config.cjs`),
      ],
      { stdio: 'inherit', env },
    );
    process.exitCode = result.status ?? 1;
  } finally {
    await infra.cleanup();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
