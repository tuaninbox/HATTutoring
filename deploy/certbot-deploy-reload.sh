#!/bin/sh
set -eu

deploy_dir=${HATTUTORING_DEPLOY_DIR:-/opt/hattutoring}
docker compose --project-directory "$deploy_dir" --profile https exec -T nginx nginx -s reload
