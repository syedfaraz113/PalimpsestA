#!/usr/bin/env bash
# Disposable exercise in a separate Compose project with unused lab ports.
set -euo pipefail
export COMPOSE_PROJECT_NAME=archive_rollback
export BASE_URL=http://127.0.0.1:8080
: "${GOOD_IMAGE:?set GOOD_IMAGE to a known working local tag or digest}"
export IMAGE="$GOOD_IMAGE"
docker compose up -d --no-build --wait
id="rollback-$(date +%s)"
node --env-file=.env scripts/field.cjs data/hearing.json "$id"
docker tag "$GOOD_IMAGE" archive-rollback:good
printf 'FROM archive-rollback:good\nCMD ["node","-e","process.exit(42)"]\n' | docker build -t archive-rollback:broken -
if IMAGE=archive-rollback:broken docker compose up --no-build --wait --wait-timeout 25 -d west; then
  echo "Failure was not reproduced"
  exit 1
fi
docker compose up -d --no-build --wait
docker compose exec -T edge nginx -s reload
FOLIO="$id" node --env-file=.env - <<'NODE'
const {request,login}=require('./scripts/rehearsal.cjs')
const assert=require('node:assert/strict')
;(async()=>{
const id=process.env.FOLIO,token=await login('historian')
const rows=require('./exports/'+id+'.json')
for(let i=0;i<6;i++)assert.deepEqual(await request('api/folio/'+id,token),rows.at(-1).response)
console.log('Restored original publication',id)
})()
NODE
