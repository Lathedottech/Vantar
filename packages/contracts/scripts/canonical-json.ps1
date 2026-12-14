# Canonical JSON (RFC 8785 subset): keys sorted ordinally, no whitespace, arrays keep order,
# integers without decimals. Only ASCII strings and integers are supported.
function ConvertTo-CanonicalJson {
    param([Parameter(Mandatory)][AllowNull()] $Value)
    if ($null -eq $Value) { return 'null' }
    if ($Value -is [bool]) { return $(if ($Value) { 'true' } else { 'false' }) }
    if ($Value -is [string]) {
        $sb = [System.Text.StringBuilder]::new('"')
        foreach ($ch in $Value.ToCharArray()) {
            $c = [int]$ch
            if ($ch -eq '"') { [void]$sb.Append('\"') }
            elseif ($ch -eq '\') { [void]$sb.Append('\\') }
            elseif ($c -eq 8) { [void]$sb.Append('\b') }
            elseif ($c -eq 9) { [void]$sb.Append('\t') }
            elseif ($c -eq 10) { [void]$sb.Append('\n') }
            elseif ($c -eq 12) { [void]$sb.Append('\f') }
            elseif ($c -eq 13) { [void]$sb.Append('\r') }
            elseif ($c -lt 32) { [void]$sb.Append(('\u{0:x4}' -f $c)) }
            elseif ($c -gt 126) { throw 'Non-ASCII string not supported by this canonicalizer' }
            else { [void]$sb.Append($ch) }
        }
        return $sb.Append('"').ToString()
    }
    if ($Value -is [int] -or $Value -is [long] -or $Value -is [int16] -or $Value -is [byte]) {
        return $Value.ToString([System.Globalization.CultureInfo]::InvariantCulture)
    }
    if ($Value -is [double] -or $Value -is [decimal]) {
        if ($Value -ne [math]::Floor($Value)) { throw 'Non-integer numbers not supported' }
        return ([decimal]$Value).ToString('0', [System.Globalization.CultureInfo]::InvariantCulture)
    }
    if ($Value -is [System.Collections.IDictionary]) {
        $keys = [string[]]@($Value.Keys); [Array]::Sort($keys, [StringComparer]::Ordinal)
        return '{' + (($keys | ForEach-Object { (ConvertTo-CanonicalJson $_) + ':' + (ConvertTo-CanonicalJson $Value[$_]) }) -join ',') + '}'
    }
    if ($Value -is [pscustomobject]) {
        $keys = [string[]]@($Value.PSObject.Properties.Name); [Array]::Sort($keys, [StringComparer]::Ordinal)
        return '{' + (($keys | ForEach-Object { (ConvertTo-CanonicalJson $_) + ':' + (ConvertTo-CanonicalJson $Value.$_) }) -join ',') + '}'
    }
    if ($Value -is [System.Collections.IEnumerable]) {
        return '[' + ((@($Value) | ForEach-Object { ConvertTo-CanonicalJson $_ }) -join ',') + ']'
    }
    throw "Unsupported type $($Value.GetType().FullName)"
}

function Get-Sha256Hex {
    param([Parameter(Mandatory)][string] $Text)
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($Text)
    $h = [System.Security.Cryptography.SHA256]::HashData($bytes)
    return ([System.BitConverter]::ToString($h) -replace '-', '').ToLowerInvariant()
}
