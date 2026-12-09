import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { configureApp } from '@Server/configureApp';
import { AppModule } from '@Server/app.module';
import { Test } from '@nestjs/testing';
import request from 'supertest';

import type { NestExpressApplication } from '@nestjs/platform-express';

// a JSON body well over the 100kb default and under the server's 8mb limit
const largeBody = { email: 'nobody@example.com', password: 'x', padding: 'x'.repeat(1024 * 1024) };

describe('configureApp', () => {
  let configured: NestExpressApplication;
  let unconfigured: NestExpressApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    configured = configureApp(moduleRef.createNestApplication<NestExpressApplication>());
    await configured.init();

    const defaultRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    unconfigured = defaultRef.createNestApplication<NestExpressApplication>();
    await unconfigured.init();
  });

  afterAll(async () => {
    await configured?.close();
    await unconfigured?.close();
  });

  it('accepts a JSON body over the default limit', async () => {
    const response = await request(configured.getHttpServer()).post('/auth/login').send(largeBody);
    expect(response.status).not.toEqual(413);
  });

  it('is what lifts the limit: without it the same body is too large', async () => {
    const response = await request(unconfigured.getHttpServer()).post('/auth/login').send(largeBody);
    expect(response.status).toEqual(413);
  });
});
