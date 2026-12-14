import 'reflect-metadata';
import { createStandaloneDataSource } from './data-source';

/** Runs pending migrations. Executed on container start before the app boots. */
async function main() {
  const ds = await createStandaloneDataSource().initialize();
  try {
    const applied = await ds.runMigrations();
    console.log(
      applied.length ? `Applied migrations: ${applied.map((m) => m.name).join(', ')}` : 'No pending migrations',
    );
  } finally {
    await ds.destroy();
  }
}

main().catch((err) => {
  console.error('Migration failed', err);
  process.exit(1);
});
