# Run this script in a user-controlled PowerShell terminal. Never pass the password as an argument.
$ErrorActionPreference = 'Stop'
$backupDirectory = 'D:\ZYRO-SAFE-BACKUPS'
$certificate = Join-Path $backupDirectory 'prod-ca-2021 (1).crt'
$dump = 'C:\Program Files\PostgreSQL\19\bin\pg_dump.exe'
$restore = 'C:\Program Files\PostgreSQL\19\bin\pg_restore.exe'
$expectedHost = 'db.svszulwzqkdcvwhagibt.supabase.co'

if (-not (Test-Path -LiteralPath $backupDirectory -PathType Container)) { throw 'Backup directory is missing.' }
if (-not (Test-Path -LiteralPath $certificate -PathType Leaf)) { throw 'CA certificate is missing.' }
if (-not (Test-Path -LiteralPath $dump -PathType Leaf) -or -not (Test-Path -LiteralPath $restore -PathType Leaf)) { throw 'PostgreSQL backup tools are missing.' }
if (-not ([IO.File]::ReadAllText($certificate).Contains('-----BEGIN CERTIFICATE-----'))) { throw 'CA certificate format is invalid.' }

# The child process receives only these explicit connection parameters; no local env files are read.
Get-ChildItem Env:PG* | ForEach-Object { Remove-Item -LiteralPath $_.PSPath }
$env:PGHOST = $expectedHost
$env:PGPORT = '5432'
$env:PGDATABASE = 'postgres'
$env:PGUSER = 'postgres'
$env:PGSSLMODE = 'verify-full'
$env:PGSSLROOTCERT = $certificate
$env:PGCONNECT_TIMEOUT = '20'

$archive = Join-Path $backupDirectory ('zyro-main-svszulwzqkdcvwhagibt-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [guid]::NewGuid().ToString('N').Substring(0, 8) + '.dump')
$securePassword = Read-Host 'Enter MAIN project database password (input hidden)' -AsSecureString
if ($securePassword.Length -eq 0) { throw 'Empty password; backup cancelled.' }
$passwordPointer = [IntPtr]::Zero
try {
    $passwordPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($securePassword)
    $env:PGPASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($passwordPointer)
} finally {
    if ($passwordPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($passwordPointer) }
    $securePassword.Dispose()
}

try {
    # All schemas and data accessible to the PostgreSQL role; custom format for pg_restore.
    & $dump --host=$expectedHost --port=5432 --username=postgres --dbname=postgres --no-password --format=custom --file=$archive 2>$null
    if ($LASTEXITCODE -ne 0) { throw "pg_dump failed (exit code $LASTEXITCODE); no verified backup exists." }
} finally {
    Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
}

$file = Get-Item -LiteralPath $archive -ErrorAction Stop
if ($file.Length -lt 100000) { throw 'Archive is too small to treat as a plausible full database backup.' }
$toc = & $restore --list $archive 2>$null
if ($LASTEXITCODE -ne 0 -or -not $toc) { throw 'pg_restore could not read the archive.' }
$hasPublicData = @($toc | Where-Object { $_ -match ';\s+\d+\s+\d+\s+TABLE DATA public ' }).Count -gt 0
$hasAuth = @($toc | Where-Object { $_ -match ';\s+\d+\s+\d+\s+(TABLE|TABLE DATA) auth ' }).Count -gt 0
if (-not $hasPublicData -or -not $hasAuth) { throw 'Archive listing is missing public table data or Auth objects; backup requires review.' }

Write-Output ('BACKUP_VERIFIED path=' + $file.FullName)
Write-Output ('ARCHIVE_BYTES=' + $file.Length)
Write-Output ('ARCHIVE_ENTRIES=' + @($toc).Count)
Write-Output 'PUBLIC_TABLE_DATA=present AUTH_OBJECTS=present RESTORE_TESTED=no'
