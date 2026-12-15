#requires -Version 7.0
# Validates policies/*.yaml against policies/schema/policy.schema.json. Dev tool.
# Needs Python with PyYAML for YAML to JSON conversion. CI will use a standard validator later.
param([string]$Root = (Join-Path $PSScriptRoot '..'))
$ErrorActionPreference = 'Stop'
$schema = Join-Path $Root 'schema/policy.schema.json'
function ConvertYamlToJson([string]$path) {
  $json = python -c "import sys,json,yaml; print(json.dumps(yaml.safe_load(open(sys.argv[1],encoding='utf-8'))))" $path
  if ($LASTEXITCODE -ne 0) { throw "YAML parse failed: $path" }
  return $json
}
$fail = 0; $rows = @(); $ruleIds = @{}
foreach ($f in Get-ChildItem (Join-Path $Root '*.yaml')) {
  $json = ConvertYamlToJson $f.FullName
  $ok = Test-Json -Json $json -SchemaFile $schema -ErrorAction SilentlyContinue
  $obj = $json | ConvertFrom-Json
  $expected = 'POL-' + [IO.Path]::GetFileNameWithoutExtension($f.Name)
  $nameOk = $obj.policyId -eq $expected
  $dup = @(); if ($ok) { foreach ($r in $obj.rules) { if ($ruleIds.ContainsKey($r.ruleId)) { $dup += $r.ruleId } else { $ruleIds[$r.ruleId] = $f.Name } } }
  $pass = $ok -and $nameOk -and ($dup.Count -eq 0)
  if (-not $pass) { $fail++ }
  $rows += [pscustomobject]@{ File = $f.Name; Check = 'valid policy'; Result = $(if ($pass) { 'PASS' } else { 'FAIL' }); Detail = $(if (-not $nameOk) { "policyId should be $expected" } elseif ($dup.Count) { "duplicate ruleId $($dup -join ',')" } else { "$(@($obj.rules).Count) rules" }) }
}
foreach ($f in Get-ChildItem (Join-Path $Root 'schema/invalid/*.yaml')) {
  $json = ConvertYamlToJson $f.FullName
  $ok = Test-Json -Json $json -SchemaFile $schema -ErrorAction SilentlyContinue
  $pass = -not $ok
  if (-not $pass) { $fail++ }
  $rows += [pscustomobject]@{ File = "invalid/$($f.Name)"; Check = 'must be rejected'; Result = $(if ($pass) { 'PASS' } else { 'FAIL' }); Detail = '' }
}
$rows | Format-Table -AutoSize | Out-String | Write-Host
Write-Host "Total $($rows.Count), passed $($rows.Count - $fail), failed $fail"
if ($fail -gt 0) { exit 1 }
