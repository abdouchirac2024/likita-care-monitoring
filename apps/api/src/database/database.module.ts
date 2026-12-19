import { Global, Module, type OnApplicationShutdown } from '@nestjs/common';
import { Pool } from 'pg';
import { ENV, loadEnv, type Env } from '../config/env.js';

export const PG_POOL = Symbol('PG_POOL');

/**
 * `pg` returns bigint (int8) and numeric as strings to avoid losing precision.
 * We convert in one place so no caller has to remember.
 */
import pg from 'pg';
pg.types.setTypeParser(pg.types.builtins.INT8, (value) => Number(value));
pg.types.setTypeParser(pg.types.builtins.NUMERIC, (value) => Number(value));

@Global()
@Module({
  providers: [
    { provide: ENV, useFactory: () => loadEnv() },
    {
      provide: PG_POOL,
      inject: [ENV],
      useFactory: (env: Env) => {
        const pool = new Pool({ connectionString: env.DATABASE_URL, max: 10 });
        // A connection lost while idle emits 'error'; unhandled, it would crash the process.
        pool.on('error', (error) => console.error('[pg pool]', error.message));
        return pool;
      },
    },
  ],
  exports: [PG_POOL, ENV],
})
export class DatabaseModule implements OnApplicationShutdown {
  constructor() {}
  async onApplicationShutdown(): Promise<void> {}
}
