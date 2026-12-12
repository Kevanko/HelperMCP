$ErrorActionPreference='Stop'
$root=Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
$errors=$null;$ast=[Management.Automation.Language.Parser]::ParseFile((Join-Path $root 'agent/agent.ps1'),[ref]$null,[ref]$errors)
if($errors){throw 'Agent parser failed'}
foreach($name in 'Full','Do-PushFile','Complete-ParallelRuns','Wait-FileOperation','Do-FetchFile','Zip-Dir','Wait-TreeCleanup','Stop-Tree','Read-RunResult'){
 $fn=$ast.Find({param($n)$n -is [Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq $name},$true)
 Invoke-Expression $fn.Extent.Text.Replace('__BUILD__','TransferQa')
}
# Command deadlines: simulate a cleanup utility that never returns.
function Start-IdleFixture {
 $psi=[Diagnostics.ProcessStartInfo]::new()
 $psi.FileName=Join-Path $PSHOME 'powershell.exe'
 $psi.Arguments='-NoProfile -NonInteractive -Command "Start-Sleep -Seconds 30"'
 $psi.CreateNoWindow=$true
 $psi.UseShellExecute=$false
 [Diagnostics.Process]::Start($psi)
}
$idle=Start-IdleFixture
$clock=[Diagnostics.Stopwatch]::StartNew()
Wait-TreeCleanup $idle
if ($clock.Elapsed.TotalSeconds -gt 6) {throw 'unbounded cleanup'}
$idle=Start-IdleFixture
try {
 $work=@{Process=$idle; Deadline=[DateTime]::UtcNow.AddSeconds(-1); Seconds=1}
 $result=Read-RunResult $work
 if (!$work.StopAttempted -or !$idle.WaitForExit(2000) -or $result.text -ne '[timeout after 1s]') {throw 'deadline missed'}
} finally {if (!$idle.HasExited) {$idle.Kill()}; $idle.Dispose()}
Write-Output 'Hung cleanup and expired command PASS'
# Result delivery: an unacknowledged result must not starve other completed runs.
$script:ParallelRuns=@{one=@{Result=@{id='one'}};two=@{Result=@{id='two'}}}
$first=@($script:ParallelRuns.Keys)[0]
function Api($path,$body){ if ($body.id -eq $first) { throw 'fixture' } }
Complete-ParallelRuns
if ($script:ParallelRuns.Count -ne 1 -or -not $script:ParallelRuns[$first].RetryAt) { throw 'result starvation' }
$script:ticks=0
function Pump-Light { $script:ticks++ }
Add-Type -TypeDefinition @'
using System;using System.Net;using System.Threading;
namespace FTransferQa { public static class Fs {public static string Human(long n){return n+" bytes";}} }
public sealed class TransferFixture : IDisposable {
 readonly HttpListener listener=new HttpListener();readonly Thread thread;public string Url;
 public TransferFixture(int port){Url="http://127.0.0.1:"+port+"/";listener.Prefixes.Add(Url);listener.Start();thread=new Thread(delegate(){while(listener.IsListening){try{var c=listener.GetContext();if(c.Request.HttpMethod=="POST"){
 c.Request.InputStream.CopyTo(System.IO.Stream.Null);
 Thread.Sleep(600);
 byte[] json=System.Text.Encoding.UTF8.GetBytes(@"{""url"":""test"",""size"":1}");
 c.Response.ContentType="application/json";c.Response.ContentLength64=json.Length;
 c.Response.OutputStream.Write(json,0,json.Length);c.Response.Close();continue;
 }byte[] b=System.Text.Encoding.UTF8.GetBytes("Transfer fixture: data must stay exact.");c.Response.ContentLength64=b.Length;c.Response.OutputStream.Write(b,0,b.Length);c.Response.Close();}catch{}}});thread.IsBackground=true;thread.Start();}
 public void Dispose(){listener.Stop();listener.Close();thread.Join(2000);}
}
'@
function Assert($v,$why){if(-not $v){throw $why}}
$tcp=New-Object Net.Sockets.TcpListener([Net.IPAddress]::Loopback,0);$tcp.Start();$port=$tcp.LocalEndpoint.Port;$tcp.Stop()
$fixture=New-Object TransferFixture($port)
$dir=Join-Path $env:TEMP ('hm-transfer-'+[guid]::NewGuid().ToString('N'));[void](New-Item -ItemType Directory -Path $dir)
try{
 $dest=Join-Path $dir 'Тестовый файл.txt';[IO.File]::WriteAllText($dest,'original must survive')
 # A slow response must still service local cancellation during the request.
 $RELAY=$fixture.Url.TrimEnd('/')
 $script:Token='fixture'
 $sent=Do-FetchFile @{path=$dest}
 Assert ($script:ticks -gt 0 -and $sent.text -like 'test*') 'transfer blocked the pump'
 $sent=Do-FetchFile @{path=$dir}
 Assert ($sent.text -like 'test*') 'archive transfer failed'
 $script:EndRequested=$true
 try { Wait-FileOperation ([Threading.Tasks.Task]::Delay(5000)); throw 'did not cancel' }
 catch { if ($_.Exception.Message -notlike 'File transfer cancelled*') { throw } }
 $script:EndRequested=$false
 $r=Do-PushFile @{path=$dest;url=$fixture.Url;unique=$true}
 Assert ($r.path -eq (Join-Path $dir 'Тестовый файл (1).txt')) 'collision did not select new filename'
 Assert ([IO.File]::ReadAllText($dest) -eq 'original must survive') 'drop overwrote existing file'
 Assert ([IO.File]::ReadAllText($r.path) -eq 'Transfer fixture: data must stay exact.') 'copied bytes differ'
 $r2=Do-PushFile @{path=$dest;url=$fixture.Url;unique=$true}
 Assert ($r2.path -eq (Join-Path $dir 'Тестовый файл (2).txt')) 'second collision failed'
 Assert (@(Get-ChildItem -LiteralPath $dir -Force|Where-Object{$_.Extension -eq '.part'}).Count -eq 0) 'temporary data remained'
 Write-Output 'File transfer: Unicode filename, exact bytes, unique names, no overwrite and temporary cleanup PASS'
}finally{$fixture.Dispose();Remove-Item -LiteralPath $dir -Recurse -Force}
