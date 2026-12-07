import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as authSchema from './auth-schema.js';
import * as meetGreetSchema from '../modules/meet-greet/schema.js';
import * as stampRallySchema from '../modules/stamp-rally/schema.js';
import * as appSchema from './schema.js';

// Each plug-in module owns its own tables; they are registered here for queries.
const schema = { ...appSchema, ...authSchema, ...stampRallySchema, ...meetGreetSchema };

export const DATABASE_URL =
  process.env.DATABASE_URL ?? 'postgres://cosmic:cosmic@localhost:5432/cosmic';

export const pool = new pg.Pool({ connectionString: DATABASE_URL });
export const db = drizzle(pool, { schema });
