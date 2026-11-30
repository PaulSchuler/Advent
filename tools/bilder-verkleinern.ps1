<#
.SYNOPSIS
    Verkleinert die Fotos für den Adventskalender und entfernt die Metadaten.

.DESCRIPTION
    Liest alle JPG-, JPEG- und PNG-Dateien aus dem Quellordner, dreht sie gemäß
    ihrer EXIF-Ausrichtung, verkleinert sie auf höchstens -MaxPixel (lange Seite)
    und speichert sie als JPEG im Zielordner. Dabei fallen alle Metadaten weg
    (Kamera, Aufnahmezeit, GPS-Ort).

    Die Dateinamen bleiben erhalten (aus 7.png wird 7.jpeg). Danach den Inhalt
    des Zielordners wie gewohnt mit Passwort (AES-256) zu img/images.zip packen.

    Braucht nur Windows, keine weitere Software. iPhone-Fotos im HEIC-Format
    vorher als JPEG exportieren.

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File tools\bilder-verkleinern.ps1 -Quelle C:\Fotos\Advent -Ziel C:\Fotos\Advent-klein
#>
param(
    [Parameter(Mandatory = $true)] [string] $Quelle,
    [Parameter(Mandatory = $true)] [string] $Ziel,
    [ValidateRange(200, 8000)] [int] $MaxPixel = 1600,
    [ValidateRange(1, 100)] [int] $Qualitaet = 82
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$quellOrdner = (Resolve-Path -LiteralPath $Quelle).Path
$zielOrdner = (New-Item -ItemType Directory -Force -Path $Ziel).FullName
if ($quellOrdner -eq $zielOrdner) {
    throw 'Quelle und Ziel müssen verschiedene Ordner sein.'
}

$jpegCodec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
$encoderParams = New-Object System.Drawing.Imaging.EncoderParameters 1
$encoderParams.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality, [long]$Qualitaet)

# Rand-Artefakte beim Skalieren vermeiden
$imageAttributes = New-Object System.Drawing.Imaging.ImageAttributes
$imageAttributes.SetWrapMode([System.Drawing.Drawing2D.WrapMode]::TileFlipXY)

# EXIF-Ausrichtung (Tag 0x0112) -> nötige Drehung
$exifOrientation = 0x0112
$drehungen = @{
    2 = 'RotateNoneFlipX'; 3 = 'Rotate180FlipNone'; 4 = 'Rotate180FlipX'; 5 = 'Rotate90FlipX'
    6 = 'Rotate90FlipNone'; 7 = 'Rotate270FlipX'; 8 = 'Rotate270FlipNone'
}

$dateien = Get-ChildItem -LiteralPath $quellOrdner -File | Where-Object { $_.Extension -match '^\.(jpe?g|png)$' }
if (-not $dateien) {
    throw "Keine JPG-, JPEG- oder PNG-Dateien in $quellOrdner gefunden."
}

$summeVorher = 0
$summeNachher = 0
foreach ($datei in $dateien) {
    $original = [System.Drawing.Image]::FromFile($datei.FullName)
    try {
        if ($original.PropertyIdList -contains $exifOrientation) {
            $ausrichtung = [int][BitConverter]::ToUInt16($original.GetPropertyItem($exifOrientation).Value, 0)
            if ($drehungen.ContainsKey($ausrichtung)) {
                $original.RotateFlip([System.Drawing.RotateFlipType]$drehungen[$ausrichtung])
            }
        }

        $faktor = [Math]::Min(1.0, $MaxPixel / [Math]::Max($original.Width, $original.Height))
        $breite = [int][Math]::Round($original.Width * $faktor)
        $hoehe = [int][Math]::Round($original.Height * $faktor)

        # Neues Bild ohne Metadaten
        $bild = New-Object System.Drawing.Bitmap $breite, $hoehe
        try {
            $grafik = [System.Drawing.Graphics]::FromImage($bild)
            try {
                $grafik.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
                $grafik.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
                $grafik.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
                $grafik.Clear([System.Drawing.Color]::White) # transparente PNG-Bereiche werden weiß
                $grafik.DrawImage($original, (New-Object System.Drawing.Rectangle 0, 0, $breite, $hoehe),
                    0, 0, $original.Width, $original.Height, [System.Drawing.GraphicsUnit]::Pixel, $imageAttributes)
            } finally {
                $grafik.Dispose()
            }
            $zielDatei = Join-Path $zielOrdner ($datei.BaseName + '.jpeg')
            $bild.Save($zielDatei, $jpegCodec, $encoderParams)
        } finally {
            $bild.Dispose()
        }
    } finally {
        $original.Dispose()
    }

    $neu = Get-Item -LiteralPath $zielDatei
    $summeVorher += $datei.Length
    $summeNachher += $neu.Length
    '{0,-14} {1,6:N0} KB -> {2,5:N0} KB  ({3} x {4})' -f $datei.Name, ($datei.Length / 1KB), ($neu.Length / 1KB), $breite, $hoehe
}

''
'{0} Bilder: {1:N1} MB -> {2:N1} MB, gespeichert in {3}' -f $dateien.Count, ($summeVorher / 1MB), ($summeNachher / 1MB), $zielOrdner
'Jetzt den Inhalt dieses Ordners mit Passwort (AES-256) zu img/images.zip packen.'
