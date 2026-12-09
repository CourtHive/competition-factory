import type { NestExpressApplication } from '@nestjs/platform-express';

/** request handling the server applies in every start: CORS and an 8mb JSON body limit (records can be large) */
export function configureApp(app: NestExpressApplication) {
  app.enableCors({
    methods: ['GET', 'POST'],
    allowedHeaders: '*',
    origin: '*',
  });
  app.useBodyParser('json', { limit: '8mb' });
  return app;
}
