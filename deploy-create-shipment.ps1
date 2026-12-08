# Despliega create-shipment + mp-webhook (post-pago crea guía).
$ErrorActionPreference = "Stop"
$ProjectRef = "yueajorzawaanubgekpm"
$Root = $PSScriptRoot

function Sync-Fn($Name) {
    $Src = Join-Path $Root "supabase\functions\$Name\index.ts"
    $DstDir = Join-Path $Root "scripts\supabase\functions\$Name"
    $Dst = Join-Path $DstDir "index.ts"
    if (-not (Test-Path $Src)) { Write-Error "No existe $Src" }
    New-Item -ItemType Directory -Force -Path $DstDir | Out-Null
    Copy-Item -LiteralPath $Src -Destination $Dst -Force
    Write-Host "Sincronizado $Name"
}

Sync-Fn "create-shipment"
Sync-Fn "mp-webhook"

$cli = Get-Command supabase -ErrorAction SilentlyContinue
function Deploy-Fn($Name) {
    if ($cli) {
        & supabase functions deploy $Name --no-verify-jwt --project-ref $ProjectRef --yes
    } else {
        npx --yes supabase@latest functions deploy $Name --no-verify-jwt --project-ref $ProjectRef --yes
    }
}

Deploy-Fn "create-shipment"
Deploy-Fn "mp-webhook"
Write-Host "Listo."
Write-Host "create-shipment: https://$ProjectRef.supabase.co/functions/v1/create-shipment"
Write-Host "mp-webhook:      https://$ProjectRef.supabase.co/functions/v1/mp-webhook"
