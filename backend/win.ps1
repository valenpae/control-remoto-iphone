# Motor de entrada de Windows: lee órdenes por la entrada estándar (una por línea) y las ejecuta con SendInput.
# Órdenes: m dx dy | d b | u b | s dx dy | k nombre mods | t base64 | media nombre | pos | quit
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class RC {
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
  [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Explicit)] struct INPUTUNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public INPUTUNION u; }
  [DllImport("user32.dll", SetLastError=true)] static extern uint SendInput(uint n, INPUT[] inputs, int size);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll")] static extern int GetSystemMetrics(int i);
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern uint MapVirtualKey(uint code, uint type);
  static void Send(INPUT i) { SendInput(1, new INPUT[] { i }, Marshal.SizeOf(typeof(INPUT))); }
  public static void Init() { SetProcessDPIAware(); }
  public static void Mouse(uint flags, int data) {
    INPUT i = new INPUT(); i.type = 0; i.u.mi.dwFlags = flags; i.u.mi.mouseData = unchecked((uint)data); Send(i);
  }
  public static void Key(ushort vk, bool up, bool ext) {
    INPUT i = new INPUT(); i.type = 1; i.u.ki.wVk = vk; i.u.ki.wScan = (ushort)MapVirtualKey(vk, 0);
    i.u.ki.dwFlags = (up ? 2u : 0u) | (ext ? 1u : 0u); Send(i);
  }
  public static void Uni(char c, bool up) {
    INPUT i = new INPUT(); i.type = 1; i.u.ki.wScan = c; i.u.ki.dwFlags = 4u | (up ? 2u : 0u); Send(i);
  }
  public static void GetPos(out int x, out int y) { POINT p; GetCursorPos(out p); x = p.X; y = p.Y; }
  public static void SetPos(int x, int y) { SetCursorPos(x, y); }
  public static int Metric(int i) { return GetSystemMetrics(i); }
}
"@

[RC]::Init()
$inv = [Globalization.CultureInfo]::InvariantCulture
function N([string]$s) { return [double]::Parse($s, $inv) }

$KEYVK = @{
  'enter'=0x0D; 'backspace'=0x08; 'tab'=0x09; 'escape'=0x1B; 'space'=0x20
  'left'=0x25; 'up'=0x26; 'right'=0x27; 'down'=0x28
  'home'=0x24; 'end'=0x23; 'pageup'=0x21; 'pagedown'=0x22; 'delete'=0x2E
  ','=0xBC; '.'=0xBE; '-'=0xBD; '='=0xBB; '/'=0xBF; ';'=0xBA; "'"=0xDE; '['=0xDB; ']'=0xDD; '\'=0xDC; '`'=0xC0
}
for ($i = 1; $i -le 12; $i++) { $KEYVK["f$i"] = 0x6F + $i }
foreach ($c in [char[]]'abcdefghijklmnopqrstuvwxyz') { $KEYVK[[string]$c] = [int][char]::ToUpper($c) }
foreach ($c in [char[]]'0123456789') { $KEYVK[[string]$c] = [int]$c }
$EXTKEYS = @('left','right','up','down','home','end','pageup','pagedown','delete')
$MODVK = @{ 'ctrl'=0x11; 'shift'=0x10; 'alt'=0x12; 'meta'=0x5B }
$MEDIAVK = @{ 'playpause'=0xB3; 'next'=0xB0; 'prev'=0xB1; 'volup'=0xAF; 'voldown'=0xAE; 'mute'=0xAD }
$DOWN = @{ 'l'=0x2; 'r'=0x8; 'm'=0x20 }
$UP = @{ 'l'=0x4; 'r'=0x10; 'm'=0x40 }

$fx = 0.0; $fy = 0.0; $have = $false
$sv = 0.0; $sh = 0.0

[Console]::Out.WriteLine('ready')
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  $line = $line.Trim().TrimStart([char]0xFEFF).Trim()
  if ($line -eq '') { continue }
  try {
    $p = $line.Split(' ')
    switch ($p[0]) {
      'm' {
        $dx = N $p[1]; $dy = N $p[2]
        $x = 0; $y = 0
        [RC]::GetPos([ref]$x, [ref]$y)
        if (-not $have -or [math]::Abs($x - [math]::Round($fx)) -gt 1 -or [math]::Abs($y - [math]::Round($fy)) -gt 1) {
          $fx = $x; $fy = $y; $have = $true
        }
        $fx += $dx; $fy += $dy
        $minx = [RC]::Metric(76); $miny = [RC]::Metric(77)
        $maxx = $minx + [RC]::Metric(78) - 1; $maxy = $miny + [RC]::Metric(79) - 1
        if ($fx -lt $minx) { $fx = $minx }; if ($fx -gt $maxx) { $fx = $maxx }
        if ($fy -lt $miny) { $fy = $miny }; if ($fy -gt $maxy) { $fy = $maxy }
        [RC]::SetPos([int][math]::Round($fx), [int][math]::Round($fy))
      }
      'd' { [RC]::Mouse([uint32]$DOWN[$p[1]], 0) }
      'u' { [RC]::Mouse([uint32]$UP[$p[1]], 0) }
      's' {
        $dx = N $p[1]; $dy = N $p[2]
        $sv += $dy * 3.0; $sh += -$dx * 3.0
        $n = [int][math]::Truncate($sv); if ($n -ne 0) { $sv -= $n; [RC]::Mouse(0x800, $n) }
        $n = [int][math]::Truncate($sh); if ($n -ne 0) { $sh -= $n; [RC]::Mouse(0x1000, $n) }
      }
      'k' {
        $vk = [uint16]$KEYVK[$p[1]]
        $isExt = $EXTKEYS -contains $p[1]
        $mods = @()
        if ($p[2] -ne '-') { $mods = $p[2].Split(',') }
        foreach ($m in $mods) { [RC]::Key([uint16]$MODVK[$m], $false, $false) }
        [RC]::Key($vk, $false, $isExt)
        [RC]::Key($vk, $true, $isExt)
        [array]::Reverse($mods)
        foreach ($m in $mods) { [RC]::Key([uint16]$MODVK[$m], $true, $false) }
      }
      't' {
        $s = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($p[1]))
                foreach ($ch in $s.ToCharArray()) { [RC]::Uni($ch, $false); [RC]::Uni($ch, $true) }
      }
      'media' {
        $vk = [uint16]$MEDIAVK[$p[1]]
        [RC]::Key($vk, $false, $false); [RC]::Key($vk, $true, $false)
      }
      'pos' {
        $x = 0; $y = 0
        [RC]::GetPos([ref]$x, [ref]$y)
        [Console]::Out.WriteLine("pos $x $y")
      }
      'ping' { [Console]::Out.WriteLine('pong') }
      'quit' { exit 0 }
    }
  } catch {
    [Console]::Error.WriteLine("err $line :: $($_.Exception.Message)")
  }
}
