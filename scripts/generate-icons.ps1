Add-Type -AssemblyName System.Drawing

$publicDir = Resolve-Path (Join-Path $PSScriptRoot "..\public")
$sourcePath = Join-Path $publicDir "icon-source.png"

if (-not (Test-Path $sourcePath)) {
    throw "Replace logo source not found: $sourcePath"
}

$sourceImage = [System.Drawing.Image]::FromFile($sourcePath)
$source = New-Object System.Drawing.Bitmap(
    $sourceImage.Width,
    $sourceImage.Height,
    [System.Drawing.Imaging.PixelFormat]::Format32bppPArgb
)
$sourceGraphics = [System.Drawing.Graphics]::FromImage($source)
$sourceGraphics.Clear([System.Drawing.Color]::Transparent)
$sourceGraphics.DrawImage($sourceImage, 0, 0, $sourceImage.Width, $sourceImage.Height)
$sourceGraphics.Dispose()
$sourceImage.Dispose()

$corner = $source.GetPixel(0, 0)
$backgroundTolerance = 36

for ($y = 0; $y -lt $source.Height; $y++) {
    for ($x = 0; $x -lt $source.Width; $x++) {
        $pixel = $source.GetPixel($x, $y)
        $distance =
            [Math]::Abs([int]$pixel.R - [int]$corner.R) +
            [Math]::Abs([int]$pixel.G - [int]$corner.G) +
            [Math]::Abs([int]$pixel.B - [int]$corner.B)

        if ($distance -le $backgroundTolerance) {
            $source.SetPixel($x, $y, [System.Drawing.Color]::FromArgb(0, $pixel.R, $pixel.G, $pixel.B))
        }
    }
}

$sizes = @(16, 32, 48, 72, 96, 128, 144, 180, 192, 256, 384, 512)

foreach ($size in $sizes) {
    $bitmap = New-Object System.Drawing.Bitmap(
        $size,
        $size,
        [System.Drawing.Imaging.PixelFormat]::Format32bppPArgb
    )
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality

    $padding = if ($size -ge 144) { [int]($size * 0.10) } else { [int]($size * 0.06) }
    $inner = $size - ($padding * 2)
    $graphics.DrawImage($source, $padding, $padding, $inner, $inner)

    $bitmap.Save(
        (Join-Path $publicDir ("icon-$size.png")),
        [System.Drawing.Imaging.ImageFormat]::Png
    )
    $graphics.Dispose()
    $bitmap.Dispose()
}

$source.Dispose()
$faviconSource = [System.Drawing.Image]::FromFile((Join-Path $publicDir "icon-32.png"))
$faviconBitmap = New-Object System.Drawing.Bitmap(
    32,
    32,
    [System.Drawing.Imaging.PixelFormat]::Format32bppPArgb
)
$faviconGraphics = [System.Drawing.Graphics]::FromImage($faviconBitmap)
$faviconGraphics.Clear([System.Drawing.Color]::Transparent)
$faviconGraphics.DrawImage($faviconSource, 0, 0, 32, 32)
$faviconGraphics.Dispose()
$faviconSource.Dispose()

$iconHandle = $faviconBitmap.GetHicon()
$favicon = [System.Drawing.Icon]::FromHandle($iconHandle)
$faviconStream = [System.IO.File]::Create((Join-Path $publicDir "favicon.ico"))
$favicon.Save($faviconStream)
$faviconStream.Dispose()
$favicon.Dispose()
$faviconBitmap.Dispose()

Write-Host "Generated Addhole PWA icons in $publicDir"
