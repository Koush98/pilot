$ErrorActionPreference = 'Stop'
$project = Join-Path $PSScriptRoot 'Pilot.Desktop\Pilot.Desktop.csproj'
$tests = Join-Path $PSScriptRoot 'Pilot.Local.Tests\Pilot.Local.Tests.csproj'
$artifacts = Join-Path $PSScriptRoot 'artifacts'
$output = Join-Path $artifacts 'win-x64'
$staging = Join-Path $artifacts ".win-x64-staging-$PID"

try {
    dotnet test $tests -c Release -m:1
    if ($LASTEXITCODE -ne 0) { throw 'Local database tests failed; publish stopped.' }

    dotnet publish $project -c Release -r win-x64 --self-contained true `
        -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -o $staging
    if ($LASTEXITCODE -ne 0) { throw 'Windows publish failed; the existing output was left untouched.' }

    $exe = Join-Path $staging 'Pilot.exe'
    if (-not (Test-Path -LiteralPath $exe -PathType Leaf)) { throw 'Publish completed without Pilot.exe; existing output was left untouched.' }

    New-Item -ItemType Directory -Path $artifacts -Force | Out-Null
    if (Test-Path -LiteralPath $output) {
        $previous = Join-Path $artifacts ("win-x64-previous-" + (Get-Date -Format 'yyyyMMdd-HHmmss'))
        Move-Item -LiteralPath $output -Destination $previous
    }
    Move-Item -LiteralPath $staging -Destination $output
    $hash = (Get-FileHash -LiteralPath (Join-Path $output 'Pilot.exe') -Algorithm SHA256).Hash
    Write-Host "Unsigned self-contained preview created at: $(Join-Path $output 'Pilot.exe')"
    Write-Host "SHA-256: $hash"
    Write-Warning 'This build is unsigned and is not an approved production release.'
}
finally {
    if (Test-Path -LiteralPath $staging) { Remove-Item -LiteralPath $staging -Recurse -Force }
}
