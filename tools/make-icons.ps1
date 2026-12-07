# Genera los íconos (PNG) con System.Drawing. Sin descargas.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$root = Split-Path -Parent $PSScriptRoot
$assets = Join-Path $root 'assets'
New-Item -ItemType Directory -Force $assets | Out-Null

function New-RoundPath([float]$x, [float]$y, [float]$w, [float]$h, [float]$r) {
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = $r * 2
  $p.AddArc($x, $y, $d, $d, 180, 90)
  $p.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $p.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
  $p.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $p.CloseFigure()
  return $p
}

function New-Canvas([int]$size) {
  $bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'HighQuality'
  $g.PixelOffsetMode = 'HighQuality'
  $g.InterpolationMode = 'HighQualityBicubic'
  $g.Clear([System.Drawing.Color]::Transparent)
  return @{ bmp = $bmp; g = $g }
}

# Ícono de app: cuadrado redondeado azul con una superficie táctil y un cursor.
function Draw-AppIcon([int]$size, [string]$out, [bool]$square) {
  $c = New-Canvas $size; $g = $c.g; $bmp = $c.bmp
  $s = [float]$size
  $rect = New-Object System.Drawing.RectangleF(0, 0, $s, $s)
  $grad = New-Object System.Drawing.Drawing2D.LinearGradientBrush($rect, [System.Drawing.Color]::FromArgb(255, 96, 160, 255), [System.Drawing.Color]::FromArgb(255, 40, 84, 214), 55)
  if ($square) { $g.FillRectangle($grad, 0, 0, $s, $s) }
  else {
    $bg = New-RoundPath ($s * 0.04) ($s * 0.04) ($s * 0.92) ($s * 0.92) ($s * 0.21)
    $g.FillPath($grad, $bg)
  }
  # superficie táctil
  $pen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(235, 255, 255, 255), ($s * 0.045))
  $pad = New-RoundPath ($s * 0.24) ($s * 0.2) ($s * 0.52) ($s * 0.6) ($s * 0.07)
  $g.DrawPath($pen, $pad)
  # cursor (flecha)
  $pts = @(
    (New-Object System.Drawing.PointF(($s * 0.40), ($s * 0.32))),
    (New-Object System.Drawing.PointF(($s * 0.40), ($s * 0.62))),
    (New-Object System.Drawing.PointF(($s * 0.475), ($s * 0.55))),
    (New-Object System.Drawing.PointF(($s * 0.53), ($s * 0.68))),
    (New-Object System.Drawing.PointF(($s * 0.585), ($s * 0.655))),
    (New-Object System.Drawing.PointF(($s * 0.53), ($s * 0.53))),
    (New-Object System.Drawing.PointF(($s * 0.63), ($s * 0.53)))
  )
  $g.FillPolygon([System.Drawing.Brushes]::White, [System.Drawing.PointF[]]$pts)
  $g.Dispose()
  $bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
}

# Ícono de la barra de menú de Mac: solo negro con transparencia ("template").
function Draw-Template([int]$size, [string]$out) {
  $c = New-Canvas $size; $g = $c.g; $bmp = $c.bmp
  $s = [float]$size
  $pen = New-Object System.Drawing.Pen([System.Drawing.Color]::Black, ($s * 0.09))
  $pad = New-RoundPath ($s * 0.14) ($s * 0.14) ($s * 0.72) ($s * 0.72) ($s * 0.14)
  $g.DrawPath($pen, $pad)
  $pts = @(
    (New-Object System.Drawing.PointF(($s * 0.36), ($s * 0.28))),
    (New-Object System.Drawing.PointF(($s * 0.36), ($s * 0.64))),
    (New-Object System.Drawing.PointF(($s * 0.45), ($s * 0.56))),
    (New-Object System.Drawing.PointF(($s * 0.52), ($s * 0.72))),
    (New-Object System.Drawing.PointF(($s * 0.60), ($s * 0.69))),
    (New-Object System.Drawing.PointF(($s * 0.53), ($s * 0.53))),
    (New-Object System.Drawing.PointF(($s * 0.65), ($s * 0.53)))
  )
  $g.FillPolygon([System.Drawing.Brushes]::Black, [System.Drawing.PointF[]]$pts)
  $g.Dispose()
  $bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
}

foreach ($n in 1024, 512, 256, 128, 64, 32, 16) {
  Draw-AppIcon $n (Join-Path $assets "icon-$n.png") $false
}
Draw-AppIcon 180 (Join-Path $root 'web\icon-180.png') $true   # iOS recorta las esquinas solo
Draw-AppIcon 32 (Join-Path $assets 'tray.png') $false
Draw-Template 22 (Join-Path $assets 'trayTemplate.png')
Draw-Template 44 (Join-Path $assets 'trayTemplate@2x.png')
Write-Host 'Íconos generados.'
