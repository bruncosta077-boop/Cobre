// Diagnóstico descartável: vê o que o Windows enxerga do Cobre e quantas vezes uma tecla de mídia age.
const { app, BrowserWindow, dialog } = require('electron');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cobre-m-'));
const rate = 44100, n = rate * 60, wav = Buffer.alloc(44 + n * 4);
wav.write('RIFF', 0); wav.writeUInt32LE(36 + n * 4, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(2, 22);
wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 4, 28); wav.writeUInt16LE(4, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(n * 4, 40);
for (let i = 0; i < n; i++) { const v = Math.round(6000 * Math.sin(i / 12)); wav.writeInt16LE(v, 44 + i * 4); wav.writeInt16LE(v, 46 + i * 4); }
fs.copyFileSync(path.join(__dirname, 'ci-Uma.flac'), path.join(dir, 'Uma.flac')); fs.writeFileSync(path.join(dir, 'Zebra.wav'), wav);
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] });
if (process.env.SEM_ATALHO) require('electron').globalShortcut.register = () => false;
require('./main.js');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ps = (script) => { try { return execFileSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8', timeout: 40000 }).trim(); } catch (e) { return 'ERRO ' + String(e.stderr || e.message).slice(0, 300); } };
const SMTC = `Add-Type -AssemblyName System.Runtime.WindowsRuntime
$m=([System.WindowsRuntimeSystemExtensions].GetMethods()|?{$_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1'})[0]
function W($op,$t){$k=$m.MakeGenericMethod($t).Invoke($null,@($op));[void]$k.Wait(-1);$k.Result}
[void][Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager,Windows.Media.Control,ContentType=WindowsRuntime]
$g=W ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
$s=$g.GetSessions(); "sessoes $($s.Count)"
foreach($x in $s){$p=W ($x.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties]); "$($x.SourceAppUserModelId) | $($p.Title) | capa $($p.Thumbnail -ne $null) | $($x.GetPlaybackInfo().PlaybackStatus)"}`;
const key = (code) => ps(`Add-Type -Name K -Namespace W -MemberDefinition '[DllImport("user32.dll")] public static extern void keybd_event(byte b, byte s, int f, int e);'; [W.K]::keybd_event(${code},0,1,0); [W.K]::keybd_event(${code},0,3,0)`);
app.whenReady().then(async () => {
  let win; for (let i = 0; i < 60 && !win; i++) { win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL() === 'cobre://app/index.html'); await wait(500); }
  const js = (code) => win.webContents.executeJavaScript(code, true);
  await wait(3000); await js('pickFolder()'); for (let i = 0; i < 40 && await js('lib.length') < 2; i++) await wait(500);
  await js("window.__c={t:0,n:0};const _t=toggle,_n=next;toggle=function(){__c.t++;return _t()};next=function(a){__c.n++;return _n(a)};playList(lib.filter(t=>/Uma/.test(t.path)).concat(lib.filter(t=>/Zebra/.test(t.path))));0");
  await js('repeat=true;fx.tr="off";audio.loop=true;0'); await wait(4000);
  const state = () => js('JSON.stringify({tocando:!audio.paused,pos:audio.currentTime.toFixed(1),faixa:cur().title,toggle:__c.t,next:__c.n})');
  console.log('MIDIA estado', await state()); console.log('MIDIA windows', ps(SMTC).replace(/\r?\n/g, ' || '));
  key(0xB3); await wait(2000); console.log('MIDIA tecla play/pause', await state());
  key(0xB3); await wait(2000); console.log('MIDIA tecla play/pause de novo', await state());
  key(0xB0); await wait(2500); console.log('MIDIA tecla proxima', await state()); console.log('MIDIA windows', ps(SMTC).replace(/\r?\n/g, ' || '));
  app.exit(0);
}).catch((e) => { console.log('MIDIA erro', e.message); app.exit(1); });
