#Requires -Version 5.1
<#
  AromaByte Pre-Migration-012 Backup & Disposable PG 17.12 Restore Validation
  STATUS: NOT EXECUTED YET — REQUIRES CHECKPOINT 1 & CHECKPOINT 2 APPROVAL
  SAFETY: Strictly read-only on remote aromabyte-dev (ddomvruuubowwroiscwf).
          Writes external dumps ONLY to E:\Backups\aromabyte-dev\ (never inside Git repo).
          Uses ACL-protected temporary PGPASSFILE (UTF-8 without BOM) with outermost finally cleanup.
#>
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)

function Write-Utf8NoBom {
  param([Parameter(Mandatory)][string]$Path, [Parameter(Mandatory)][AllowEmptyString()][string]$Content)
  [System.IO.File]::WriteAllText($Path, $Content, $Utf8NoBom)
}

function Escape-PgPassField {
  param([Parameter(Mandatory)][string]$Value)
  return $Value.Replace('\', '\\').Replace(':', '\:')
}

function Invoke-NativeChecked {
  param(
    [Parameter(Mandatory)][string]$Executable,
    [string[]]$Arguments = @(),
    [string]$StepName = $Executable,
    [string]$StdoutPath = $null,
    [string]$StderrPath = $null
  )
  $prevEap = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  $tmpErr = [System.IO.Path]::GetTempFileName()
  try {
    $outLines = & $Executable @Arguments 2> $tmpErr
    $code = $LASTEXITCODE
    $errText = ""
    if (Test-Path $tmpErr) {
      $errText = [System.IO.File]::ReadAllText($tmpErr, $Utf8NoBom)
      if ($StderrPath) { Write-Utf8NoBom -Path $StderrPath -Content $errText }
    }
    $outText = ($outLines | Out-String)
    if ($StdoutPath) { Write-Utf8NoBom -Path $StdoutPath -Content $outText }
    if ($code -ne 0) {
      throw "$StepName failed with exit code $code. Details: $errText"
    }
    return $outText
  }
  finally {
    $ErrorActionPreference = $prevEap
    if (Test-Path $tmpErr) { Remove-Item -Force $tmpErr -ErrorAction SilentlyContinue }
  }
}

$RepoDir = "E:\DATHEON InternShip\Datheon_Full_Stack_Web_Development_Internship\Task-4-Ecommerce"
$PgBin   = "C:\Program Files\PostgreSQL\17\bin"
foreach ($exe in @("pg_dump.exe", "pg_restore.exe", "psql.exe", "initdb.exe", "pg_ctl.exe", "pg_isready.exe")) {
  $exePath = Join-Path $PgBin $exe
  if (-not (Test-Path $exePath)) {
    throw "Required PostgreSQL 17 binary missing: $exePath. Complete Checkpoint 1 first."
  }
  $exeVer = Invoke-NativeChecked -Executable $exePath -Arguments @("--version") -StepName "$exe --version"
  if ($exeVer -notmatch '17\.12') {
    throw "Expected PostgreSQL 17.12 for $exe; found: $exeVer"
  }
}
$env:PATH = "$PgBin;$env:PATH"

$Stamp         = Get-Date -Format 'yyyyMMdd_HHmmss'
$BackupRoot    = "E:\Backups\aromabyte-dev\pre_m012_$Stamp"
$StorageDir    = Join-Path $BackupRoot "storage_objects\product-images"
$PgTestData    = "E:\Backups\aromabyte-dev\_disposable_pg17_test_$Stamp"
$TempPassFile  = Join-Path $env:TEMP ("ab_pgpass_" + [guid]::NewGuid().ToString("N") + ".conf")
$AclUser       = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
if ([string]::IsNullOrWhiteSpace($AclUser)) { $AclUser = "$($env:USERDOMAIN)\$($env:USERNAME)" }
$ReservedRegex = '^(pg_|postgres$|anon$|authenticated$|service_role$|authenticator$|dashboard_user$|pgbouncer$|supabase_|pgsodium_|pgtle_admin$|cli_login_)'

foreach ($pgVar in @('PGPASSWORD', 'PGPASSFILE', 'PGDATA', 'PGHOST', 'PGPORT', 'PGUSER', 'PGDATABASE')) {
  Remove-Item "Env:$pgVar" -ErrorAction SilentlyContinue
}
$env:PGSSLMODE = "require"

try {
  New-Item -ItemType Directory -Path $BackupRoot, $StorageDir -Force | Out-Null
  Invoke-NativeChecked -Executable "icacls.exe" `
    -Arguments @($BackupRoot, "/inheritance:r", "/grant:r", "${AclUser}:(OI)(CI)F") `
    -StepName "Lock BackupRoot ACL" | Out-Null

  $RawPoolerHost = (Read-Host "Enter Supabase IPv4 Session Pooler Host").Trim()
  $PoolerHost = $RawPoolerHost
  $PoolerPort = "5432"
  if ($RawPoolerHost -match '^([^:\s]+):(\d{2,5})$') {
    $PoolerHost = $Matches[1]
    $PoolerPort = $Matches[2]
  }
  $DbUser     = (Read-Host "Enter Session Pooler DB Username").Trim()
  $SecurePass = Read-Host "Enter Supabase DB Password (masked)" -AsSecureString
  if ([string]::IsNullOrWhiteSpace($PoolerHost) -or [string]::IsNullOrWhiteSpace($DbUser)) {
    throw "Pooler host and username are required."
  }

  $Bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($SecurePass)
  $PlainPw = $null
  $PgPassLine = $null
  try {
    $PlainPw = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($Bstr)
    if ([string]::IsNullOrWhiteSpace($PlainPw)) { throw "Empty database password rejected." }
    $PgPassLine = "{0}:{1}:postgres:{2}:{3}`n" -f `
      (Escape-PgPassField $PoolerHost), `
      $PoolerPort, `
      (Escape-PgPassField $DbUser), `
      (Escape-PgPassField $PlainPw)

    Write-Utf8NoBom -Path $TempPassFile -Content ""
    Invoke-NativeChecked -Executable "icacls.exe" `
      -Arguments @($TempPassFile, "/inheritance:r", "/grant:r", "${AclUser}:(R,W)") `
      -StepName "Lock PGPASSFILE ACL" | Out-Null
    Write-Utf8NoBom -Path $TempPassFile -Content $PgPassLine
    $env:PGPASSFILE = $TempPassFile
  }
  finally {
    [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($Bstr)
    $PlainPw = $null
    $PgPassLine = $null
    if ($SecurePass) { $SecurePass.Dispose() }
  }

  $PgConnArgs = @("-w", "-h", $PoolerHost, "-p", $PoolerPort, "-U", $DbUser, "-d", "postgres")

  # Step 1: Baseline Inventories (Extensions, ACL Roles, Auth Refs, Counts)
  $ExtSql = "SELECT e.extname, e.extversion, n.nspname AS ext_schema FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace ORDER BY e.extname;"
  Invoke-NativeChecked -Executable "psql.exe" -StepName "Source Extensions Query" `
    -Arguments ($PgConnArgs + @("-v", "ON_ERROR_STOP=1", "--csv", "-c", $ExtSql)) `
    -StdoutPath (Join-Path $BackupRoot "08a_source_extensions.csv") | Out-Null

  $ExtDepsSql = @"
SELECT DISTINCT dep_schema, extname, extversion, ext_schema
FROM (
  SELECT n_obj.nspname AS dep_schema, e.extname, e.extversion, n_ext.nspname AS ext_schema
  FROM pg_depend d
  JOIN pg_extension e ON e.oid = d.refobjid AND d.refclassid = 'pg_extension'::regclass
  JOIN pg_class c ON c.oid = d.objid AND d.classid = 'pg_class'::regclass
  JOIN pg_namespace n_obj ON n_obj.oid = c.relnamespace
  JOIN pg_namespace n_ext ON n_ext.oid = e.extnamespace
  WHERE n_obj.nspname IN ('public', 'storage')
  UNION ALL
  SELECT n_obj.nspname, e.extname, e.extversion, n_ext.nspname
  FROM pg_depend d
  JOIN pg_extension e ON e.oid = d.refobjid AND d.refclassid = 'pg_extension'::regclass
  JOIN pg_proc p ON p.oid = d.objid AND d.classid = 'pg_proc'::regclass
  JOIN pg_namespace n_obj ON n_obj.oid = p.pronamespace
  JOIN pg_namespace n_ext ON n_ext.oid = e.extnamespace
  WHERE n_obj.nspname IN ('public', 'storage')
  UNION ALL
  SELECT n_obj.nspname, e.extname, e.extversion, n_ext.nspname
  FROM pg_depend d
  JOIN pg_extension e ON e.oid = d.refobjid AND d.refclassid = 'pg_extension'::regclass
  JOIN pg_type t ON t.oid = d.objid AND d.classid = 'pg_type'::regclass
  JOIN pg_namespace n_obj ON n_obj.oid = t.typnamespace
  JOIN pg_namespace n_ext ON n_ext.oid = e.extnamespace
  WHERE n_obj.nspname IN ('public', 'storage')
) deps
ORDER BY dep_schema, extname;
"@
  Invoke-NativeChecked -Executable "psql.exe" -StepName "Extension Dependency Query" `
    -Arguments ($PgConnArgs + @("-v", "ON_ERROR_STOP=1", "--csv", "-c", $ExtDepsSql)) `
    -StdoutPath (Join-Path $BackupRoot "08c_required_extension_deps.csv") | Out-Null

  $AclRolesSql = @"
WITH all_grantees AS (
  SELECT (aclexplode(nspacl)).grantee AS role_oid FROM pg_namespace WHERE nspname IN ('public','storage') AND nspacl IS NOT NULL
  UNION
  SELECT (aclexplode(relacl)).grantee FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','storage') AND c.relacl IS NOT NULL
  UNION
  SELECT (aclexplode(proacl)).grantee FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('public','storage') AND p.proacl IS NOT NULL
  UNION
  SELECT (aclexplode(typacl)).grantee FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname IN ('public','storage') AND t.typacl IS NOT NULL
  UNION
  SELECT (aclexplode(defaclacl)).grantee FROM pg_default_acl d JOIN pg_namespace n ON n.oid=d.defaclnamespace WHERE n.nspname IN ('public','storage') AND d.defaclacl IS NOT NULL
  UNION
  SELECT r.oid FROM pg_policies pol, unnest(pol.roles) AS rname JOIN pg_roles r ON r.rolname = rname WHERE pol.schemaname IN ('public','storage')
)
SELECT DISTINCT r.rolname,
  CASE WHEN r.rolname ~ '$ReservedRegex' THEN 'RESERVED_PLATFORM' ELSE 'CUSTOM_APPLICATION' END AS role_class
FROM all_grantees g
JOIN pg_roles r ON r.oid = g.role_oid
WHERE g.role_oid <> 0 AND r.rolname <> 'postgres'
ORDER BY role_class, r.rolname;
"@
  Invoke-NativeChecked -Executable "psql.exe" -StepName "ACL Roles Inventory" `
    -Arguments ($PgConnArgs + @("-v", "ON_ERROR_STOP=1", "--csv", "-c", $AclRolesSql)) `
    -StdoutPath (Join-Path $BackupRoot "06c_required_acl_roles.csv") | Out-Null

  $AuthRefsSql = @"
SELECT source_kind, object_name, match_expr FROM (
  SELECT 'function' AS source_kind, p.proname AS object_name, m[1] AS match_expr
  FROM pg_proc p, regexp_matches(pg_get_functiondef(p.oid), '\bauth\.[a-z_]+\(', 'g') m
  WHERE p.pronamespace = 'public'::regnamespace AND p.prokind IN ('f','p')
  UNION ALL
  SELECT 'policy', pol.tablename || '.' || pol.policyname, m[1]
  FROM pg_policies pol, regexp_matches(coalesce(pol.qual,'') || ' ' || coalesce(pol.with_check,''), '\bauth\.[a-z_]+\(', 'g') m
  WHERE pol.schemaname IN ('public','storage')
) s
ORDER BY source_kind, object_name, match_expr;
"@
  Invoke-NativeChecked -Executable "psql.exe" -StepName "Auth Refs Inventory" `
    -Arguments ($PgConnArgs + @("-v", "ON_ERROR_STOP=1", "--csv", "-c", $AuthRefsSql)) `
    -StdoutPath (Join-Path $BackupRoot "05d_auth_function_refs.csv") | Out-Null

  $RowCountsSql = @"
SELECT tablename, (xpath('/row/cnt/text()', xml_count))[1]::text::int AS row_count
FROM (
  SELECT tablename, query_to_xml(format('SELECT count(*) AS cnt FROM public.%I', tablename), false, true, '') AS xml_count
  FROM pg_tables WHERE schemaname = 'public'
) t ORDER BY tablename;
"@
  Invoke-NativeChecked -Executable "psql.exe" -StepName "Source Public Row Counts" `
    -Arguments ($PgConnArgs + @("-v", "ON_ERROR_STOP=1", "--csv", "-c", $RowCountsSql)) `
    -StdoutPath (Join-Path $BackupRoot "08b_source_public_counts.csv") | Out-Null

  $ObjCountsSql = @"
SELECT
  (SELECT count(*) FROM pg_tables WHERE schemaname = 'public') AS public_tables,
  (SELECT count(*) FROM pg_constraint WHERE connamespace = 'public'::regnamespace) AS public_constraints,
  (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace) AS public_functions,
  (SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid WHERE c.relnamespace='public'::regnamespace AND NOT t.tgisinternal) AS public_triggers,
  (SELECT count(*) FROM pg_policies WHERE schemaname = 'public') AS public_policies,
  (SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid WHERE c.relnamespace='storage'::regnamespace AND NOT t.tgisinternal) AS storage_triggers,
  (SELECT count(*) FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects') AS storage_object_policies,
  (SELECT count(*) FROM storage.objects) AS storage_objects_count;
"@
  Invoke-NativeChecked -Executable "psql.exe" -StepName "Source Structural Counts" `
    -Arguments ($PgConnArgs + @("-v", "ON_ERROR_STOP=1", "--csv", "-c", $ObjCountsSql)) `
    -StdoutPath (Join-Path $BackupRoot "08f_source_object_counts.csv") | Out-Null

  $ExpectedPreM012Tables = @(
    'addresses', 'admin_audit_logs', 'cart_items', 'categories',
    'currencies', 'currency_rates', 'notifications', 'order_items',
    'order_status_history', 'orders', 'payments', 'product_images',
    'products', 'profiles', 'shipments', 'shipping_methods',
    'shipping_rates', 'shipping_zone_countries', 'shipping_zones',
    'store_settings', 'wishlist_items', 'wishlists'
  )
  $SrcCounts = @(Import-Csv (Join-Path $BackupRoot "08b_source_public_counts.csv"))
  $ActualTables = @($SrcCounts | ForEach-Object { $_.tablename } | Sort-Object -Unique)
  $SrcObjRows = @(Import-Csv (Join-Path $BackupRoot "08f_source_object_counts.csv"))
  if ($SrcObjRows.Count -lt 1) { throw "08f_source_object_counts.csv returned 0 rows." }
  $SrcObjMeta = $SrcObjRows[0]
  if ([int]$SrcObjMeta.public_tables -ne 22 -or $ActualTables.Count -ne 22) {
    throw "Expected 22 public tables on source pre-M012 schema; found count=$($SrcObjMeta.public_tables) csv=$($ActualTables.Count)"
  }
  if ($ActualTables -contains 'payment_transactions') {
    throw "Unexpected post-M012 table 'payment_transactions' already exists on pre-M012 source."
  }
  $TableDiff = @(Compare-Object -ReferenceObject $ExpectedPreM012Tables -DifferenceObject $ActualTables)
  if ($TableDiff.Count -gt 0) {
    throw "Unexpected public table inventory mismatch on pre-M012 source: $($TableDiff | Out-String)"
  }

  # Step 2: Logical Exports (public, migration history, auth data archive, roles, storage DDL & metadata)
  Invoke-NativeChecked -Executable "pg_dump.exe" -StepName "Dump 01_public_full.dump" `
    -Arguments ($PgConnArgs + @("-Fc", "--schema=public", "-f", (Join-Path $BackupRoot "01_public_full.dump"))) | Out-Null
  Invoke-NativeChecked -Executable "pg_dump.exe" -StepName "Dump 02_public_schema.sql" `
    -Arguments ($PgConnArgs + @("--schema=public", "--schema-only", "-f", (Join-Path $BackupRoot "02_public_schema.sql"))) | Out-Null
  Invoke-NativeChecked -Executable "pg_dump.exe" -StepName "Dump 03_public_data.sql" `
    -Arguments ($PgConnArgs + @("--schema=public", "--data-only", "--column-inserts", "-f", (Join-Path $BackupRoot "03_public_data.sql"))) | Out-Null
  Invoke-NativeChecked -Executable "pg_dump.exe" -StepName "Dump 04_supabase_migrations.sql" `
    -Arguments ($PgConnArgs + @("--schema=supabase_migrations", "-f", (Join-Path $BackupRoot "04_supabase_migrations.sql"))) | Out-Null
  Invoke-NativeChecked -Executable "pg_dump.exe" -StepName "Dump 05_auth_data_supabase_only.sql" `
    -Arguments ($PgConnArgs + @("--schema=auth", "--data-only", "--column-inserts", "--exclude-table=auth.schema_migrations", "-f", (Join-Path $BackupRoot "05_auth_data_supabase_only.sql"))) | Out-Null

  Invoke-NativeChecked -Executable "psql.exe" -StepName "Export 05b_auth_user_refs_for_test.csv" `
    -Arguments ($PgConnArgs + @("-v", "ON_ERROR_STOP=1", "-c", "COPY (SELECT id, created_at FROM auth.users ORDER BY created_at) TO STDOUT WITH CSV HEADER")) `
    -StdoutPath (Join-Path $BackupRoot "05b_auth_user_refs_for_test.csv") | Out-Null

  $AuthTrigSql = @"
SELECT coalesce(string_agg(format('DROP TRIGGER IF EXISTS %I ON auth.users; %s;', t.tgname, pg_get_triggerdef(t.oid, true)), E'\n'), '-- no custom auth triggers')
FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
WHERE t.tgrelid = 'auth.users'::regclass AND NOT t.tgisinternal AND p.pronamespace = 'public'::regnamespace;
"@
  Invoke-NativeChecked -Executable "psql.exe" -StepName "Export 05c_auth_custom_triggers.sql" `
    -Arguments ($PgConnArgs + @("-v", "ON_ERROR_STOP=1", "-Atc", $AuthTrigSql)) `
    -StdoutPath (Join-Path $BackupRoot "05c_auth_custom_triggers.sql") | Out-Null

  $CustomRoleSql = @"
SELECT coalesce(string_agg(format('DO `$`$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = %L) THEN CREATE ROLE %I NOLOGIN; END IF; END `$`$;', rolname, rolname), E'\n' ORDER BY rolname), '-- no custom roles defined')
FROM pg_roles WHERE rolname !~ '$ReservedRegex';
"@
  Invoke-NativeChecked -Executable "psql.exe" -StepName "Export 06_custom_roles.sql" `
    -Arguments ($PgConnArgs + @("-v", "ON_ERROR_STOP=1", "-Atc", $CustomRoleSql)) `
    -StdoutPath (Join-Path $BackupRoot "06_custom_roles.sql") | Out-Null

  $StorageDump = Join-Path $BackupRoot "07_storage_schema.dump"
  Invoke-NativeChecked -Executable "pg_dump.exe" -StepName "Dump 07_storage_schema.dump" `
    -Arguments ($PgConnArgs + @("-Fc", "--schema=storage", "--schema-only", "-f", $StorageDump)) | Out-Null

  $StorageAllToc  = Invoke-NativeChecked -Executable "pg_restore.exe" -Arguments @("--list", $StorageDump) -StepName "pg_restore -l storage"
  $TocLines       = $StorageAllToc -split "`r?`n"
  $BaseTocPath    = Join-Path $BackupRoot "07_storage_base.list"
  $PolicyTocPath  = Join-Path $BackupRoot "07c_storage_policies.list"
  $TriggerTocPath = Join-Path $BackupRoot "07d_storage_triggers.list"

  $BaseLines    = $TocLines | Where-Object { $_ -and $_ -notmatch '^\d+;\s+\d+\s+\d+\s+(POLICY|TRIGGER|EVENT TRIGGER)\b' }
  $PolicyLines  = $TocLines | Where-Object { $_ -match '^\s*;' -or $_ -match '^\d+;\s+\d+\s+\d+\s+POLICY\b' }
  $TriggerLines = $TocLines | Where-Object { $_ -match '^\s*;' -or $_ -match '^\d+;\s+\d+\s+\d+\s+TRIGGER\b' }

  Write-Utf8NoBom -Path $BaseTocPath    -Content ($BaseLines -join "`n")
  Write-Utf8NoBom -Path $PolicyTocPath  -Content ($PolicyLines -join "`n")
  Write-Utf8NoBom -Path $TriggerTocPath -Content ($TriggerLines -join "`n")

  Invoke-NativeChecked -Executable "pg_restore.exe" -StepName "Generate 07_storage_base_tables_and_funcs.sql" `
    -Arguments @("--no-owner", "-L", $BaseTocPath, "-f", (Join-Path $BackupRoot "07_storage_base_tables_and_funcs.sql"), $StorageDump) | Out-Null
  Invoke-NativeChecked -Executable "pg_restore.exe" -StepName "Generate 07c_storage_policies.sql" `
    -Arguments @("--no-owner", "-L", $PolicyTocPath, "-f", (Join-Path $BackupRoot "07c_storage_policies.sql"), $StorageDump) | Out-Null
  Invoke-NativeChecked -Executable "pg_restore.exe" -StepName "Generate 07d_storage_triggers.sql" `
    -Arguments @("--no-owner", "-L", $TriggerTocPath, "-f", (Join-Path $BackupRoot "07d_storage_triggers.sql"), $StorageDump) | Out-Null

  $StorageTrigFuncsSql = @"
WITH RECURSIVE trig_funcs AS (
  SELECT t.tgfoid AS func_oid
  FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
  WHERE c.relnamespace = 'storage'::regnamespace AND NOT t.tgisinternal
  UNION
  SELECT d.refobjid
  FROM pg_depend d JOIN trig_funcs tf ON tf.func_oid = d.objid AND d.classid = 'pg_proc'::regclass
  WHERE d.refclassid = 'pg_proc'::regclass AND d.refobjid <> d.objid
)
SELECT coalesce(string_agg(pg_get_functiondef(p.oid) || ';', E'\n\n'), '-- no custom storage trigger functions')
FROM (SELECT DISTINCT func_oid FROM trig_funcs) tf
JOIN pg_proc p ON p.oid = tf.func_oid
JOIN pg_language l ON l.oid = p.prolang
WHERE p.prokind IN ('f','p') AND l.lanname NOT IN ('c','internal');
"@
  Invoke-NativeChecked -Executable "psql.exe" -StepName "Export 07d_storage_trigger_functions.sql" `
    -Arguments ($PgConnArgs + @("-v", "ON_ERROR_STOP=1", "-Atc", $StorageTrigFuncsSql)) `
    -StdoutPath (Join-Path $BackupRoot "07d_storage_trigger_functions.sql") | Out-Null

  Invoke-NativeChecked -Executable "pg_dump.exe" -StepName "Dump 07a_storage_buckets.sql" `
    -Arguments ($PgConnArgs + @("--data-only", "--column-inserts", "--table=storage.buckets", "-f", (Join-Path $BackupRoot "07a_storage_buckets.sql"))) | Out-Null
  Invoke-NativeChecked -Executable "pg_dump.exe" -StepName "Dump 07b_storage_objects_rows.sql" `
    -Arguments ($PgConnArgs + @("--data-only", "--column-inserts", "--table=storage.objects", "-f", (Join-Path $BackupRoot "07b_storage_objects_rows.sql"))) | Out-Null

  # Step 3: Remote Migration State & Storage Binary Inventory/Copy
  Push-Location $RepoDir
  try {
    Invoke-NativeChecked -Executable "npx.cmd" -StepName "supabase migration list" `
      -Arguments @("--yes", "supabase", "migration", "list", "--remote", "-o", "json") `
      -StdoutPath (Join-Path $BackupRoot "09_remote_migration_list.json") | Out-Null

    $StorageCliNote = "UNVERIFIED"
    try {
      Invoke-NativeChecked -Executable "npx.cmd" -StepName "supabase storage ls" `
        -Arguments @("--yes", "supabase", "storage", "ls", "--experimental", "--remote", "-r", "-o", "json", "ss:///product-images") `
        -StdoutPath (Join-Path $BackupRoot "10_storage_inventory.json") | Out-Null
      $StorageCliNote = "EXECUTED"
      if ([int]$SrcObjMeta.storage_objects_count -gt 0) {
        Invoke-NativeChecked -Executable "npx.cmd" -StepName "supabase storage cp" `
          -Arguments @("--yes", "supabase", "storage", "cp", "--experimental", "--remote", "-r", "ss:///product-images", $StorageDir) | Out-Null
        $DownloadedCount = (Get-ChildItem -Path $StorageDir -File -Recurse | Measure-Object).Count
        if ($DownloadedCount -lt [int]$SrcObjMeta.storage_objects_count) {
          throw "INCOMPLETE STORAGE BACKUP: storage.objects=$($SrcObjMeta.storage_objects_count), downloaded=$DownloadedCount"
        }
      }
    }
    catch {
      if ([int]$SrcObjMeta.storage_objects_count -gt 0) {
        throw "INCOMPLETE BACKUP: storage.objects=$($SrcObjMeta.storage_objects_count) but Storage CLI binary export failed ($StorageCliNote): $_"
      }
      Write-Utf8NoBom -Path (Join-Path $BackupRoot "10_storage_inventory.json") `
        -Content "{`"storage_objects_count`":0,`"cli_status`":`"SKIPPED_OR_FAILED_EMPTY_BUCKET`"}"
    }
  }
  finally { Pop-Location }

  Copy-Item (Join-Path $RepoDir "supabase\config.jsonc") (Join-Path $BackupRoot "11_config.jsonc.snapshot")

  foreach ($req in @("01_public_full.dump", "02_public_schema.sql", "03_public_data.sql", "04_supabase_migrations.sql", "05b_auth_user_refs_for_test.csv", "07_storage_base_tables_and_funcs.sql", "07a_storage_buckets.sql", "07c_storage_policies.sql", "07d_storage_triggers.sql", "09_remote_migration_list.json")) {
    $fi = Get-Item (Join-Path $BackupRoot $req)
    if (-not $fi -or $fi.Length -le 0) { throw "BACKUP INTEGRITY FAILED: $req missing or 0 bytes." }
  }
  $PublicToc = Invoke-NativeChecked -Executable "pg_restore.exe" -StepName "pg_restore --list public" `
    -Arguments @("--list", (Join-Path $BackupRoot "01_public_full.dump")) `
    -StdoutPath (Join-Path $BackupRoot "01_public_full_toc.txt")
  $PublicRestoreToc = @($PublicToc -split "`r?`n" | Where-Object { $_ -notmatch '^\d+;\s+\d+\s+\d+\s+SCHEMA\s+-\s+public\b' })
  $PublicRestoreListPath = Join-Path $BackupRoot "_public_restore.list"
  Write-Utf8NoBom -Path $PublicRestoreListPath -Content ($PublicRestoreToc -join "`n")

  # Step 4: Isolated Disposable PG 17.12 Restore Validation (port 55432, isolated from system service on 5432)
  $prevPgSslMode = $env:PGSSLMODE
  $env:PGSSLMODE = "disable"
  if (Test-Path $PgTestData) { Remove-Item -Recurse -Force $PgTestData }
  Invoke-NativeChecked -Executable "initdb.exe" -StepName "initdb disposable cluster" `
    -Arguments @("-D", $PgTestData, "-U", "postgres", "--encoding=UTF8", "--locale=C", "--auth=trust") | Out-Null

  # Start pg_ctl.exe without -Wait so PS 5.1 waits strictly on direct pg_ctl.exe (not persistent descendant postgres.exe)
  $PgServerLog = Join-Path $BackupRoot "disposable_pg17_server.log"
  $PgCtlProc = Start-Process -FilePath (Join-Path $PgBin "pg_ctl.exe") `
    -ArgumentList @("-D", "`"$PgTestData`"", "-l", "`"$PgServerLog`"", "-w", "-t", "30", "-o", "`"-p 55432 -c listen_addresses=127.0.0.1`"", "start") `
    -NoNewWindow -PassThru
  Wait-Process -InputObject $PgCtlProc -Timeout 45 -ErrorAction Stop
  if (-not $PgCtlProc.HasExited) {
    throw "pg_ctl start disposable (port 55432) timed out waiting for direct pg_ctl.exe exit. Check $PgServerLog"
  }
  if ($null -ne $PgCtlProc.ExitCode -and $PgCtlProc.ExitCode -ne 0) {
    throw "pg_ctl start disposable (port 55432) failed with exit code $($PgCtlProc.ExitCode). Check $PgServerLog"
  }
  Invoke-NativeChecked -Executable (Join-Path $PgBin "pg_isready.exe") -StepName "pg_isready disposable" `
    -Arguments @("-h", "127.0.0.1", "-p", "55432", "-U", "postgres", "-d", "postgres", "-t", "30") | Out-Null

  try {
    $LocalConn = @("-w", "-h", "127.0.0.1", "-p", "55432", "-U", "postgres", "-d", "postgres")

    $AvailExts = Invoke-NativeChecked -Executable "psql.exe" -StepName "Check pg_available_extensions" `
      -Arguments ($LocalConn + @("-v", "ON_ERROR_STOP=1", "-Atc", "SELECT name FROM pg_available_extensions;"))
    $AvailSet = @($AvailExts -split "`r?`n" | Where-Object { $_ })

    $ReqExtRows = @(Import-Csv (Join-Path $BackupRoot "08c_required_extension_deps.csv"))
    $ExtSetupLines = @("CREATE SCHEMA IF NOT EXISTS extensions;", "ALTER DATABASE postgres SET search_path TO public, extensions;")
    foreach ($er in $ReqExtRows) {
      if ($AvailSet -notcontains $er.extname) {
        throw "INCOMPATIBLE/MISSING EXTENSION REQUIRED BY $($er.dep_schema): $($er.extname) ($($er.extversion))"
      }
      $ExtSetupLines += "CREATE EXTENSION IF NOT EXISTS `"$($er.extname)`" WITH SCHEMA `"$($er.ext_schema)`";"
    }
    if (-not (@($ReqExtRows | Where-Object { $_.extname -eq 'pgcrypto' })).Count) {
      $ExtSetupLines += "CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;"
    }
    $ExtPrepFile = Join-Path $BackupRoot "_prep_ext.sql"
    Write-Utf8NoBom -Path $ExtPrepFile -Content ($ExtSetupLines -join "`n")
    Invoke-NativeChecked -Executable "psql.exe" -StepName "Create required extensions" `
      -Arguments ($LocalConn + @("-v", "ON_ERROR_STOP=1", "-f", $ExtPrepFile)) | Out-Null

    $RoleLines = @("DO `$`$ BEGIN")
    foreach ($r in @(Import-Csv (Join-Path $BackupRoot "06c_required_acl_roles.csv"))) {
      $rn = $r.rolname.Replace("'", "''")
      $ri = $r.rolname.Replace('"', '""')
      $RoleLines += "  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '$rn') THEN CREATE ROLE `"$ri`" NOLOGIN; END IF;"
    }
    $RoleLines += "END `$`$;"
    $RolePrepFile = Join-Path $BackupRoot "_prep_roles.sql"
    Write-Utf8NoBom -Path $RolePrepFile -Content ($RoleLines -join "`n")
    Invoke-NativeChecked -Executable "psql.exe" -StepName "Create structural role stubs" `
      -Arguments ($LocalConn + @("-v", "ON_ERROR_STOP=1", "-f", $RolePrepFile)) | Out-Null
    Invoke-NativeChecked -Executable "psql.exe" -StepName "Apply custom roles" `
      -Arguments ($LocalConn + @("-v", "ON_ERROR_STOP=1", "-f", (Join-Path $BackupRoot "06_custom_roles.sql"))) | Out-Null

    $AuthRefRows = @(Import-Csv (Join-Path $BackupRoot "05d_auth_function_refs.csv"))
    $UnsupportedAuth = @($AuthRefRows | Where-Object { $_.match_expr -notmatch '^auth\.(uid|role|jwt|email)\($' })
    if ($UnsupportedAuth.Count -gt 0) {
      throw "Unsupported auth.* structural dependency detected: $($UnsupportedAuth | Out-String)"
    }
    $AuthStubSql = @"
CREATE SCHEMA IF NOT EXISTS auth;
CREATE TABLE auth.users (
  id uuid PRIMARY KEY,
  email text,
  raw_user_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz DEFAULT now()
);
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS 'SELECT NULL::uuid';
CREATE OR REPLACE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS 'SELECT coalesce(current_setting(''request.jwt.claim.role'', true), ''anon'')';
CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS 'SELECT ''{}''::jsonb';
CREATE OR REPLACE FUNCTION auth.email() RETURNS text LANGUAGE sql STABLE AS 'SELECT NULL::text';
"@
    $AuthStubFile = Join-Path $BackupRoot "_prep_auth_stub.sql"
    Write-Utf8NoBom -Path $AuthStubFile -Content $AuthStubSql
    Invoke-NativeChecked -Executable "psql.exe" -StepName "Create structural auth stubs" `
      -Arguments ($LocalConn + @("-v", "ON_ERROR_STOP=1", "-f", $AuthStubFile)) | Out-Null

    $AuthCsvSqlPath = (Join-Path $BackupRoot "05b_auth_user_refs_for_test.csv").Replace("\", "/")
    Invoke-NativeChecked -Executable "psql.exe" -StepName "Load auth user FK refs" `
      -Arguments ($LocalConn + @("-v", "ON_ERROR_STOP=1", "-c", "\copy auth.users(id, created_at) FROM '$AuthCsvSqlPath' WITH CSV HEADER")) | Out-Null

    Invoke-NativeChecked -Executable "psql.exe" -StepName "Apply storage base schema" `
      -Arguments ($LocalConn + @("-v", "ON_ERROR_STOP=1", "-f", (Join-Path $BackupRoot "07_storage_base_tables_and_funcs.sql"))) | Out-Null
    Invoke-NativeChecked -Executable "psql.exe" -StepName "Load storage.buckets" `
      -Arguments ($LocalConn + @("-v", "ON_ERROR_STOP=1", "-f", (Join-Path $BackupRoot "07a_storage_buckets.sql"))) | Out-Null
    Invoke-NativeChecked -Executable "psql.exe" -StepName "Load storage.objects metadata" `
      -Arguments ($LocalConn + @("-v", "ON_ERROR_STOP=1", "-f", (Join-Path $BackupRoot "07b_storage_objects_rows.sql"))) | Out-Null

    $RestoreLog = Join-Path $BackupRoot "pg_restore_validation.log"
    Invoke-NativeChecked -Executable "pg_restore.exe" -StepName "pg_restore 01_public_full.dump" `
      -Arguments ($LocalConn + @("--no-owner", "--exit-on-error", "--verbose", "-L", $PublicRestoreListPath, (Join-Path $BackupRoot "01_public_full.dump"))) `
      -StderrPath $RestoreLog | Out-Null
    $ErrMatches = @(Select-String -Path $RestoreLog -Pattern 'ERROR:|FATAL:' -SimpleMatch:$false)
    if ($ErrMatches.Count -gt 0) { throw "pg_restore logged errors: $($ErrMatches | Out-String)" }

    Invoke-NativeChecked -Executable "psql.exe" -StepName "Apply storage RLS policies" `
      -Arguments ($LocalConn + @("-v", "ON_ERROR_STOP=1", "-f", (Join-Path $BackupRoot "07c_storage_policies.sql"))) | Out-Null
    Invoke-NativeChecked -Executable "psql.exe" -StepName "Verify storage trigger functions" `
      -Arguments ($LocalConn + @("-v", "ON_ERROR_STOP=1", "-f", (Join-Path $BackupRoot "07d_storage_trigger_functions.sql"))) | Out-Null
    Invoke-NativeChecked -Executable "psql.exe" -StepName "Apply storage triggers" `
      -Arguments ($LocalConn + @("-v", "ON_ERROR_STOP=1", "-f", (Join-Path $BackupRoot "07d_storage_triggers.sql"))) | Out-Null
    Invoke-NativeChecked -Executable "psql.exe" -StepName "Apply custom auth triggers" `
      -Arguments ($LocalConn + @("-v", "ON_ERROR_STOP=1", "-f", (Join-Path $BackupRoot "05c_auth_custom_triggers.sql"))) | Out-Null

    $AssertSql = @"
DO `$`$
DECLARE
  v_cnt integer;
  v_enabled boolean;
  v_orders_rls boolean;
  v_create_args text;
  v_cod_args text;
  v_srv_oid oid;
  v_aud_oid oid;
BEGIN
  SELECT count(*) INTO v_cnt FROM pg_tables WHERE schemaname = 'public';
  IF v_cnt <> $($SrcObjMeta.public_tables) THEN RAISE EXCEPTION 'Table count mismatch: % vs %', v_cnt, $($SrcObjMeta.public_tables); END IF;
  SELECT count(*) INTO v_cnt FROM pg_constraint WHERE connamespace = 'public'::regnamespace;
  IF v_cnt <> $($SrcObjMeta.public_constraints) THEN RAISE EXCEPTION 'Constraint count mismatch: % vs %', v_cnt, $($SrcObjMeta.public_constraints); END IF;
  SELECT count(*) INTO v_cnt FROM pg_proc WHERE pronamespace = 'public'::regnamespace;
  IF v_cnt <> $($SrcObjMeta.public_functions) THEN RAISE EXCEPTION 'Function count mismatch: % vs %', v_cnt, $($SrcObjMeta.public_functions); END IF;
  SELECT count(*) INTO v_cnt FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid WHERE c.relnamespace='public'::regnamespace AND NOT t.tgisinternal;
  IF v_cnt <> $($SrcObjMeta.public_triggers) THEN RAISE EXCEPTION 'Public trigger count mismatch: % vs %', v_cnt, $($SrcObjMeta.public_triggers); END IF;
  SELECT count(*) INTO v_cnt FROM pg_policies WHERE schemaname = 'public';
  IF v_cnt <> $($SrcObjMeta.public_policies) THEN RAISE EXCEPTION 'Public RLS policy count mismatch: % vs %', v_cnt, $($SrcObjMeta.public_policies); END IF;
  SELECT count(*) INTO v_cnt FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid WHERE c.relnamespace='storage'::regnamespace AND NOT t.tgisinternal;
  IF v_cnt <> $($SrcObjMeta.storage_triggers) THEN RAISE EXCEPTION 'Storage trigger count mismatch: % vs %', v_cnt, $($SrcObjMeta.storage_triggers); END IF;
  SELECT count(*) INTO v_cnt FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects';
  IF v_cnt <> $($SrcObjMeta.storage_object_policies) THEN RAISE EXCEPTION 'Storage policy count mismatch: % vs %', v_cnt, $($SrcObjMeta.storage_object_policies); END IF;

  SELECT count(*), min(pg_get_function_identity_arguments(oid))
  INTO v_cnt, v_create_args
  FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname='create_order_atomic';
  IF v_cnt <> 1 OR v_create_args <> 'p_address_id uuid, p_payment_method payment_method, p_idempotency_key text, p_shipping_method_id uuid, p_requested_currency character, p_customer_note text, p_items jsonb' THEN
    RAISE EXCEPTION 'create_order_atomic signature mismatch (count=%, args=%)', v_cnt, v_create_args;
  END IF;

  SELECT count(*), min(pg_get_function_identity_arguments(oid))
  INTO v_cnt, v_cod_args
  FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname='admin_mark_cod_collected';
  IF v_cnt <> 1 OR v_cod_args <> 'p_order_id uuid, p_note text' THEN
    RAISE EXCEPTION 'admin_mark_cod_collected signature mismatch (count=%, args=%)', v_cnt, v_cod_args;
  END IF;

  SELECT oid INTO v_srv_oid FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname='server_confirm_online_payment';
  IF v_srv_oid IS NULL THEN RAISE EXCEPTION 'server_confirm_online_payment missing'; END IF;
  IF NOT has_function_privilege('service_role', v_srv_oid, 'EXECUTE')
     OR has_function_privilege('anon', v_srv_oid, 'EXECUTE')
     OR has_function_privilege('authenticated', v_srv_oid, 'EXECUTE')
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid=v_srv_oid AND (p.proacl IS NULL OR EXISTS (SELECT 1 FROM aclexplode(p.proacl) a WHERE a.grantee = 0))) THEN
    RAISE EXCEPTION 'server_confirm_online_payment privilege boundary violated';
  END IF;

  SELECT oid INTO v_aud_oid FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname='record_admin_audit';
  IF v_aud_oid IS NULL THEN RAISE EXCEPTION 'record_admin_audit missing'; END IF;
  IF has_function_privilege('anon', v_aud_oid, 'EXECUTE')
     OR has_function_privilege('authenticated', v_aud_oid, 'EXECUTE')
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid=v_aud_oid AND (p.proacl IS NULL OR EXISTS (SELECT 1 FROM aclexplode(p.proacl) a WHERE a.grantee = 0))) THEN
    RAISE EXCEPTION 'record_admin_audit privilege boundary violated';
  END IF;

  SELECT online_payment_enabled INTO v_enabled FROM public.store_settings WHERE key = 'default';
  IF v_enabled IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'store_settings.online_payment_enabled must be false (got %)', v_enabled;
  END IF;

  SELECT relrowsecurity INTO v_orders_rls FROM pg_class WHERE oid='public.orders'::regclass;
  IF v_orders_rls IS NOT TRUE THEN RAISE EXCEPTION 'RLS disabled on public.orders'; END IF;
  BEGIN
    SET LOCAL ROLE anon;
    SELECT count(*) INTO v_cnt FROM public.orders;
    IF v_cnt > 0 THEN RAISE EXCEPTION 'anon unexpectedly accessed % rows in public.orders', v_cnt; END IF;
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
  RESET ROLE;
END `$`$;
"@
    $AssertFile = Join-Path $BackupRoot "_assert_validation.sql"
    Write-Utf8NoBom -Path $AssertFile -Content $AssertSql
    Invoke-NativeChecked -Executable "psql.exe" -StepName "Run Strict Restore Assertions" `
      -Arguments ($LocalConn + @("-v", "ON_ERROR_STOP=1", "-f", $AssertFile)) `
      -StdoutPath (Join-Path $BackupRoot "12_restore_validation_report.txt") | Out-Null

    $DstCountsRaw = Invoke-NativeChecked -Executable "psql.exe" -StepName "Restored Row Counts" `
      -Arguments ($LocalConn + @("-v", "ON_ERROR_STOP=1", "--csv", "-c", $RowCountsSql))
    $DstCounts = @(($DstCountsRaw -split "`r?`n" | Where-Object { $_ }) | ConvertFrom-Csv)
    $Diff = @(Compare-Object $SrcCounts $DstCounts -Property tablename, row_count)
    if ($Diff.Count -gt 0) {
      throw "SOURCE vs RESTORED ROW COUNT MISMATCH: $($Diff | Out-String)"
    }
    Remove-Item -Force $ExtPrepFile, $RolePrepFile, $AuthStubFile, $AssertFile, $PublicRestoreListPath -ErrorAction SilentlyContinue
  }
  finally {
    $env:PGSSLMODE = $prevPgSslMode
    $prev = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
    if (Test-Path (Join-Path $PgTestData "postmaster.pid")) {
      & (Join-Path $PgBin "pg_ctl.exe") -D $PgTestData -w -t 30 stop -m fast 2>$null | Out-Null
    }
    $ErrorActionPreference = $prev
    if (Test-Path $PgTestData) { Remove-Item -Recurse -Force $PgTestData -ErrorAction SilentlyContinue }
  }

  # Step 5: SHA-256 Manifest (self-hash excluded; sibling .sha256 emitted)
  $ManifestPath = Join-Path $BackupRoot "SHA256_MANIFEST.csv"
  $ManifestRows = Get-ChildItem -Path $BackupRoot -File -Recurse |
    Where-Object { $_.Name -notin @("SHA256_MANIFEST.csv", "SHA256_MANIFEST.csv.sha256") } |
    Sort-Object FullName |
    ForEach-Object {
      [PSCustomObject]@{
        File   = $_.FullName.Replace("$BackupRoot\", "")
        Bytes  = $_.Length
        SHA256 = (Get-FileHash -Path $_.FullName -Algorithm SHA256).Hash
      }
    }
  Write-Utf8NoBom -Path $ManifestPath -Content (($ManifestRows | ConvertTo-Csv -NoTypeInformation) -join "`n")
  $ManifestSelfHash = (Get-FileHash -Path $ManifestPath -Algorithm SHA256).Hash
  Write-Utf8NoBom -Path "$ManifestPath.sha256" -Content "$ManifestSelfHash *SHA256_MANIFEST.csv`n"

  Write-Output "STATIC-AUDITED BACKUP & STRUCTURAL RESTORE VALIDATION COMPLETE: $BackupRoot"
}
finally {
  Remove-Item Env:\PGPASSFILE -ErrorAction SilentlyContinue
  Remove-Item Env:\PGPASSWORD -ErrorAction SilentlyContinue
  Remove-Item Env:\PGSSLMODE  -ErrorAction SilentlyContinue
  if (Test-Path $TempPassFile) {
    try { Write-Utf8NoBom -Path $TempPassFile -Content ("0" * 256) } catch {}
    Remove-Item -Force $TempPassFile -ErrorAction SilentlyContinue
  }
}
