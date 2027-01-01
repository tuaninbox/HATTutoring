#!/bin/sh
set -eu

image_tag=${1:-}
case "$image_tag" in
  ""|*[!a-f0-9]*)
    echo "Pass a lowercase hexadecimal image tag (the Git commit SHA)." >&2
    exit 2
    ;;
esac
if [ "${#image_tag}" -ne 40 ]; then
  echo "The image tag must be a full 40-character Git commit SHA." >&2
  exit 2
fi

deploy_dir=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
cd "$deploy_dir"

if [ ! -r .env ]; then
  echo "Missing $deploy_dir/.env. Create the production environment file first." >&2
  exit 1
fi

export IMAGE_TAG="$image_tag"

echo "Pulling AI Tutor images for $IMAGE_TAG..."
docker compose --project-directory "$deploy_dir" --profile https pull api web nginx

echo "Starting the deployment..."
docker compose --project-directory "$deploy_dir" --profile https up -d --no-build --remove-orphans

echo "Checking API health..."
attempt=0
while [ "$attempt" -lt 60 ]; do
  api_id=$(docker compose --project-directory "$deploy_dir" --profile https ps -q api)
  if [ -n "$api_id" ]; then
    api_health=$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}missing{{end}}' "$api_id")
    if [ "$api_health" = healthy ]; then
      break
    fi
    if [ "$api_health" = unhealthy ]; then
      docker compose --project-directory "$deploy_dir" --profile https logs --tail=100 api >&2
      echo "The API container is unhealthy." >&2
      exit 1
    fi
  fi
  attempt=$((attempt + 1))
  sleep 2
done

if [ "$attempt" -ge 60 ]; then
  docker compose --project-directory "$deploy_dir" --profile https logs --tail=100 api >&2
  echo "Timed out waiting for the API health check." >&2
  exit 1
fi

docker compose --project-directory "$deploy_dir" --profile https exec -T nginx nginx -t
docker compose --project-directory "$deploy_dir" --profile https exec -T nginx nginx -s reload
printf '%s\n' "$image_tag" > .deployed-image-tag.tmp
mv .deployed-image-tag.tmp .deployed-image-tag
echo "Deployment $image_tag is healthy."
