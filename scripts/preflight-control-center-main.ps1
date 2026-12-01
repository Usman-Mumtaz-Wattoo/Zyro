# Read-only preflight for the three Control Center migrations. Run interactively.
# A fresh full backup is required before a migration preview; this script NEVER applies migrations.
$ErrorActionPreference = 'Stop'
$project = 'svszulwzqkdcvwhagibt'
$pooler = 'aws-1-ap-southeast-1.pooler.supabase.com'
$user = "postgres.$project"
$root = 'D:\ZYRO-SAFE-BACKUPS'
$cert = Join-Path $root 'prod-ca-2021 (1).crt'
$dump = 'C:\Program Files\PostgreSQL\19\bin\pg_dump.exe'
$restore = 'C:\Program Files\PostgreSQL\19\bin\pg_restore.exe'
$cli = '.\node_modules\@supabase\cli-windows-x64\bin\supabase.exe'
$expected = @(
  '20261201120000_platform_console_core.sql',
  '20261201120100_platform_billing.sql',
  '20261201120200_platform_insights.sql'
)
$hashes = @(
  '81EC496842CA73AA996D8A457B113534E3D00AFD65FB02B4AA56196ADE549F76',
  'B6830BB21806D58591D0690E057DB34AF7FC86B16C75544844A664251149621E',
  '5B466312FF29E3AB38BE1D456C80644280850A73FB2BD5EBA7FE715506566493'
)
if ($pooler -ne 'aws-1-ap-southeast-1.pooler.supabase.com' -or $user -ne 'postgres.svszulwzqkdcvwhagibt') { throw 'Main project identity mismatch.' }
foreach ($file in @($cert, $dump, $restore, $cli)) {
  if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw 'A certificate or required tool is missing; no connection was opened.' }
}
if (-not ([IO.File]::ReadAllText($cert).Contains('-----BEGIN CERTIFICATE-----'))) { throw 'CA certificate is invalid.' }
for ($i = 0; $i -lt $expected.Count; $i++) {
  $file = Join-Path 'supabase\migrations' $expected[$i]
  if (-not (Test-Path -LiteralPath $file -PathType Leaf) -or (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $hashes[$i]) {
    throw 'A Control Center migration changed since local review; no connection was opened.'
  }
}

# Reject inherited connection settings. No dotenv file is read.
Get-ChildItem Env:PG* | ForEach-Object { Remove-Item -LiteralPath $_.PSPath }
Remove-Item Env:SUPABASE_DB_PASSWORD -ErrorAction SilentlyContinue
Remove-Item Env:SUPABASE_YES -ErrorAction SilentlyContinue
$env:SUPABASE_HOME = Join-Path $env:TEMP 'zyro-supabase-cli'
$env:PGSSLMODE = 'verify-full'
$env:PGSSLROOTCERT = $cert
$env:PGCONNECT_TIMEOUT = '20'
$url = 'postgresql://' + $user + '@' + $pooler + ':5432/postgres?sslmode=verify-full&sslrootcert=' + [uri]::EscapeDataString($cert)
$parsed = [uri]$url
if ($parsed.Host -ne $pooler -or $parsed.Port -ne 5432 -or $parsed.UserInfo -ne $user -or $parsed.AbsolutePath -ne '/postgres') { throw 'Connection identity mismatch.' }

$secret = Read-Host 'Enter MAIN project Session Pooler database password (input hidden)' -AsSecureString
if ($secret.Length -eq 0) { throw 'Password missing.' }
$ptr = [IntPtr]::Zero
try {
  $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
  $password = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
} finally {
  if ($ptr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
  $secret.Dispose()
}
try {
  $env:PGPASSWORD = $password
  $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
  $backup = Join-Path $root "zyro-main-$project-control-center-$stamp.dump"
  if (Test-Path -LiteralPath $backup) { throw 'Backup already exists; refusing to overwrite.' }
  # The URI contains no password. pg_dump and the CLI receive it through PGPASSWORD only.
  $previous = $ErrorActionPreference
  $previousNative = $PSNativeCommandUseErrorActionPreference
  try {
    $ErrorActionPreference = 'Continue'
    $PSNativeCommandUseErrorActionPreference = $false
    $null = @(& $dump --dbname=$url --format=custom --file=$backup --no-password 2>&1)
    $dumpCode = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $previous
    $PSNativeCommandUseErrorActionPreference = $previousNative
  }
  if ($dumpCode -ne 0) { throw 'Full backup failed. Stop; do not deploy migrations.' }
  if ((Get-Item -LiteralPath $backup).Length -lt 100000) { throw 'Backup size is implausibly small. Stop.' }
  $archiveList = @(& $restore --list $backup)
  if ($LASTEXITCODE -ne 0 -or $archiveList.Count -lt 100 -or -not ($archiveList -match 'TABLE DATA.*public')) {
    throw 'Full backup archive inspection failed. Stop.'
  }
  Write-Output "BACKUP_VERIFIED=$backup"
  Write-Output "BACKUP_BYTES=$((Get-Item -LiteralPath $backup).Length)"
  Write-Output "ARCHIVE_ENTRIES=$($archiveList.Count)"

  # PowerShell 5.1 can turn native stderr into a terminating error. Capture and inspect exit code.
  $previous = $ErrorActionPreference
  $previousNative = $PSNativeCommandUseErrorActionPreference
  try {
    $ErrorActionPreference = 'Continue'
    $PSNativeCommandUseErrorActionPreference = $false
    $lines = @(& $cli db push --dry-run --skip-vault "--remote=$url" 2>&1 | ForEach-Object { [string]$_ })
    $code = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $previous
    $PSNativeCommandUseErrorActionPreference = $previousNative
  }
  $output = ($lines -join [Environment]::NewLine).Replace($password, '[REDACTED]').Replace($url, '[MAIN_DB_URL_REDACTED]')
  $encoded = [uri]::EscapeDataString($password)
  if ($encoded -ne $password) { $output = $output.Replace($encoded, '[REDACTED]') }
  Write-Output 'DRY_RUN_OUTPUT_BEGIN'
  Write-Output $output.TrimEnd()
  Write-Output 'DRY_RUN_OUTPUT_END'
  Write-Output "DRY_RUN_EXIT_CODE=$code"
  if ($code -ne 0 -or $output -notmatch 'DRY RUN:' -or $output -notmatch 'Target: custom Postgres \(aws-1-ap-southeast-1\.pooler\.supabase\.com:5432\)') {
    throw 'Migration preview failed or returned an unexpected target. No migrations were applied.'
  }
  $pending = @([regex]::Matches($output, '20\d{12}_[A-Za-z0-9_]+\.sql') | ForEach-Object { $_.Value })
  if (($pending -join ',') -ne ($expected -join ',')) { throw 'Migration preview differs from the three reviewed files. No migrations were applied.' }
  Write-Output 'PREFLIGHT_VERIFIED=YES: backup readable; exactly three expected migrations pending; no migrations applied.'
} finally {
  Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
  Remove-Variable password -ErrorAction SilentlyContinue
}
