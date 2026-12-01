# Deploy the paid catalog only after creating a fresh full archive with backup-main-supabase.ps1.
# Run in an interactive PowerShell terminal. No connection string or password is saved.
param([Parameter(Mandatory = $true)][string] $BackupPath)
$ErrorActionPreference = 'Stop'
$project = 'svszulwzqkdcvwhagibt'
$hostName = 'aws-1-ap-southeast-1.pooler.supabase.com'
$userName = "postgres.$project"
$rootCert = 'D:\ZYRO-SAFE-BACKUPS\prod-ca-2021 (1).crt'
$backupDirectory = 'D:\ZYRO-SAFE-BACKUPS'
$backup = [IO.Path]::GetFullPath($BackupPath)
$restore = 'C:\Program Files\PostgreSQL\19\bin\pg_restore.exe'
$cli = '.\node_modules\@supabase\cli-windows-x64\bin\supabase.exe'
$expected = @('20261201120300_paid_catalog.sql')
$hashes = @('5C460ADA94ED613041B90BBF21FDE270E099792DFC77280E7A2BE0DE21ADD6C8')

if ($hostName -ne 'aws-1-ap-southeast-1.pooler.supabase.com' -or $userName -ne 'postgres.svszulwzqkdcvwhagibt') { throw 'Target mismatch. Nothing was applied.' }
if (-not $backup.StartsWith($backupDirectory + '\', [StringComparison]::OrdinalIgnoreCase) -or
    [IO.Path]::GetFileName($backup) -notmatch '^zyro-main-svszulwzqkdcvwhagibt-.*\.dump$') {
    throw 'Backup path must identify a main-project archive outside the repository. Nothing was applied.'
}
foreach ($file in @($rootCert, $backup, $restore, $cli)) {
    if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw 'A required local prerequisite is missing. Nothing was applied.' }
}
$backupFile = Get-Item -LiteralPath $backup
if ($backupFile.Length -lt 500000 -or $backupFile.LastWriteTimeUtc -lt [DateTime]::UtcNow.AddHours(-4) -or
    $backupFile.LastWriteTimeUtc -lt (Get-Item -LiteralPath (Join-Path 'supabase\migrations' $expected[0])).LastWriteTimeUtc) {
    throw 'A fresh full backup created after the migration is required. Nothing was applied.'
}
$archiveList = & $restore --list $backup 2>$null
if ($LASTEXITCODE -ne 0 -or @($archiveList).Count -lt 1000 -or -not ($archiveList -match 'TABLE DATA.*public') -or -not ($archiveList -match 'auth')) { throw 'Backup archive is incomplete or unreadable. Nothing was applied.' }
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
    $out = $out.Replace($password, '[REDACTED]').Replace($url, '[MAIN_DB_URL_REDACTED]')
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
    if ($preflight.ExitCode -ne 0 -or $preflight.Text -notmatch 'DRY RUN:' -or $preflight.Text -notmatch 'Target: custom Postgres \(aws-1-ap-southeast-1\.pooler\.supabase\.com:5432\)') { throw 'Preflight dry run failed or targeted a different database. Nothing was applied.' }
    $pending = @([regex]::Matches($preflight.Text, '20\d{12}_[A-Za-z0-9_]+\.sql') | ForEach-Object { $_.Value })
    if (($pending -join ',') -ne ($expected -join ',')) { throw 'Pending migrations differ from the reviewed paid catalog. Nothing was applied.' }

    Write-Output 'PREFLIGHT_VERIFIED: applying only the reviewed paid catalog migration.'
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
