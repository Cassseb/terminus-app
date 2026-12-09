# Terminus: installs a built Terminus for the current Windows user, from the packages the CI makes
# (terminus-windows-x86_64.tar.gz and terminus-core-windows-x86_64.zip, already extracted):
#   powershell -NoProfile -ExecutionPolicy Bypass -File terminus-install-windows.ps1 -App <dir> -Core <dir>
# -App holds terminus.exe (and terminus-agent.exe, the agents' side: the mail's MCP server and
# the Claude Code hooks, which the doctor's launchers call); -Core holds terminus-core.exe (and
# conpty\). The app goes to
# %LOCALAPPDATA%\Programs\terminus, the core to %LOCALAPPDATA%\Programs\terminus-core (where the app
# looks for it), a "Terminus" shortcut to the Start menu, and both folders to the user's PATH.
# Herdr's and Terminus (Electron)'s installations are left alone: other folders, other names.
param(
    [Parameter(Mandatory = $true)][string]$App,
    [Parameter(Mandatory = $true)][string]$Core
)
$ErrorActionPreference = "Stop"
if ($env:OS -ne "Windows_NT") { throw "This installer requires Windows." }

# Copies a folder in whole, staged and renamed into place: a running copy stays alive.
function Install-Folder($From, $Destination, [scriptblock]$Fill) {
    $Destination = [IO.Path]::GetFullPath($Destination)
    New-Item -ItemType Directory -Path (Split-Path $Destination) -Force | Out-Null
    $stage = "$Destination.install-$([guid]::NewGuid().ToString('N'))"
    $backup = "$Destination.old-$([guid]::NewGuid().ToString('N'))"
    $installed = $false
    try {
        New-Item -ItemType Directory -Path $stage -Force | Out-Null
        Copy-Item -Path (Join-Path $From "*") -Destination $stage -Recurse -Force
        if ($Fill) { & $Fill $stage }
        if (Test-Path -LiteralPath $Destination) {
            Rename-Item -LiteralPath $Destination -NewName (Split-Path $backup -Leaf)
        }
        try {
            Rename-Item -LiteralPath $stage -NewName (Split-Path $Destination -Leaf)
        } catch {
            $installError = $_
            if (Test-Path -LiteralPath $backup) { Rename-Item -LiteralPath $backup -NewName (Split-Path $Destination -Leaf) }
            throw $installError
        }
        $installed = $true
    } finally {
        if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
        if ($installed -and (Test-Path -LiteralPath $backup)) {
            try { Remove-Item -LiteralPath $backup -Recurse -Force }
            catch { Write-Warning "The previous copy remains at $backup (it was running). Remove it later." }
        }
    }
    return $Destination
}

if (-not (Test-Path -LiteralPath (Join-Path $App "terminus.exe"))) { throw "No terminus.exe in $App" }
if (-not (Test-Path -LiteralPath (Join-Path $Core "terminus-core.exe"))) { throw "No terminus-core.exe in $Core" }

$programs = Join-Path $env:LOCALAPPDATA "Programs"
$appDir = Install-Folder $App (Join-Path $programs "terminus")
# The core answers as `tm` too: a copy under that name (a hard link would tie the two files' updates).
$coreDir = Install-Folder $Core (Join-Path $programs "terminus-core") {
    param($stage)
    $tm = Join-Path $stage "tm.exe"
    if (-not (Test-Path -LiteralPath $tm)) { Copy-Item -LiteralPath (Join-Path $stage "terminus-core.exe") -Destination $tm }
}

$menu = Join-Path ([Environment]::GetFolderPath("Programs")) "Terminus.lnk"
$link = (New-Object -ComObject WScript.Shell).CreateShortcut($menu)
$link.TargetPath = Join-Path $appDir "terminus.exe"
$link.WorkingDirectory = $env:USERPROFILE
$link.Description = "Terminus: terminals and coding agents that keep running"
$link.Save()

# Keep literal %VARIABLES% and the existing registry value type in PATH.
$key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey("Environment", $true)
try {
    foreach ($dir in @($appDir, $coreDir)) {
        $raw = [string]$key.GetValue("Path", "", [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
        $listed = $raw -split ";" | Where-Object { $_.Trim().TrimEnd("\") -ieq $dir.TrimEnd("\") }
        if (-not $listed) {
            $kind = if ($key.GetValueNames() -contains "Path") { $key.GetValueKind("Path") } else { [Microsoft.Win32.RegistryValueKind]::ExpandString }
            $key.SetValue("Path", $(if ($raw) { "$($raw.TrimEnd(';'));$dir" } else { $dir }), $kind)
        }
    }
    # Tell running programs (Explorer) that the environment changed.
    [Environment]::SetEnvironmentVariable("TERMINUS_INSTALLING", "1", "User")
    [Environment]::SetEnvironmentVariable("TERMINUS_INSTALLING", $null, "User")
} finally {
    $key.Close()
}
$agent = if (Test-Path -LiteralPath (Join-Path $appDir "terminus-agent.exe")) { " (with terminus-agent.exe)" } else { "" }
Write-Host "Installed Terminus in $appDir$agent and terminus-core in $coreDir; Start menu: Terminus."
