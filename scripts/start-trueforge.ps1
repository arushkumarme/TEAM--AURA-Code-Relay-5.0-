# Starts TrueForge locally (SQLite, port 8790). Allows our localhost MCP server for local development only.
$env:OUTBOUND_URL_ALLOWED_HOSTS = '["localhost","127.0.0.1"]'
New-Item -ItemType Directory -Force "$PSScriptRoot\..\.trueforge" | Out-Null
Set-Location "$PSScriptRoot\..\.trueforge"
npx -y @truefoundry/trueforge@latest --port 8790
