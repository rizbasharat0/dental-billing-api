import { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

/** Public Swagger UI at /docs (and the raw spec at /docs-json). */
export function setupSwagger(app: INestApplication): void {
  const config = new DocumentBuilder()
    .setTitle('Dental Billing API')
    .setDescription(
      'Portfolio project: multi-tenant dental billing backend (claims, eligibility, ERA payments, A/R aging). ' +
        'Uses a MOCK clearinghouse; no real payer traffic. Log in via POST /auth/login, then click Authorize.',
    )
    .setVersion('1.0.0')
    .addBearerAuth()
    .build();
  SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, config), {
    swaggerOptions: { persistAuthorization: true },
  });
}
