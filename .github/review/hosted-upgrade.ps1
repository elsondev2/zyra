param([ValidateSet('machine','user')][string]$Scope='machine',[ValidateSet('reproduce','automatic','external','reinstall','retry','timeout','repair')][string]$Action='reproduce')
$ErrorActionPreference='Stop'
if ($env:GITHUB_REPOSITORY -ne 'elsondev2/zyra' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:RUNNER_OS -ne 'Windows' -or $env:GITHUB_REF -ne 'refs/heads/checks/zyra-087-dec30') { throw 'Requires isolated hosted Windows VM' }
if (Test-Path -LiteralPath (Join-Path $env:APPDATA 'Zyra')) {throw 'Expected a clean worker'}
$env:DO_NOT_TRACK='1'
$env:ZYRA_OFFLINE='1'
$env:ZYRA_ANALYTICS_USE_RELEASE_CONFIG='0'
$env:ZYRA_UPDATE_REPOSITORY='justelson/zyra'
$payload=Join-Path $env:RUNNER_TEMP 'payload'
$null=New-Item -ItemType Directory -Force -Path $payload
$prior='0.8.0'
$release='0.8.7'
if ($Action -eq 'reproduce') {$release='0.8.6'}
if ($Action -in @('reinstall','timeout')) {$prior='0.8.7'}
if ($Action -eq 'retry') {$prior='0.8.6'}
function Get-VerifiedInstaller([string]$version) {
    $name="Zyra-Desktop-$version-Windows-x64.exe"
    $exe=Join-Path $payload $name
    if ($version -ne '0.8.7') {
        $hashes=@{'0.8.0'='367f77d759aa83b1f457bb968d02cd407754d6029ffb998799223f546987347f';'0.8.6'='adeb06f15e43f901383da519d32a4da573b20639788124e50d24699729feaddd'}
        if (-not $hashes[$version]) {throw 'Unrecognized published version'}
        curl.exe --fail --location --proto '=https' --silent --show-error --retry 3 --max-time 300 --output $exe "https://github.com/justelson/zyra/releases/download/v$version/$name"
        if ($LASTEXITCODE -ne 0 -or (Get-FileHash -LiteralPath $exe).Hash -ne $hashes[$version]) {throw "Unexpected $version package"}
    }
    if (!(Test-Path -LiteralPath $exe -PathType Leaf)){throw 'Missing candidate package'}
    Write-Host "Installer $version $((Get-FileHash -LiteralPath $exe).Hash)"
    return $exe
}
$from=Get-VerifiedInstaller $prior
$to=if($prior -eq $release){$from}else{Get-VerifiedInstaller $release}
$machine=$Scope -eq 'machine'
$elevated=[Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
Write-Host "Runner administrator $elevated scope $Scope action $Action"
if($machine -and !$elevated){throw 'Machine tests need a hosted administrator'}
$mode=if ($machine){'/allusers'}else{'/currentuser'}
$start=Start-Process -FilePath $from -ArgumentList '/S',$mode -Wait -PassThru -WindowStyle Hidden
if($start.ExitCode -ne 0){throw "Initial setup exit $($start.ExitCode)"}
$env:Z_TEST_ROOT=if ($machine){Join-Path $env:ProgramFiles 'Zyra'}else{Join-Path $env:LOCALAPPDATA 'Programs\Zyra'}
$binary=Join-Path $env:Z_TEST_ROOT 'Zyra.exe'
$hive=if ($machine){'HKLM:'}else{'HKCU:'}
function Assert-Installation([string]$expected) {
    $info=Get-Item -LiteralPath $binary
    $entry=@(Get-ItemProperty -Path "$hive\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*" -ErrorAction SilentlyContinue | Where-Object {$_.DisplayName -like 'Zyra*' -and $_.DisplayVersion -eq $expected})
    Write-Host "Installer scope $Scope version $($info.VersionInfo.ProductVersion) registry entries $($entry.Count)"
    if(!$info.VersionInfo.ProductVersion.StartsWith($expected) -or !$entry.Count){throw "Missing installed version $expected"}
}
Assert-Installation $prior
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
$env:TEST_SCOPE=$Scope
$env:UPGRADE_CASE=$Action
$env:UPGRADE_VERSION=$release
$env:UPGRADE_FROM=$prior
$env:UPGRADE_EXE=$to
node .github/review/exercise-upgrade.mjs
if ($LASTEXITCODE -ne 0) {throw 'Native scenario failed'}
if ($Action -eq 'reproduce'){Assert-Installation $prior}else{Assert-Installation $release}
