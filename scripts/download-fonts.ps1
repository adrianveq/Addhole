$fontsDir = Resolve-Path (Join-Path $PSScriptRoot "..") | ForEach-Object { Join-Path $_ "public\fonts" }
if (-not (Test-Path $fontsDir)) {
    New-Item -ItemType Directory -Path $fontsDir -Force | Out-Null
}

$fonts = @{
    "fredoka-bold.ttf"         = "https://github.com/google/fonts/raw/main/ofl/fredoka/Fredoka%5Bwdth%2Cwght%5D.ttf"
    "nunito-bold.ttf"          = "https://github.com/google/fonts/raw/main/ofl/nunito/Nunito%5Bwght%5D.ttf"
    "nunito-black.ttf"         = "https://github.com/google/fonts/raw/main/ofl/nunito/Nunito%5Bwght%5D.ttf"
    "rubik-bold.ttf"           = "https://github.com/google/fonts/raw/main/ofl/rubik/Rubik%5Bwght%5D.ttf"
    "varela-round.ttf"         = "https://github.com/google/fonts/raw/main/ofl/varelaround/VarelaRound-Regular.ttf"
    "lato-regular.ttf"         = "https://github.com/google/fonts/raw/main/ofl/lato/Lato-Regular.ttf"
    "lato-bold.ttf"            = "https://github.com/google/fonts/raw/main/ofl/lato/Lato-Bold.ttf"
    "lato-black.ttf"           = "https://github.com/google/fonts/raw/main/ofl/lato/Lato-Black.ttf"
    "inter-bold.ttf"           = "https://github.com/google/fonts/raw/main/ofl/inter/Inter%5Bopsz%2Cwght%5D.ttf"
    "montserrat-black.ttf"     = "https://github.com/google/fonts/raw/main/ofl/montserrat/Montserrat%5Bwght%5D.ttf"
    "oswald-bold.ttf"          = "https://github.com/google/fonts/raw/main/ofl/oswald/Oswald%5Bwght%5D.ttf"
    "playfair-bold.ttf"        = "https://github.com/google/fonts/raw/main/ofl/playfairdisplay/PlayfairDisplay%5Bwght%5D.ttf"
    "jetbrains-mono-bold.ttf"  = "https://github.com/google/fonts/raw/main/ofl/jetbrainsmono/JetBrainsMono%5Bwght%5D.ttf"
}

foreach ($entry in $fonts.GetEnumerator()) {
    $dest = Join-Path $fontsDir $entry.Key
    Write-Host "Downloading $($entry.Key)..."
    Invoke-WebRequest -Uri $entry.Value -OutFile $dest -UseBasicParsing
}

Write-Host "Done! Downloaded $($fonts.Count) fonts to $fontsDir"
