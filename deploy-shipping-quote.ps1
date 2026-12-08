# Despliega shipping-quote y sincroniza a scripts/supabase.
$ErrorActionPreference = "Stop"
$ProjectRef = "yueajorzawaanubgekpm"
$Root = $PSScriptRoot
$Src = Join-Path $Root "supabase\functions\shipping-quote\index.ts"
$DstDir = Join-Path $Root "scripts\supabase\functions\shipping-quote"
$Dst = Join-Path $DstDir "index.ts"

if (-not (Test-Path $Src)) {
    Write-Error "No existe $Src"
}
New-Item -ItemType Directory -Force -Path $DstDir | Out-Null
Copy-Item -LiteralPath $Src -Destination $Dst -Force
Write-Host "Sincronizado scripts/supabase/functions/shipping-quote"

$cli = Get-Command supabase -ErrorAction SilentlyContinue
if ($cli) {
    & supabase functions deploy shipping-quote --no-verify-jwt --project-ref $ProjectRef
} else {
    Write-Host "Usando npx supabase ..."
    npx --yes supabase@latest functions deploy shipping-quote --no-verify-jwt --project-ref $ProjectRef
}
Write-Host "Listo. URL: https://$ProjectRef.supabase.co/functions/v1/shipping-quote"
