# Despliega create-order + mp-webhook y sincroniza a scripts/supabase.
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

Sync-Fn "create-order"
Sync-Fn "mp-webhook"

$cli = Get-Command supabase -ErrorAction SilentlyContinue
function Deploy-Fn($Name) {
    if ($cli) {
        & supabase functions deploy $Name --no-verify-jwt --project-ref $ProjectRef
    } else {
        npx --yes supabase@latest functions deploy $Name --no-verify-jwt --project-ref $ProjectRef
    }
}

Deploy-Fn "create-order"
Deploy-Fn "mp-webhook"
Write-Host "Listo."
Write-Host "create-order: https://$ProjectRef.supabase.co/functions/v1/create-order"
Write-Host "mp-webhook:   https://$ProjectRef.supabase.co/functions/v1/mp-webhook"
