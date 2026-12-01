# Run in your own PowerShell terminal; the password is entered interactively and is not stored.
$ErrorActionPreference = 'Stop'
$projectRef = 'svszulwzqkdcvwhagibt'
$poolerHost = 'aws-1-ap-southeast-1.pooler.supabase.com'
$poolerUser = "postgres.$projectRef"
$certificate = 'D:\ZYRO-SAFE-BACKUPS\prod-ca-2021 (1).crt'
$backup = 'D:\ZYRO-SAFE-BACKUPS\zyro-main-svszulwzqkdcvwhagibt-20261125-175836-589aafeb.dump'
$supabaseCli = '.\node_modules\@supabase\cli-windows-x64\bin\supabase.exe'
$expected = @('20261124070000_platform_owner.sql', '20261124120000_subscription_foundation.sql')

if (-not (Test-Path -LiteralPath $certificate -PathType Leaf)) { throw 'CA certificate missing; preview stopped.' }
if (-not (Test-Path -LiteralPath $backup -PathType Leaf) -or (Get-Item -LiteralPath $backup).Length -lt 100000) { throw 'Verified backup missing; preview stopped.' }
if (-not (Test-Path -LiteralPath $supabaseCli -PathType Leaf)) { throw 'Local Supabase CLI binary missing; preview stopped.' }
if ($poolerHost -ne 'aws-1-ap-southeast-1.pooler.supabase.com' -or $poolerUser -ne 'postgres.svszulwzqkdcvwhagibt') { throw 'Main project pooler identity mismatch; preview stopped.' }

# Remove inherited database targets/passwords. This script never reads .env.local or .env.staging.
Get-ChildItem Env:PG* | ForEach-Object { Remove-Item -LiteralPath $_.PSPath }
Remove-Item Env:SUPABASE_DB_PASSWORD -ErrorAction SilentlyContinue
$env:SUPABASE_HOME = Join-Path $env:TEMP 'zyro-supabase-cli'
$env:PGSSLMODE = 'verify-full'
$env:PGSSLROOTCERT = $certificate
$env:PGCONNECT_TIMEOUT = '20'
$env:PGPASSWORD = $null

$cliVersion = (& $supabaseCli --version 2>&1 | Out-String).Trim()
if ($LASTEXITCODE -ne 0 -or $cliVersion -ne '3.4.0') { throw 'Supabase CLI is not the verified 3.4.0 release; preview stopped.' }

$url = 'postgresql://' + $poolerUser + '@' + $poolerHost + ':5432/postgres?sslmode=verify-full&sslrootcert=' + [uri]::EscapeDataString($certificate)
$parsed = [uri]$url
if ($parsed.Host -ne $poolerHost -or $parsed.Port -ne 5432 -or $parsed.UserInfo -ne $poolerUser -or $parsed.AbsolutePath -ne '/postgres') { throw 'Pooler URL identity mismatch; preview stopped.' }

$securePassword = Read-Host 'Enter MAIN project Session Pooler database password (input hidden)' -AsSecureString
if ($securePassword.Length -eq 0) { throw 'Empty password; preview stopped.' }
$pointer = [IntPtr]::Zero
try {
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($securePassword)
    $password = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
} finally {
    if ($pointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
    $securePassword.Dispose()
}

try {
    $env:PGPASSWORD = $password
    # The URL on the process command line intentionally contains NO password.
    # PowerShell 5 can turn redirected native stderr into NativeCommandError under
    # ErrorActionPreference=Stop. Capture both streams, then check the native exit code.
    $previousErrorAction = $ErrorActionPreference
    $previousNativeErrorAction = $PSNativeCommandUseErrorActionPreference
    try {
        $ErrorActionPreference = 'Continue'
        $PSNativeCommandUseErrorActionPreference = $false
        # Invoke the same installed CLI directly: cmd.exe splits the URL at '&'
        # when it passes through npx.cmd, dropping the sslrootcert parameter.
        $lines = @(& $supabaseCli db push --dry-run "--remote=$url" 2>&1 | ForEach-Object { [string]$_ })
        $exitCode = $LASTEXITCODE
        $result = $lines -join [Environment]::NewLine
    } finally {
        $ErrorActionPreference = $previousErrorAction
        $PSNativeCommandUseErrorActionPreference = $previousNativeErrorAction
    }
    $safeResult = $result.Replace($password, '[REDACTED]')
    $escapedPassword = [uri]::EscapeDataString($password)
    if ($escapedPassword -ne $password) { $safeResult = $safeResult.Replace($escapedPassword, '[REDACTED]') }
} finally {
    Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
    Remove-Variable password -ErrorAction SilentlyContinue
}

Write-Output 'DRY_RUN_OUTPUT_BEGIN'
Write-Output $safeResult.TrimEnd()
Write-Output 'DRY_RUN_OUTPUT_END'
Write-Output "DRY_RUN_EXIT_CODE=$exitCode"
if ($exitCode -ne 0) {
    Write-Output 'DRY_RUN_VERIFIED=NO'
    throw "Dry run failed (exit code $exitCode); no migrations were applied."
}

$actual = @([regex]::Matches($safeResult, '20\d{12}_[A-Za-z0-9_]+\.sql') | ForEach-Object { $_.Value })
if ($actual.Count -ne $expected.Count -or $actual[0] -ne $expected[0] -or $actual[1] -ne $expected[1]) {
    Write-Output 'DRY_RUN_VERIFIED=NO'
    throw 'Unexpected or unverified pending migration list; no migrations were applied.'
}
Write-Output 'DRY_RUN_VERIFIED=YES: exactly two expected migrations in order; no migrations applied.'
