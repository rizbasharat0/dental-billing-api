import { plainToInstance, Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
  MinLength,
  validateSync,
} from 'class-validator';

// Read the raw value (obj[key]): implicit conversion would turn the string "false" into true.
const toBool = ({ obj, key }: { obj: Record<string, unknown>; key: string }) =>
  obj[key] === true || obj[key] === 'true';

/**
 * Every environment variable the app reads, with its type and default.
 * The app refuses to boot if any of these are missing or invalid.
 */
export class EnvironmentVariables {
  @IsIn(['development', 'test', 'production'])
  NODE_ENV: 'development' | 'test' | 'production' = 'development';

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(65535)
  PORT: number = 3000;

  @IsString()
  DATABASE_URL!: string;

  @Transform(toBool)
  @IsBoolean()
  DATABASE_SSL: boolean = false;

  @IsString()
  REDIS_URL!: string;

  @IsString()
  @MinLength(32)
  JWT_SECRET!: string;

  @IsString()
  JWT_EXPIRES_IN: string = '1h';

  @Type(() => Number)
  @IsInt()
  @Min(0)
  CLEARINGHOUSE_LATENCY_MS: number = 200;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(1)
  CLEARINGHOUSE_FAILURE_RATE: number = 0.1;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  QUEUE_ATTEMPTS: number = 5;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  QUEUE_BACKOFF_MS: number = 1000;

  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  SEED_DEMO_DATA: boolean = false;
}

export function validateEnv(config: Record<string, unknown>): EnvironmentVariables {
  const validated = plainToInstance(EnvironmentVariables, config, {
    enableImplicitConversion: true,
  });
  const errors = validateSync(validated, { skipMissingProperties: false });
  if (errors.length > 0) {
    const details = errors
      .map((e) => `${e.property}: ${Object.values(e.constraints ?? {}).join(', ')}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  return validated;
}
