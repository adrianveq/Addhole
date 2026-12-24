Add-Type -AssemblyName System.Drawing

$publicDir = Resolve-Path (Join-Path $PSScriptRoot "..\public")
$sourcePath = Join-Path $PSScriptRoot "icon-source.png"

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

if ($corner.A -gt 200) {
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
}

# Find tight bounding box of non-transparent pixels so empty margins are removed
$minX = $source.Width
$minY = $source.Height
$maxX = -1
$maxY = -1
$alphaThreshold = 8

for ($y = 0; $y -lt $source.Height; $y++) {
    for ($x = 0; $x -lt $source.Width; $x++) {
        if ($source.GetPixel($x, $y).A -gt $alphaThreshold) {
            if ($x -lt $minX) { $minX = $x }
            if ($y -lt $minY) { $minY = $y }
            if ($x -gt $maxX) { $maxX = $x }
            if ($y -gt $maxY) { $maxY = $y }
        }
    }
}

if ($maxX -lt $minX -or $maxY -lt $minY) {
    throw "Source icon appears completely transparent: $sourcePath"
}

$cropWidth = $maxX - $minX + 1
$cropHeight = $maxY - $minY + 1
$cropRect = New-Object System.Drawing.Rectangle($minX, $minY, $cropWidth, $cropHeight)

function New-CroppedSquareBitmap {
    param(
        [System.Drawing.Bitmap]$SourceBitmap,
        [System.Drawing.Rectangle]$SourceRect,
        [int]$BaseSize = 512
    )

    $square = New-Object System.Drawing.Bitmap(
        $BaseSize,
        $BaseSize,
        [System.Drawing.Imaging.PixelFormat]::Format32bppPArgb
    )
    $g = [System.Drawing.Graphics]::FromImage($square)
    $g.Clear([System.Drawing.Color]::Transparent)
    $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality

    $scale = [Math]::Min($BaseSize / $SourceRect.Width, $BaseSize / $SourceRect.Height)
    $destWidth = [Math]::Max(1, [int][Math]::Round($SourceRect.Width * $scale))
    $destHeight = [Math]::Max(1, [int][Math]::Round($SourceRect.Height * $scale))
    $destX = [int][Math]::Round(($BaseSize - $destWidth) / 2.0)
    $destY = [int][Math]::Round(($BaseSize - $destHeight) / 2.0)

    $g.DrawImage(
        $SourceBitmap,
        (New-Object System.Drawing.Rectangle($destX, $destY, $destWidth, $destHeight)),
        $SourceRect,
        [System.Drawing.GraphicsUnit]::Pixel
    )
    $g.Dispose()
    return $square
}

function Resize-BitmapStepwise {
    param(
        [System.Drawing.Bitmap]$InputBitmap,
        [int]$TargetSize
    )

    $current = New-Object System.Drawing.Bitmap($InputBitmap)
    while ($current.Width -gt ($TargetSize * 2)) {
        $nextSize = [Math]::Max($TargetSize, [int][Math]::Floor($current.Width / 2))
        $next = New-Object System.Drawing.Bitmap(
            $nextSize,
            $nextSize,
            [System.Drawing.Imaging.PixelFormat]::Format32bppPArgb
        )
        $g = [System.Drawing.Graphics]::FromImage($next)
        $g.Clear([System.Drawing.Color]::Transparent)
        $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
        $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
        $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
        $attrs = New-Object System.Drawing.Imaging.ImageAttributes
        $attrs.SetWrapMode([System.Drawing.Drawing2D.WrapMode]::TileFlipXY)
        $g.DrawImage(
            $current,
            (New-Object System.Drawing.Rectangle(0, 0, $nextSize, $nextSize)),
            0, 0, $current.Width, $current.Height,
            [System.Drawing.GraphicsUnit]::Pixel,
            $attrs
        )
        $attrs.Dispose()
        $g.Dispose()
        $current.Dispose()
        $current = $next
    }

    if ($current.Width -ne $TargetSize -or $current.Height -ne $TargetSize) {
        $final = New-Object System.Drawing.Bitmap(
            $TargetSize,
            $TargetSize,
            [System.Drawing.Imaging.PixelFormat]::Format32bppPArgb
        )
        $g = [System.Drawing.Graphics]::FromImage($final)
        $g.Clear([System.Drawing.Color]::Transparent)
        $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
        $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
        $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
        $attrs = New-Object System.Drawing.Imaging.ImageAttributes
        $attrs.SetWrapMode([System.Drawing.Drawing2D.WrapMode]::TileFlipXY)
        $g.DrawImage(
            $current,
            (New-Object System.Drawing.Rectangle(0, 0, $TargetSize, $TargetSize)),
            0, 0, $current.Width, $current.Height,
            [System.Drawing.GraphicsUnit]::Pixel,
            $attrs
        )
        $attrs.Dispose()
        $g.Dispose()
        $current.Dispose()
        $current = $final
    }

    return $current
}

$baseSquare = New-CroppedSquareBitmap -SourceBitmap $source -SourceRect $cropRect -BaseSize 512

function Save-ScaledIcon {
    param(
        [int]$Size,
        [string]$OutputPath,
        [double]$PaddingRatio = 0.0,
        [System.Drawing.Color]$BackgroundColor = [System.Drawing.Color]::Transparent
    )

    $innerSize = [Math]::Max(1, [int][Math]::Round($Size * (1.0 - ($PaddingRatio * 2.0))))
    $resized = Resize-BitmapStepwise -InputBitmap $baseSquare -TargetSize $innerSize

    if ($PaddingRatio -eq 0.0 -and $BackgroundColor.ToArgb() -eq [System.Drawing.Color]::Transparent.ToArgb()) {
        $resized.Save($OutputPath, [System.Drawing.Imaging.ImageFormat]::Png)
        $resized.Dispose()
        return
    }

    $bitmap = New-Object System.Drawing.Bitmap(
        $Size,
        $Size,
        [System.Drawing.Imaging.PixelFormat]::Format32bppPArgb
    )
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    $graphics.Clear($BackgroundColor)
    $graphics.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
    $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality

    $offsetX = [int][Math]::Round(($Size - $innerSize) / 2.0)
    $offsetY = [int][Math]::Round(($Size - $innerSize) / 2.0)
    $graphics.DrawImage($resized, $offsetX, $offsetY, $innerSize, $innerSize)

    $bitmap.Save($OutputPath, [System.Drawing.Imaging.ImageFormat]::Png)
    $graphics.Dispose()
    $bitmap.Dispose()
    $resized.Dispose()
}

$sizes = @(16, 32, 48, 72, 96, 128, 144, 180, 192, 256, 384, 512)

foreach ($size in $sizes) {
    Save-ScaledIcon -Size $size -OutputPath (Join-Path $publicDir ("icon-$size.png")) -PaddingRatio 0.0
}

$maskableBg = [System.Drawing.ColorTranslator]::FromHtml("#1A2028")
foreach ($size in @(192, 512)) {
    Save-ScaledIcon -Size $size -OutputPath (Join-Path $publicDir ("icon-$size-maskable.png")) -PaddingRatio 0.12 -BackgroundColor $maskableBg
}

$baseSquare.Dispose()
$source.Dispose()

# Write a true 32-bit ARGB multi-size ICO (16, 32, 48) with PNG payloads
# instead of System.Drawing.Icon.Save() which quantizes to 16 colors + 1-bit alpha.
$icoSizes = @(16, 32, 48)
$pngPayloads = @()
foreach ($icoSize in $icoSizes) {
    $bytes = [System.IO.File]::ReadAllBytes((Join-Path $publicDir ("icon-$icoSize.png")))
    $pngPayloads += ,@{ Size = $icoSize; Bytes = $bytes }
}

$faviconPath = Join-Path $publicDir "favicon.ico"
$faviconStream = [System.IO.File]::Create($faviconPath)
$writer = New-Object System.IO.BinaryWriter($faviconStream)

# ICONDIR header
$writer.Write([uint16]0)
$writer.Write([uint16]1)
$writer.Write([uint16]$pngPayloads.Count)

$offset = 6 + (16 * $pngPayloads.Count)
foreach ($entry in $pngPayloads) {
    $dimByte = if ($entry.Size -ge 256) { [byte]0 } else { [byte]$entry.Size }
    $writer.Write($dimByte)
    $writer.Write($dimByte)
    $writer.Write([byte]0)
    $writer.Write([byte]0)
    $writer.Write([uint16]1)
    $writer.Write([uint16]32)
    $writer.Write([uint32]$entry.Bytes.Length)
    $writer.Write([uint32]$offset)
    $offset += $entry.Bytes.Length
}

foreach ($entry in $pngPayloads) {
    $writer.Write($entry.Bytes)
}

$writer.Flush()
$writer.Dispose()
$faviconStream.Dispose()

Write-Host "Generated Addhole PWA icons in $publicDir"
