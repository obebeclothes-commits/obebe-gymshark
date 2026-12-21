# Despliega las funciones de: venta automatica de pedidos online + correo al cliente.
# Orden importante: primero las nuevas, luego las que las llaman.
$ErrorActionPreference = "Stop"
$ProjectRef = "yueajorzawaanubgekpm"
$Root = $PSScriptRoot
Set-Location $Root

# Copia espejo en scripts/supabase (como los otros deploy)
foreach ($n in "registrar-venta-online","enviar-correo-pedido","mp-webhook","confirm-payment","create-shipment") {
    $dst = Join-Path $Root "scripts\supabase\functions\$n"
    New-Item -ItemType Directory -Force -Path $dst | Out-Null
    Copy-Item -LiteralPath (Join-Path $Root "supabase\functions\$n\index.ts") -Destination (Join-Path $dst "index.ts") -Force
}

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

Deploy-Fn "registrar-venta-online"
Deploy-Fn "enviar-correo-pedido"
Deploy-Fn "create-shipment"
Deploy-Fn "mp-webhook"
Deploy-Fn "confirm-payment"
Deploy-Fn "admin-api"
Write-Host "Listo. Recarga el admin con Ctrl+F5."
