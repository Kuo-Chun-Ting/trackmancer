# Azure merge patches replace arrays. Preserve unrelated environment and registry entries.
if .configuration.ingress.fqdn != $host or .configuration.ingress.external != true or
   .configuration.activeRevisionsMode != "Single" or (.template.containers | length) != 1
then error("Unexpected Trackmancer ingress, revision mode or container count") else . end
| (.configuration.registries // [] | map(select(.server != $server)) +
    [{server: $server, identity: "system"}]) as $registries
| .template.containers[0]
| if any(.probes, .command, .args; length > 0) then error("Check existing probes or startup overrides") else . end
| .image = $image
| .resources = {cpu: 4, memory: "8Gi"}
| .env = ((.env // [] | map(select(.name != "TRACKMANCER_API_HOST" and .name != "TRACKMANCER_FRONTEND_ORIGIN"))) +
    [{name: "TRACKMANCER_API_HOST", value: $host}, {name: "TRACKMANCER_FRONTEND_ORIGIN", value: $origin}])
| {properties: {
    configuration: {ingress: {targetPort: 8765}, registries: $registries},
    template: {containers: [.], scale: {minReplicas: 0, maxReplicas: 1, cooldownPeriod: 300}}
  }}
