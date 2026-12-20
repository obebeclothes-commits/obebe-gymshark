# Despliega las funciones del registro automatico de ventas online.
# Orden importante: primero registrar-venta-online (la nueva), luego las que la llaman.
$ErrorActionPreference = "Stop"
$ProjectRef = "yueajorzawaanubgekpm"
$Root = $PSScriptRoot

$cli = Get-Command supabase -ErrorAction SilentlyContinue
function Deploy-Fn($Name) {
    Write-Host "Desplegando $Name ..."
    if ($cli) {
        & supabase functions deploy $Name --no-verify-jwt --project-ref $ProjectRef
    } else {
        npx --yes supabase@latest functions deploy $Name --no-verify-jwt --project-ref $ProjectRef
    }
    if ($LASTEXITCODE -ne 0) { Write-Error "Fallo el despliegue de $Name" }
}

Set-Location $Root
Deploy-Fn "registrar-venta-online"
Deploy-Fn "mp-webhook"
Deploy-Fn "confirm-payment"
Deploy-Fn "admin-api"
Write-Host "Listo. Recarga el admin con Ctrl+F5."
