# Operator-only; run after confirming the invited Auth user is verified.
param(
    [Parameter(Mandatory = $true)]
    [ValidatePattern('^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$')]
    [string] $AuthUserId
)
$ErrorActionPreference = 'Stop'
$certificate = 'D:\ZYRO-SAFE-BACKUPS\prod-ca-2021 (1).crt'
if (-not (Test-Path -LiteralPath $certificate -PathType Leaf)) { throw 'The main-project CA certificate is missing.' }
if (-not (Test-Path -LiteralPath 'scripts\platform-owner.mjs' -PathType Leaf)) { throw 'Platform-owner provisioning code is missing.' }

# Never load .env.local or inherit a different PostgreSQL service or database URL.
Get-ChildItem Env:PG* | ForEach-Object { Remove-Item -LiteralPath $_.PSPath }
$env:NEXT_PUBLIC_SUPABASE_URL = 'https://svszulwzqkdcvwhagibt.supabase.co'
$env:ZYRO_PLATFORM_OWNER_EMAIL = 'usmanmumtazwattoo@gmail.com'
$env:PGHOST = 'aws-1-ap-southeast-1.pooler.supabase.com'
$env:PGPORT = '5432'
$env:PGUSER = 'postgres.svszulwzqkdcvwhagibt'
$env:PGDATABASE = 'postgres'
$env:PGSSLMODE = 'verify-full'
$env:PGSSLROOTCERT = $certificate
$secret = Read-Host 'Enter MAIN project database password (input hidden)' -AsSecureString
if ($secret.Length -eq 0) { throw 'No password entered; nothing was provisioned.' }
$pointer = [IntPtr]::Zero
try {
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
    $env:PGPASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
} finally {
    if ($pointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
    $secret.Dispose()
}
try {
    & node scripts/platform-owner.mjs provision $AuthUserId
    if ($LASTEXITCODE -ne 0) { throw 'Provisioning failed. Verify the Auth user ID and confirmed email; do not retry blindly.' }
    Write-Output 'Platform-owner record provisioned. A verified AAL2 session is still required for access.'
} finally {
    Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
}
