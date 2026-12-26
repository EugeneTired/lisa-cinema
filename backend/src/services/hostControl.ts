import { execFile } from 'child_process';

export type HostControlAction =
  | 'mediaPlayPause'
  | 'toggleBrowserFullscreen'
  | 'volumeUp'
  | 'volumeDown'
  | 'volumeMute'
  | 'turnOffDisplay';

const lastActionAtByKey = new Map<HostControlAction, number>();

const ACTION_COOLDOWN_MS: Record<HostControlAction, number> = {
  mediaPlayPause: 220,
  toggleBrowserFullscreen: 300,
  volumeUp: 90,
  volumeDown: 90,
  volumeMute: 180,
  turnOffDisplay: 1000,
};

function runPowerShell(script: string): Promise<boolean> {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') {
      resolve(false);
      return;
    }

    // Передаём скрипт через UTF-16LE Base64 (-EncodedCommand), чтобы кириллица в заголовках окон никогда не искажалась
    const encoded = Buffer.from(script, 'utf16le').toString('base64');

    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded],
      { timeout: 4000, windowsHide: true },
      (error, stdout) => {
        if (error) {
          resolve(false);
          return;
        }
        resolve(stdout.trim() !== 'NOT_FOUND');
      }
    );
  });
}

export async function triggerHostAction(action: HostControlAction): Promise<boolean> {
  const now = Date.now();
  const prevAt = lastActionAtByKey.get(action) || 0;
  const cooldown = ACTION_COOLDOWN_MS[action] ?? 200;
  if (now - prevAt < cooldown) {
    return true;
  }
  lastActionAtByKey.set(action, now);

  if (action === 'mediaPlayPause') {
    // 179 (0xB3) = VK_MEDIA_PLAY_PAUSE: Edge/Chrome нативно ставит на паузу и запускает видео даже внутри cross-origin iframe
    return runPowerShell(
      '$ws = New-Object -ComObject WScript.Shell; $ws.SendKeys([char]179); Write-Output "OK"'
    );
  }

  if (action === 'volumeMute') {
    // 173 (0xAD) = VK_VOLUME_MUTE
    return runPowerShell(
      '$ws = New-Object -ComObject WScript.Shell; $ws.SendKeys([char]173); Write-Output "OK"'
    );
  }

  if (action === 'volumeDown') {
    // 174 (0xAE) = VK_VOLUME_DOWN (3 шага = примерно -6% за нажатие на пульте)
    return runPowerShell(
      '$ws = New-Object -ComObject WScript.Shell; for($i=0;$i -lt 3;$i++){ $ws.SendKeys([char]174) }; Write-Output "OK"'
    );
  }

  if (action === 'volumeUp') {
    // 175 (0xAF) = VK_VOLUME_UP (3 шага = примерно +6% за нажатие на пульте)
    return runPowerShell(
      '$ws = New-Object -ComObject WScript.Shell; for($i=0;$i -lt 3;$i++){ $ws.SendKeys([char]175) }; Write-Output "OK"'
    );
  }

  if (action === 'toggleBrowserFullscreen') {
    // Ищем строго окно браузера (не консоль LisaCinemaServer!) с заголовком кинозала и нажимаем F11
    const script = [
      '$ws = New-Object -ComObject WScript.Shell',
      '$browsers = Get-Process msedge, chrome, brave, vivaldi, opera, firefox, browser -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 }',
      '$proc = $browsers | Where-Object { $_.MainWindowTitle -like "*Лисий Кинозал*" -or $_.MainWindowTitle -like "*Кинозал*" } | Select-Object -First 1',
      'if (-not $proc) { $proc = $browsers | Select-Object -First 1 }',
      '$activated = $false',
      'if ($proc) { $activated = $ws.AppActivate($proc.Id) }',
      'if (-not $activated -and $proc -and $proc.MainWindowTitle) { $activated = $ws.AppActivate($proc.MainWindowTitle) }',
      'if ($activated) { Start-Sleep -Milliseconds 80; $ws.SendKeys("{F11}"); Write-Output "OK" } else { Write-Output "NOT_FOUND" }',
    ].join('\n');
    return runPowerShell(script);
  }

  if (action === 'turnOffDisplay') {
    // Мягко гасим экран монитора/ТВ (SC_MONITORPOWER = 2), не усыпляя ПК, чтобы сервер остался активным
    const script = [
      'Add-Type -TypeDefinition @"',
      'using System;',
      'using System.Runtime.InteropServices;',
      'public static class LisaDisplayControl {',
      '  [DllImport("user32.dll")]',
      '  public static extern IntPtr SendMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);',
      '}',
      '"@',
      '[LisaDisplayControl]::SendMessage([IntPtr]0xffff, 0x0112, [IntPtr]0xF170, [IntPtr]2) | Out-Null',
      'Write-Output "OK"',
    ].join('\n');
    return runPowerShell(script);
  }

  return false;
}

export function openFolderInExplorer(folderPath: string): Promise<boolean> {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') {
      resolve(false);
      return;
    }
    execFile('explorer.exe', [folderPath], { windowsHide: false }, (error) => {
      // explorer.exe на Windows часто возвращает exit code 1 даже при успешном открытии окна
      resolve(!error || error.code === 1);
    });
  });
}
