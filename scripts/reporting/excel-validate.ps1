# Opens every sample workbook in the locally installed Microsoft Excel (COM), forces a full
# recalculation and records formula results, errors, frozen panes, filters and print setup.
# Read-only: workbooks are closed without saving. Usage:
#   powershell -ExecutionPolicy Bypass -File scripts/reporting/excel-validate.ps1 <samplesDir> <out.json> [<pdfOutDir>]
param([string]$Dir, [string]$Out, [string]$PdfDir = '')
$ErrorActionPreference = 'Stop'
$xl = New-Object -ComObject Excel.Application
$xl.Visible = $false; $xl.DisplayAlerts = $false
$results = @()
try {
  Get-ChildItem -Path $Dir -Filter *.xlsx | Sort-Object Name | ForEach-Object {
    $wb = $xl.Workbooks.Open($_.FullName, 0, $true)
    $xl.CalculateFull()
    $sheets = @()
    foreach ($ws in $wb.Worksheets) {
      $ws.Activate() | Out-Null
      $formulas = @(); $errors = 0
      $used = $ws.UsedRange
      foreach ($c in $used.Cells) {
        if ($c.HasFormula) {
          $v = $c.Value2
          if ($v -is [int] -and $v -lt -2146820000) { $errors++ }
          $formulas += [pscustomobject]@{ addr = $c.Address($false, $false); formula = $c.Formula; value = $v }
        }
      }
      $win = $xl.ActiveWindow
      $sheets += [pscustomobject]@{
        name = $ws.Name; rows = $used.Rows.Count; cols = $used.Columns.Count
        freeze = [bool]$win.FreezePanes; splitRow = $win.SplitRow
        autoFilter = [bool]$ws.AutoFilterMode
        paper = $ws.PageSetup.PaperSize; orientation = $ws.PageSetup.Orientation
        fitWide = $ws.PageSetup.FitToPagesWide; printTitleRows = $ws.PageSetup.PrintTitleRows
        formulaCount = $formulas.Count; errorCount = $errors; formulas = $formulas
      }
    }
    if ($PdfDir -ne '') {
      $pdf = Join-Path $PdfDir ($_.BaseName + '.excel.pdf')
      $wb.ExportAsFixedFormat(0, $pdf)
    }
    $results += [pscustomobject]@{ file = $_.Name; opened = $true; sheets = $sheets }
    $wb.Close($false)
  }
} finally {
  $xl.Quit() | Out-Null
  [System.Runtime.InteropServices.Marshal]::ReleaseComObject($xl) | Out-Null
}
$results | ConvertTo-Json -Depth 6 | Out-File -Encoding utf8 $Out
"validated $($results.Count) workbooks"
