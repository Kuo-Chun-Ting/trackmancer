#!/usr/bin/env bash
set -euo pipefail

# Ingress may still be switching from the quickstart port after the revision is ready.
wait_for_api() {
  local probe status
  for probe in {1..18}; do
    status=$(curl -sS --max-time 10 -o /dev/null -w '%{http_code}' "https://$API_HOST/health" || true)
    if [[ "$status" == 204 ]]; then return 0; fi
    echo "Waiting for API health (attempt $probe/18, HTTP $status)"
    sleep 5
  done
  echo "::error::Azure ingress did not return HTTP 204"
  return 1
}

group=DefaultResourceGroup-EA
registry=pianoaccompanimentacr
server=$(az acr show -n "$registry" -g "$group" --query loginServer -o tsv)
app=$(az resource show -g "$group" -n trackmancer --resource-type Microsoft.App/containerApps \
  --api-version 2025-07-01 --query id -o tsv)
url="https://management.azure.com${app:?Missing Container App}?api-version=2025-07-01"
state=$(az rest --url "$url" --query properties -o json)

az acr login --name "$registry"
docker tag "$IMAGE" "$server/$IMAGE"
docker push "$server/$IMAGE"
digest=$(az acr repository show -n "$registry" --image "$IMAGE" --query digest -o tsv)
pinned="$server/trackmancer@$digest"
if [[ ! "$digest" =~ ^sha256:[a-f0-9]{64}$ ]] ||
   ! docker image inspect --format '{{range .RepoDigests}}{{println .}}{{end}}' "$server/$IMAGE" | grep -Fxq "$pinned"; then
  echo "::error::ACR digest does not match the tested image"
  exit 1
fi

patch=$(mktemp)
trap 'rm -f "$patch"' EXIT
jq -e --arg image "$pinned" --arg server "$server" --arg host "$API_HOST" \
  --arg origin "$FRONTEND_ORIGIN" -f deploy/container-app.jq <<< "$state" > "$patch"
az rest --method patch --url "$url" --body "@$patch" --output none

for attempt in {1..90}; do
  state=$(az rest --url "$url" --query properties -o json)
  latest=$(jq -r '.latestRevisionName // empty' <<< "$state")
  if [[ -n "$latest" ]]; then
    revision=$(az rest --url "https://management.azure.com$app/revisions/$latest?api-version=2025-07-01" \
      --query properties -o json)
    if [[ "$(jq -r '.template.containers[0].image' <<< "$revision")" == "$pinned" ]]; then
      if jq -e '.provisioningState == "Failed" or .runningState == "Failed"' <<< "$revision" >/dev/null; then
        echo "::error::Azure revision $latest failed"
        exit 1
      fi
      if [[ "$(jq -r '.latestReadyRevisionName' <<< "$state")" == "$latest" ]] &&
         jq -e '.provisioningState == "Provisioned" and .template.scale.minReplicas == 0 and
                .template.scale.maxReplicas == 1' <<< "$revision" >/dev/null; then
        echo "Azure $latest — $pinned" >> "$GITHUB_STEP_SUMMARY"
        wait_for_api
        exit 0
      fi
    fi
  fi
  echo "Waiting for Azure revision (attempt $attempt/90)"
  sleep 10
done
echo "::error::Azure did not make the expected image ready"
exit 1
