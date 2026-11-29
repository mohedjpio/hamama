// Sets the menusaas_app RLS role password after migrations, so the migration
// default never survives into a deployed database.
//   DATABASE_URL=postgresql://<owner-url> APP_ROLE_PASSWORD='<new>' node scripts/set-app-role-password.mjs
import pg from 'pg';

const url = process.env.DATABASE_URL;
const password = process.env.APP_ROLE_PASSWORD;
if (!url || !password) {
  console.error('Usage: DATABASE_URL=<owner connection> APP_ROLE_PASSWORD=<new password> node scripts/set-app-role-password.mjs');
  process.exit(1);
}
if (password.length < 16) {
  console.error('APP_ROLE_PASSWORD must be at least 16 characters');
  process.exit(1);
}
if (password === 'menusaas_app') {
  console.error('Refusing to set the migration default password');
  process.exit(1);
}

const client = new pg.Client({ connectionString: url });
await client.connect();
// Parameterized identifier/value: escape the literal safely.
const escaped = password.replace(/'/g, "''");
await client.query(`ALTER ROLE menusaas_app WITH LOGIN PASSWORD '${escaped}'`);
await client.end();
console.log('menusaas_app password updated. Put it in APP_DATABASE_URL:');
console.log('  postgresql://menusaas_app:<password>@<host>:5432/menusaas');
