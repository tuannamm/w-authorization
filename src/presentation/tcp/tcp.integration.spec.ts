import { Module } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { NestFactory } from '@nestjs/core';
import {
  ClientProxyFactory,
  Transport,
  type TcpOptions,
} from '@nestjs/microservices';
import { firstValueFrom } from 'rxjs';
import { AuthorizationGatewayRpcModule } from './gateway-rpc.module';
import { AccessController } from './access.controller';
import { PermissionController } from './permission.controller';
import { ResolveAccessQuery } from '../../application/queries/access.queries';

const execute = jest.fn().mockResolvedValue({ permissions: ['read'] });
@Module({
  imports: [AuthorizationGatewayRpcModule],
  controllers: [AccessController, PermissionController],
  providers: [{ provide: QueryBus, useValue: { execute } }],
})
class TestModule {}

it('validates flat TCP requests and forwards gateway metadata', async () => {
  jest.spyOn(console, 'warn').mockImplementation();
  const app = await NestFactory.createMicroservice<TcpOptions>(TestModule, {
    transport: Transport.TCP,
    options: { host: '127.0.0.1', port: 0 },
    logger: false,
  });
  await app.listen();
  const port = (
    app.unwrap() as import('node:net').Server
  ).address() as import('node:net').AddressInfo;
  const client = ClientProxyFactory.create({
    transport: Transport.TCP,
    options: { host: '127.0.0.1', port: port.port },
  });
  try {
    await expect(
      firstValueFrom(
        client.send('authorization.access.resolve', {
          id: 'u1',
          requestId: 'r',
        }),
      ),
    ).resolves.toEqual({ permissions: ['read'] });
    expect(execute).toHaveBeenCalledWith(new ResolveAccessQuery('u1'));
    await expect(
      firstValueFrom(
        client.send('authorization.access.resolve', { id: 'u1', extra: 1 }),
      ),
    ).rejects.toMatchObject({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details: { fields: ['extra'] },
    });
    await expect(
      firstValueFrom(
        client.send('authorization.access.resolve', { params: { id: 'u1' } }),
      ),
    ).rejects.toMatchObject({ statusCode: 400, code: 'VALIDATION_ERROR' });
    await expect(
      firstValueFrom(
        client.send('authorization.permissions.list', {
          user: { sub: 'u', iss: 'i' },
          requestId: 'r',
          extra: 1,
        }),
      ),
    ).rejects.toMatchObject({ statusCode: 400, code: 'VALIDATION_ERROR' });
    await expect(
      firstValueFrom(
        client.send('authorization.permissions.list', { requestId: 'r' }),
      ),
    ).rejects.toMatchObject({ statusCode: 401, code: 'UNAUTHENTICATED' });
  } finally {
    client.close();
    await app.close();
  }
});
