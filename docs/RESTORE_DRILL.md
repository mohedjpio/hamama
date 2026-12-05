# Restore drill

Run this once before launch, and again after any change to the backup or
migration path. It proves three things: the dump restores, the migrations that
postdate it still apply, and the data is really there afterwards.

Nothing here touches the live database. Every step targets a scratch database.

## 1. Take a dump

```bash
export DATABASE_URL=postgresql://menusaas_owner:<owner-password>@db:5432/menusaas
export R2_BUCKET=menusaas-backups R2_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com
export AWS_ACCESS_KEY_ID=<r2-key-id> AWS_SECRET_ACCESS_KEY=<r2-secret>
BACKUP_DIR=/var/backups/menusaas scripts/backup.sh
```

Expected: `[backup ...] done: menusaas-<stamp>.dump`, the file in `BACKUP_DIR`,
and the same object listed in the bucket. Any problem exits non-zero, which is
what the cron wrapper alerts on.

Pull the newest object back down on the machine you will drill on:

```bash
aws --endpoint-url "$R2_ENDPOINT" s3 cp s3://$R2_BUCKET/db/menusaas-<stamp>.dump ./menusaas.dump
```

## 2. Restore into a scratch database

```bash
scripts/restore.sh ./menusaas.dump postgresql://postgres:postgres@localhost:5432/menusaas_restore
```

What it does, and what you should see:

1. `[restore] creating menusaas_restore if it does not exist`
2. `[restore] restoring ... into menusaas_restore` (`pg_restore --clean --if-exists`)
3. `[restore] applying migrations that postdate the dump` (`prisma migrate deploy`)
4. four verification queries printing `restaurants=`, `orders=`, `users=`, `last_order=`

The script refuses to run when the target URL is the live `DATABASE_URL`.

## 3. Point the app at the scratch database

```bash
# rotate the RLS app role password inside the scratch database
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/menusaas_restore \
APP_ROLE_PASSWORD='<scratch-app-password>' node scripts/set-app-role-password.mjs

# then boot the API against it
NODE_ENV=production API_PORT=3001 \
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/menusaas_restore \
APP_DATABASE_URL=postgresql://menusaas_app:<scratch-app-password>@localhost:5432/menusaas_restore \
JWT_ACCESS_SECRET=<32+ chars> JWT_REFRESH_SECRET=<other 32+ chars> \
CORS_ORIGINS=https://app.your-domain.com WEB_BASE_URL=https://app.your-domain.com \
RESEND_API_KEY=re_test MAIL_FROM='MenuSaaS <no-reply@your-domain.com>' \
UPLOAD_DIR=/data/uploads npm run start --workspace apps/api
```

Then check a couple of real reads, with a real login rather than the owner
connection: `POST /api/v1/auth/login` for a known account, and
`GET /api/v1/restaurants` with that token. A 200 with the restaurant list proves
RLS is working on restored data, not just that Postgres accepted the rows.

## 4. Record it

Note the date, the dump name, the row counts and who ran it, in the ops log.
A backup nobody has restored is a hope, not a backup.
