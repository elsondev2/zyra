$ErrorActionPreference='Stop'
if ($env:GITHUB_REPOSITORY -ne 'elsondev2/zyra' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:RUNNER_OS -ne 'Windows' -or $env:GITHUB_REF -ne 'refs/heads/checks/zyra-087-dec30') { throw 'Requires isolated hosted Windows VM' }
if (Test-Path -LiteralPath (Join-Path $env:APPDATA 'Zyra')) {throw 'Expected a clean worker'}
$env:DO_NOT_TRACK='1'
$env:ZYRA_OFFLINE='1'
$env:ZYRA_ANALYTICS_USE_RELEASE_CONFIG='0'
$env:ZYRA_UPDATE_REPOSITORY='justelson/zyra'

$d=Join-Path $env:RUNNER_TEMP 'installer'
$name='Zyra-Desktop-0.8.7-Windows-x64.exe'
$file=Join-Path $d $name
$exe=Join-Path $env:LOCALAPPDATA 'Programs\Zyra\Zyra.exe'
if(Test-Path -LiteralPath $exe){throw 'Nonempty worker'}
$hash=(Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash
if ($env:TEST_DIGEST -notmatch '^[a-f0-9]{64}$' -or $hash -ne $env:TEST_DIGEST) { throw 'Unexpected setup bytes' }
$null=New-Item -Path (Join-Path $env:RUNNER_TEMP 'evidence') -ItemType Directory
"$hash  $name" | Set-Content -LiteralPath (Join-Path $env:RUNNER_TEMP 'evidence/package.sha256.txt') -Encoding utf8
$install=Start-Process -FilePath $file -WindowStyle Hidden -ArgumentList '/S','/currentuser' -Wait -PassThru
if ($install.ExitCode -ne 0 -or (Get-Item -LiteralPath $exe).VersionInfo.ProductVersion -notmatch '^0\.8\.7($|\.)') {throw 'Unexpected version'}
$setup = Join-Path $env:APPDATA 'Zyra\setup'
$state = Join-Path $setup 'onboarding.json'
if (Test-Path -LiteralPath $state) {throw 'Requires a clean hosted worker'}
$null=New-Item -Path $setup -ItemType Directory -Force
$projects = Join-Path $env:RUNNER_TEMP 'demo-projects'
$null=New-Item -Path $projects -ItemType Directory
$now=[datetime]::UtcNow.ToString('o')
$synthetic = @{
    schemaVersion=1;flowVersion=2;revision=1;status='completed';currentStep='review'
    completedSteps=@('welcome','connect-openai','appearance','projects','review')
    reviewActive=$false;startedAt=$now;updatedAt=$now;completedAt=$now
    data=@{
        auth=@{method='api-key';verifiedAt=$now;label='Offline UI fixture'}
        appearance=@{appearanceThemeMode='dark';appearanceLightTheme='light';appearanceDarkTheme='vercel';appearanceUiFont='Inter';appearanceCodeFont='Consolas';accessibilityReduceMotion=$false}
        projects=@{projectsFolder=$projects}
    }
}
[IO.File]::WriteAllText($state, ($synthetic | ConvertTo-Json -Depth 6), [Text.UTF8Encoding]::new($false))
$preferences=@{schemaVersion=1;revision=1;shared=@{projectsFolder=$projects;appearanceThemeMode='dark';appearanceDarkTheme='vercel'};surfaces=@{desktop=@{};browser=@{}};migrations=@{desktopLegacyV4CompletedAt=$now};updatedAt=$now}
[IO.File]::WriteAllText((Join-Path $setup 'device-preferences.json'),($preferences | ConvertTo-Json -Depth 6),[Text.UTF8Encoding]::new($false))
node .github/review/installed-browser.mjs
if ($LASTEXITCODE -ne 0) {throw 'Packaged Browser failed'}
