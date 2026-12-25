#!/usr/bin/env bash
set -euo pipefail
export GIT_OPTIONAL_LOCKS=0
umask 077
root_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd -P)"
# shellcheck source=scripts/qa/disposable-postgres.sh
source "$root_dir/scripts/qa/disposable-postgres.sh"
fixture_dir="$(mktemp -d "${TMPDIR:-/tmp}/plush-attachment-drill.XXXXXX")"
fixture_id="plush-attachment-drill-$$"
pg_id=""
s3_id=""
cleanup() {
  local status=$?
  trap - EXIT
  if [[ -n "$s3_id" ]]; then
    remove_disposable_container "$s3_id" || status=1
  fi
  rm -rf -- "$fixture_dir" || status=1
  cleanup_qa_postgres "$status" "$pg_id"
}
trap cleanup EXIT
node --input-type=module - "$fixture_dir" <<'JS'
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
const directory = process.argv[2];
const access = randomBytes(16).toString('hex');
const secret = randomBytes(32).toString('hex');
const password = randomBytes(24).toString('hex');
const write = (name, text) => writeFileSync(join(directory, name), text, { mode: 0o600 });
write('s3.env', `AWS_ACCESS_KEY_ID=${access}\nAWS_SECRET_ACCESS_KEY=${secret}\nS3_BUCKET=plush-attachment-test,plush-attachment-restore,plush-attachment-recovery\n`);
write('pg.env', `POSTGRES_PASSWORD=${password}\nPOSTGRES_DB=plush_erp_attachment_drill\n`);
write('client.env', `export ATTACHMENT_S3_ACCESS_KEY_ID=${access}\nexport ATTACHMENT_S3_SECRET_ACCESS_KEY=${secret}\nexport PGPASSWORD=${password}\n`);
write('s3-readiness.curl', `aws-sigv4 = "aws:amz:us-east-1:s3"\nuser = "${access}:${secret}"\nhead\nfail\nsilent\nconnect-timeout = 2\nmax-time = 2\n`);
JS
pg_id="$(create_qa_postgres "$fixture_id-pg" --env-file "$fixture_dir/pg.env")"
docker start "$pg_id" >/dev/null
s3_id="$(docker create --name "$fixture_id-s3" --env-file "$fixture_dir/s3.env" -p 127.0.0.1::8333 \
  chrislusf/seaweedfs:4.47@sha256:ce9e796f1fe6f06968f4c04bdaf8f678dad9c8acdfef3d244133d71bfa6bf882 \
  mini -dir=/data -admin.ui=false -webdav=false -s3.iam=false -s3.port.iceberg=0 -s3.port.lance=0)"
docker start "$s3_id" >/dev/null
# shellcheck source=/dev/null
source "$fixture_dir/client.env"
pg_port="$(docker port "$pg_id" 5432/tcp | cut -d: -f2)"
s3_port="$(docker port "$s3_id" 8333/tcp | cut -d: -f2)"
export ATTACHMENT_S3_ENDPOINT="http://127.0.0.1:$s3_port"
export ATTACHMENT_S3_BUCKET=plush-attachment-test
export ATTACHMENT_STORAGE_INTEGRATION=1
export ATTACHMENT_MIGRATION_TEST_DSN="postgres://postgres:$PGPASSWORD@127.0.0.1:$pg_port/plush_erp_attachment_drill?sslmode=disable"
# Cluster health does not prove the authenticated S3 bucket is ready for tests.
dependencies_ready=false
for ((attempt = 0; attempt < 45; attempt++)); do
  if docker exec "$pg_id" pg_isready -U postgres -q &&
    docker exec "$s3_id" curl -fsS --max-time 2 http://127.0.0.1:9333/cluster/healthz >/dev/null 2>&1 &&
    curl --config "$fixture_dir/s3-readiness.curl" "$ATTACHMENT_S3_ENDPOINT/$ATTACHMENT_S3_BUCKET" >/dev/null 2>&1; then
    dependencies_ready=true
    break
  fi
  sleep 1
done
if [[ "$dependencies_ready" != true ]]; then
  echo "[qa:attachment-storage] PostgreSQL or authenticated S3 bucket did not become ready" >&2
  exit 1
fi
cd "$root_dir/server"
node "$root_dir/scripts/qa/run-test-gate.mjs" --kind go --label attachment-storage --output-mode summary -- \
  go test -tags=attachmentintegration ./internal/attachmentstore ./internal/attachmentmigration -count=1 -json

# Database and object backup are taken after all fixture writers have stopped.
go build -o "$fixture_dir/attachment-storage" ./cmd/attachment-storage
export POSTGRES_DSN="$ATTACHMENT_MIGRATION_TEST_DSN"
"$fixture_dir/attachment-storage" -mode backup -database plush_erp_attachment_drill -dir "$fixture_dir/objects" -execute -confirm ATTACHMENT_BACKUP:plush_erp_attachment_drill
docker exec "$pg_id" pg_dump -U postgres -d plush_erp_attachment_drill -Fc >"$fixture_dir/database.dump"
docker exec "$pg_id" createdb -U postgres plush_erp_attachment_recovery
docker exec -i "$pg_id" pg_restore -U postgres -d plush_erp_attachment_recovery --exit-on-error <"$fixture_dir/database.dump"
export POSTGRES_DSN="postgres://postgres:$PGPASSWORD@127.0.0.1:$pg_port/plush_erp_attachment_recovery?sslmode=disable"
export ATTACHMENT_S3_BUCKET=plush-attachment-recovery
"$fixture_dir/attachment-storage" -mode restore -database plush_erp_attachment_recovery -dir "$fixture_dir/objects" -execute -confirm ATTACHMENT_RESTORE:plush_erp_attachment_recovery
"$fixture_dir/attachment-storage" -mode verify -database plush_erp_attachment_recovery
# Run the existing PostgreSQL owner/withdrawal/concurrency regressions on the disposable fresh schema.
export PURCHASE_RECEIPT_PG_TEST=1
export PURCHASE_RECEIPT_PG_TEST_DB_URL="postgres://postgres:$PGPASSWORD@127.0.0.1:$pg_port/plush_erp_attachment_fresh?sslmode=disable"
node "$root_dir/scripts/qa/run-test-gate.mjs" --kind go --label attachment-postgres --output-mode summary -- \
  go test ./internal/data -run 'Attachment|ProductImage' -count=1 -json
node "$root_dir/scripts/qa/attachment-console-integration.mjs"
