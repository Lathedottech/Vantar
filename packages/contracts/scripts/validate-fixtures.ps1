#!/usr/bin/env pwsh
# Validates fixtures against packages/contracts/schemas/vantar-contracts.schema.json and checks hash vectors.
# Requires PowerShell 7.5+ (ConvertFrom-Json -DateKind) (Test-Json -SchemaFile). No other dependencies.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
. (Join-Path $PSScriptRoot 'canonical-json.ps1')

$schemaPath = Join-Path $root 'schemas/vantar-contracts.schema.json'
$bundle = Get-Content $schemaPath -Raw | ConvertFrom-Json -AsHashtable
$tmp = Join-Path ([System.IO.Path]::GetTempPath()) ('vantar-contracts-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory $tmp | Out-Null
$wrappers = @{}
function Get-Wrapper([string] $name) {
    if (-not $wrappers.ContainsKey($name)) {
        $w = [ordered]@{ '$schema' = $bundle['$schema']; definitions = $bundle['definitions']; '$ref' = "#/definitions/$name" }
        $p = Join-Path $tmp "$name.schema.json"
        $w | ConvertTo-Json -Depth 50 | Set-Content $p -Encoding utf8NoBOM
        $wrappers[$name] = $p
    }
    return $wrappers[$name]
}

$rows = [System.Collections.Generic.List[object]]::new()
function Add-Row($kind, $file, $ok, $note) { $rows.Add([pscustomobject]@{ Kind = $kind; File = $file; Result = $(if ($ok) { 'PASS' } else { 'FAIL' }); Note = $note }) }

try {
    foreach ($kind in 'valid', 'invalid') {
        Get-ChildItem (Join-Path $root "fixtures/$kind") -Filter *.json | Sort-Object Name | ForEach-Object {
            $name = $_.Name.Split('.')[0]
            if (-not $bundle['definitions'].ContainsKey($name)) { Add-Row $kind $_.Name $false "unknown definition '$name'"; return }
            $ok = Test-Json -Json (Get-Content $_.FullName -Raw) -SchemaFile (Get-Wrapper $name) -ErrorAction SilentlyContinue
            $ok = [bool]$ok
            if ($kind -eq 'valid') { Add-Row $kind $_.Name $ok $(if (-not $ok) { 'expected to pass' }) }
            else { Add-Row $kind $_.Name (-not $ok) $(if ($ok) { 'expected to fail' }) }
        }
    }

    # Hash vectors
    $hv = Get-Content (Join-Path $root 'fixtures/hash-vectors.json') -Raw | ConvertFrom-Json -DateKind String
    $prev = $null
    foreach ($v in $hv.auditChain) {
        $canon = ConvertTo-CanonicalJson $v.event
        $hash = Get-Sha256Hex $canon
        $linkOk = ($v.event.prevEventHash -eq $prev)
        Add-Row 'hash' "auditChain seq $($v.event.sequence)" ($canon -ceq $v.canonical -and $hash -ceq $v.eventHash -and $linkOk) $(if (-not $linkOk) { 'prevEventHash does not link' })
        $prev = $hash
        # fixture must carry the same hash
        $fx = Join-Path $root "fixtures/valid/AuditEvent.$($v.fixtureCase).json"
        $fo = Get-Content $fx -Raw | ConvertFrom-Json -DateKind String
        Add-Row 'hash' "AuditEvent.$($v.fixtureCase)" ($fo.eventHash -ceq $hash -and $fo.prevEventHash -eq $v.event.prevEventHash) 'fixture hash mismatch'
    }
    $p = $hv.paramsDigest
    $pc = ConvertTo-CanonicalJson $p.params
    Add-Row 'hash' 'paramsDigest' ($pc -ceq $p.canonical -and (Get-Sha256Hex $pc) -ceq $p.sha256) ''
}
finally { Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue }

$rows | Format-Table -AutoSize
$fail = @($rows | Where-Object Result -eq 'FAIL').Count
Write-Host ("Total {0}, passed {1}, failed {2}" -f $rows.Count, ($rows.Count - $fail), $fail)
if ($fail -gt 0) { exit 1 }
exit 0

