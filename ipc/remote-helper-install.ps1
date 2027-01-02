# Puts the EngOrg Helper (ipc/remote-helper.cs) in place as a Windows service, or takes it away again. Runs as administrator, after the
# one Yes at the PC itself. Started by ipc/remote-helper.js, which hands over, checked against their SHA-256 from before the question:
#   $what 'install' or 'remove'   $cs the program's source   $sid the Windows user who may use it   $allow 'public key|name' per PC that may come in
# Folders come from Windows itself, never from environment variables: a normal program can change those for the user.
$ErrorActionPreference = 'Stop'
$name = 'EngOrgHelper'
$dir = Join-Path ([Environment]::GetFolderPath('ProgramFiles')) 'EngOrg Helper'
$exe = Join-Path $dir 'EngOrgHelper.exe'
$sc = Join-Path ([Environment]::SystemDirectory) 'sc.exe'

function Stop-Helper {
  $s = Get-Service $name -ErrorAction SilentlyContinue
  if ($s -and $s.Status -ne 'Stopped') { Stop-Service $name -Force; $s.WaitForStatus('Stopped', [TimeSpan]::FromSeconds(20)) }
  foreach ($p in Get-Process $name -ErrorAction SilentlyContinue) { if ($p.Path -eq $exe) { $p.Kill(); $null = $p.WaitForExit(5000) } }
}
try {
  if ($what -eq 'remove') {
    Stop-Helper
    if (Get-Service $name -ErrorAction SilentlyContinue) { $null = & $sc delete $name }
    if (Test-Path -LiteralPath $dir) { Remove-Item -LiteralPath $dir -Recurse -Force }
    exit 0
  }
  $null = New-Item -ItemType Directory -Force -Path $dir
  Stop-Helper
  # The compiler writes its in-between files to TEMP. The user's own one can be changed by any program, so use one in here.
  $tmp = Join-Path $dir 'tmp'; $null = New-Item -ItemType Directory -Force -Path $tmp; $env:TEMP = $tmp; $env:TMP = $tmp
  $new = Join-Path $tmp 'new.exe'; if (Test-Path -LiteralPath $new) { Remove-Item -LiteralPath $new -Force }
  Add-Type -TypeDefinition $cs -OutputAssembly $new -OutputType WindowsApplication -ReferencedAssemblies System, System.Core, System.Drawing, System.ServiceProcess
  Copy-Item -LiteralPath $new -Destination $exe -Force
  Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue

  $p = Start-Process -FilePath $exe -ArgumentList (@('setup', $sid) + ($allow | ForEach-Object { '"' + $_ + '"' })) -Wait -PassThru -WindowStyle Hidden
  if ($p.ExitCode -ne 0) { throw "The helper could not be set up (code $($p.ExitCode))." }

  if (-not (Get-Service $name -ErrorAction SilentlyContinue)) {
    $null = New-Service -Name $name -BinaryPathName ('"' + $exe + '" service') -DisplayName 'EngOrg Helper' -StartupType Automatic -Description 'Lets your own paired PCs see and use the lock screen and administrator prompts of this PC through EngOrg Remote Desktop.'
    $null = & $sc failure $name reset= 86400 actions= restart/5000/restart/30000/restart/60000
  }
  Start-Service $name
  # Running means: the part that works is there too, not only the service.
  for ($i = 0; $i -lt 40; $i++) { if (@(Get-Process $name -ErrorAction SilentlyContinue).Count -ge 2) { break }; Start-Sleep -Milliseconds 250 }
  Start-Sleep -Milliseconds 1500
  if (@(Get-Process $name -ErrorAction SilentlyContinue).Count -lt 2) { throw 'It was installed, but it does not stay running.' }
  Set-Content -LiteralPath (Join-Path $dir 'install.txt') -Value 'ok' -Encoding UTF8
  exit 0
} catch {
  try { Set-Content -LiteralPath (Join-Path $dir 'install.txt') -Value ([string]$_.Exception.Message) -Encoding UTF8 } catch { }
  exit 1
}
