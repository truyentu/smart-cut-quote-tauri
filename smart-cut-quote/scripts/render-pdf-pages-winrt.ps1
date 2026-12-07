param(
  [Parameter(Mandatory = $true)]
  [string]$PdfPath,

  [Parameter(Mandatory = $true)]
  [string]$OutDir,

  [int]$WidthPx = 1754
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime

$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Data.Pdf.PdfDocument, Windows.Data.Pdf, ContentType = WindowsRuntime]
$null = [Windows.Data.Pdf.PdfPageRenderOptions, Windows.Data.Pdf, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType = WindowsRuntime]

function Await-WinRtTask($WinRtTask, [Type]$ResultType) {
  $asTaskMethods = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1
  }
  if ($ResultType) {
    $genericMethod = ($asTaskMethods | Where-Object { $_.IsGenericMethod })[0].MakeGenericMethod($ResultType)
    $netTask = $genericMethod.Invoke($null, @($WinRtTask))
    $netTask.Wait()
    return $netTask.Result
  } else {
    $plainMethod = ($asTaskMethods | Where-Object { -not $_.IsGenericMethod })[0]
    $netTask = $plainMethod.Invoke($null, @($WinRtTask))
    $netTask.Wait()
  }
}

$resolvedPdf = (Resolve-Path $PdfPath).Path
if (-not (Test-Path $OutDir)) {
  New-Item -ItemType Directory -Path $OutDir -Force | Out-Null
}
$resolvedOutDir = (Resolve-Path $OutDir).Path

$storageFile = Await-WinRtTask ([Windows.Storage.StorageFile]::GetFileFromPathAsync($resolvedPdf)) ([Windows.Storage.StorageFile])
$pdfDoc = Await-WinRtTask ([Windows.Data.Pdf.PdfDocument]::LoadFromFileAsync($storageFile)) ([Windows.Data.Pdf.PdfDocument])

$pageCount = $pdfDoc.PageCount
Write-Output "Rendering $pageCount pages from $resolvedPdf -> $resolvedOutDir"

for ($i = 0; $i -lt $pageCount; $i++) {
  $page = $pdfDoc.GetPage([uint32]$i)
  try {
    $stream = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
    $opts = New-Object Windows.Data.Pdf.PdfPageRenderOptions
    $opts.DestinationWidth = [uint32]$WidthPx

    Await-WinRtTask ($page.RenderToStreamAsync($stream, $opts)) $null
    $size = [uint32]$stream.Size
    $inputStream = $stream.GetInputStreamAt(0)
    $reader = New-Object Windows.Storage.Streams.DataReader($inputStream)
    $null = Await-WinRtTask ($reader.LoadAsync($size)) ([uint32])

    $bytes = New-Object byte[] $size
    $reader.ReadBytes($bytes)

    $pageNum = ($i + 1).ToString('00')
    $pngPath = Join-Path $resolvedOutDir "page-$pageNum.png"
    [System.IO.File]::WriteAllBytes($pngPath, $bytes)
    Write-Output "  Saved $pngPath ($size bytes)"

    $reader.Dispose()
    $stream.Dispose()
  } finally {
    $page.Dispose()
  }
}
