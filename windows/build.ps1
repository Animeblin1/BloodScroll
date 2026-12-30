#Requires -Version 7.0
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
if (!$IsWindows) { throw 'Use PowerShell 7 on Windows x64.' }
foreach ($file in 'index.html', 'core.js', 'viewer.js', 'viewer.css', 'vendor/qrcode.js') {
    if (!(Test-Path "$PSScriptRoot/../web/$file") -or !(Get-Item "$PSScriptRoot/../web/$file").Length) {
        throw "Missing web/$file. Run bash build-core.sh at the repository root before packaging."
    }
}

# TDLib 1.8.73 (61f2c63ee8aa0020f00d1d937b3eefb47a466767), with getNewsfeed.
$package = 'https://registry.npmjs.org/@prebuilt-tdlib/win32-x64/-/win32-x64-0.1008073.0.tgz'
$sha512 = 'A763344761CA22B3F2A1F99C9A0217E4785D0BE82188E53EE42E217B8CAAE6E1D85095DA982EAC7F2C5A8AA8E6393705CB1405A88C45E12AC438FB51B85D7F88'
$archive = "$PSScriptRoot/obj/tdjson.tgz"
$stage = New-Item -ItemType Directory -Path "$PSScriptRoot/obj/package-$([guid]::NewGuid())"
try {
    $customDll = $env:BLOODSCROLL_TDJSON_DLL
    $useCustom = $customDll -and (Test-Path -LiteralPath $customDll)
    if ($useCustom) {
        # CI supplies a freshly built, patched tdjson.dll that exports getAccountThemes.
        Copy-Item -LiteralPath $customDll -Destination "$stage/tdjson.dll"
        $customLicense = Join-Path (Split-Path -Parent $customDll) 'TDLIB-LICENSE.txt'
        if (Test-Path -LiteralPath $customLicense) {
            Copy-Item -LiteralPath $customLicense -Destination "$stage/prebuilt-tdlib-LICENSE.txt"
        }
    } else {
        # Local default: prebuilt package (no getAccountThemes; the UI feature-detects it).
        if (!(Test-Path $archive) -or (Get-FileHash $archive -Algorithm SHA512).Hash -ne $sha512) {
            Invoke-WebRequest $package -OutFile $archive
            if ((Get-FileHash $archive -Algorithm SHA512).Hash -ne $sha512) { throw 'TDLib checksum mismatch.' }
        }
        tar -xf $archive --strip-components 1 -C $stage.FullName package/tdjson.dll
        if ($LASTEXITCODE) { throw 'TDLib extraction failed.' }
    }

    # Keep TDLib attribution: license shipped with the custom DLL, else the prebuilt package one.
    if (!(Test-Path "$stage/prebuilt-tdlib-LICENSE.txt")) {
        if (!(Test-Path $archive) -or (Get-FileHash $archive -Algorithm SHA512).Hash -ne $sha512) {
            Invoke-WebRequest $package -OutFile $archive
            if ((Get-FileHash $archive -Algorithm SHA512).Hash -ne $sha512) { throw 'TDLib checksum mismatch.' }
        }
        tar -xf $archive --strip-components 1 -C $stage.FullName package/LICENSE
        if ($LASTEXITCODE) { throw 'TDLib license extraction failed.' }
        Rename-Item "$stage/LICENSE" 'prebuilt-tdlib-LICENSE.txt'
    }

    $dll = [Text.Encoding]::ASCII.GetString([IO.File]::ReadAllBytes("$stage/tdjson.dll"))
    if (!$dll.Contains('getNewsfeed' + [char]0)) { throw 'TDLib is missing getNewsfeed.' }
    if ($useCustom -and !$dll.Contains('getAccountThemes' + [char]0)) { throw 'Custom TDLib is missing getAccountThemes.' }

    # Include the app-local x64 CRT when Visual Studio Build Tools are available (CI).
    $vswhere = "${env:ProgramFiles(x86)}/Microsoft Visual Studio/Installer/vswhere.exe"
    $crt = if (Test-Path $vswhere) {
        & $vswhere -latest -products '*' -find 'VC\Redist\MSVC\*\x64\Microsoft.VC*.CRT\msvcp140.dll' |
            Sort-Object -Descending | Select-Object -First 1
    }
    if ($crt) {
        Copy-Item "$(Split-Path $crt)/*.dll" $stage
    } elseif ($env:GITHUB_ACTIONS) {
        throw 'Missing Visual Studio x64 redistributable files on the runner.'
    } else {
        Write-Warning 'No app-local CRT found. Install the Microsoft Visual C++ x64 Redistributable on target systems.'
    }

    dotnet publish "$PSScriptRoot/BloodScroll.csproj" -c Release -o $stage.FullName
    if ($LASTEXITCODE) { throw 'Windows publish failed.' }
    $zip = "$PSScriptRoot/bin/BloodScroll-windows-x64.zip"
    [IO.Compression.ZipFile]::CreateFromDirectory($stage.FullName, "$stage.zip")
    [IO.File]::Move("$stage.zip", $zip, $true)
    Get-FileHash $zip
} finally {
    [IO.File]::Delete("$stage.zip")
    Remove-Item -LiteralPath $stage.FullName -Recurse -Force
}
