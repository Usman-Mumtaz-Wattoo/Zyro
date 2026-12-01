# Authorized deployment of exactly two reviewed migrations to the main ZYRO project.
# Run in an interactive PowerShell terminal. No connection string or password is saved.
$ErrorActionPreference = 'Stop'
$project = 'svszulwzqkdcvwhagibt'
$hostName = 'aws-1-ap-southeast-1.pooler.supabase.com'
$userName = "postgres.$project"
$rootCert = 'D:\ZYRO-SAFE-BACKUPS\prod-ca-2021 (1).crt'
$backup = 'D:\ZYRO-SAFE-BACKUPS\zyro-main-svszulwzqkdcvwhagibt-20261125-175836-589aafeb.dump'
$restore = 'C:\Program Files\PostgreSQL\19\bin\pg_restore.exe'
$cli = '.\node_modules\@supabase\cli-windows-x64\bin\supabase.exe'
$expected = @('20261124070000_platform_owner.sql', '20261124120000_subscription_foundation.sql')
$hashes = @('DE76BF3CE0025C5BDBEF0854AA2B475DCF273CF6B187C9752E7E9F2D8487C1E1', 'C7EA3E82E7C50E090DF2EC00F163E9D450E855B96876E4207D17EDCF18020CC5')

if ($hostName -ne 'aws-1-ap-southeast-1.pooler.supabase.com' -or $userName -ne 'postgres.svszulwzqkdcvwhagibt') { throw 'Target mismatch. Nothing was applied.' }
foreach ($file in @($rootCert, $backup, $restore, $cli)) {
    if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw 'A required local prerequisite is missing. Nothing was applied.' }
}
if ((Get-Item -LiteralPath $backup).Length -lt 100000) { throw 'Backup is too small. Nothing was applied.' }
$archiveList = & $restore --list $backup 2>$null
if ($LASTEXITCODE -ne 0 -or @($archiveList).Count -lt 100) { throw 'Backup archive is not readable. Nothing was applied.' }
if (-not ([IO.File]::ReadAllText($rootCert).Contains('-----BEGIN CERTIFICATE-----'))) { throw 'CA certificate is invalid. Nothing was applied.' }
for ($i = 0; $i -lt $expected.Count; $i++) {
    $path = Join-Path 'supabase\migrations' $expected[$i]
    if (-not (Test-Path -LiteralPath $path -PathType Leaf) -or (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash -ne $hashes[$i]) { throw 'A reviewed migration differs from the approved file. Nothing was applied.' }
}

Get-ChildItem Env:PG* | ForEach-Object { Remove-Item -LiteralPath $_.PSPath }
Remove-Item Env:SUPABASE_DB_PASSWORD -ErrorAction SilentlyContinue
Remove-Item Env:SUPABASE_YES -ErrorAction SilentlyContinue
$env:SUPABASE_HOME = Join-Path $env:TEMP 'zyro-supabase-cli'
$env:PGSSLMODE = 'verify-full'
$env:PGSSLROOTCERT = $rootCert
$env:PGCONNECT_TIMEOUT = '20'
if ((& $cli --version 2>&1 | Out-String).Trim() -ne '3.4.0' -or $LASTEXITCODE -ne 0) { throw 'Supabase CLI version mismatch. Nothing was applied.' }

$url = 'postgresql://' + $userName + '@' + $hostName + ':5432/postgres?sslmode=verify-full&sslrootcert=' + [uri]::EscapeDataString($rootCert)
$parsed = [uri]$url
if ($parsed.Host -ne $hostName -or $parsed.Port -ne 5432 -or $parsed.UserInfo -ne $userName -or $parsed.AbsolutePath -ne '/postgres') { throw 'Connection target mismatch. Nothing was applied.' }

$secure = Read-Host 'Enter MAIN project Session Pooler database password (input hidden)' -AsSecureString
if ($secure.Length -eq 0) { throw 'Password not entered. Nothing was applied.' }
$ptr = [IntPtr]::Zero
try {
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    $password = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
} finally {
    if ($ptr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
    $secure.Dispose()
}

function Invoke-SafeCli([string[]] $arguments) {
    $prior = $ErrorActionPreference
    $priorNative = $PSNativeCommandUseErrorActionPreference
    try {
        $ErrorActionPreference = 'Continue'
        $PSNativeCommandUseErrorActionPreference = $false
        $lines = @(& $cli @arguments 2>&1 | ForEach-Object { [string]$_ })
        $code = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $prior
        $PSNativeCommandUseErrorActionPreference = $priorNative
    }
    $out = $lines -join [Environment]::NewLine
    $out = $out.Replace($password, '[REDACTED]')
    $encoded = [uri]::EscapeDataString($password)
    if ($encoded -ne $password) { $out = $out.Replace($encoded, '[REDACTED]') }
    return @{ ExitCode = $code; Text = $out }
}

try {
    $env:PGPASSWORD = $password
    $preflight = Invoke-SafeCli @('db', 'push', '--dry-run', '--skip-vault', "--remote=$url")
    Write-Output 'PREFLIGHT_OUTPUT_BEGIN'
    Write-Output $preflight.Text.TrimEnd()
    Write-Output 'PREFLIGHT_OUTPUT_END'
    if ($preflight.ExitCode -ne 0 -or $preflight.Text -notmatch 'DRY RUN:') { throw 'Preflight dry run failed. Nothing was applied.' }
    $pending = @([regex]::Matches($preflight.Text, '20\d{12}_[A-Za-z0-9_]+\.sql') | ForEach-Object { $_.Value })
    if ($pending.Count -ne 2 -or $pending[0] -ne $expected[0] -or $pending[1] -ne $expected[1]) { throw 'Pending migrations differ from the two approved files. Nothing was applied.' }

    Write-Output 'PREFLIGHT_VERIFIED: applying only the two approved migrations in order.'
    $deployment = Invoke-SafeCli @('db', 'push', '--skip-vault', '--yes', "--remote=$url")
    Write-Output 'DEPLOYMENT_OUTPUT_BEGIN'
    Write-Output $deployment.Text.TrimEnd()
    Write-Output 'DEPLOYMENT_OUTPUT_END'
    Write-Output "DEPLOYMENT_EXIT_CODE=$($deployment.ExitCode)"
    if ($deployment.ExitCode -ne 0) { throw 'Deployment failed. Stop without retrying; inspect the migration history before any further action.' }

    $verify = Invoke-SafeCli @('db', 'push', '--dry-run', '--skip-vault', "--remote=$url")
    Write-Output 'POST_DEPLOYMENT_OUTPUT_BEGIN'
    Write-Output $verify.Text.TrimEnd()
    Write-Output 'POST_DEPLOYMENT_OUTPUT_END'
    if ($verify.ExitCode -ne 0 -or $verify.Text -notmatch 'DRY RUN:' -or $verify.Text -match '20\d{12}_[A-Za-z0-9_]+\.sql') { throw 'Post-deployment migration state needs read-only investigation. Do not rerun deployment.' }
    Write-Output 'MIGRATION_PUSH_VERIFIED: no pending migrations remain.'
} finally {
    Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
    Remove-Variable password -ErrorAction SilentlyContinue
}
