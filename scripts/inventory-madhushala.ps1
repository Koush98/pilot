param([string]$Source = 'E:\Madhusala POS\Madhushala Ultimate')
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath $Source).Path
$output = Join-Path $PSScriptRoot '..\docs\liquor\legacy-inventory.json'
$mapping = @{
    frm_login = @('Partial', '/login'); frm_Multilogin = @('Missing', 'Company/year context switching')
    frm_userinfo = @('Existing', '/administration'); frm_userrights = @('Partial', '/administration')
    frm_companyinfo = @('Missing', 'Company/license maintenance'); frm_companyparameter = @('Missing', 'Operational policy'); frm_companyparameter1 = @('Missing', 'Operational policy')
    frm_sys_admin = @('Missing', 'Service/company settings'); frm_yearcreation = @('Missing', 'Year master and carry-forward')
    frm_storage = @('Partial', 'Existing warehouses; /liquor selectors'); frm_masters = @('Partial', 'Catalog; /liquor Items')
    Frm_ManufacturerMaster = @('Partial', '/liquor Items text reference'); frm_unit = @('Missing', 'NAI units')
    frm_itemmstadd = @('Partial', 'Catalog; /liquor Items'); frm_SalesRate = @('Missing', 'Rate plans'); frm_Create_rate_name = @('Missing', 'Rate plans')
    frm_Taxscm = @('Blocked', 'Legacy scheme parity unverified'); frmExciseItemMaster = @('Partial', '/liquor excise-code reference only'); frmExciseTagMaster = @('Missing', 'Validated excise mappings'); frm_tagging = @('Missing', 'Report tags')
    frm_countersales = @('Partial', '/pos'); frm_countersales_batch = @('Missing', 'Batch billing'); frm_SalesQRCode = @('Missing', 'QR print'); frm_KotBilltPrinting = @('Missing', 'KOT')
    frm_purchase = @('Partial', '/liquor quantity receipt only'); frmImportfromPDF = @('Missing', 'Import staging')
    frm_stocktransfer = @('Added', '/liquor Transfer'); frm_stocktransfer2 = @('Partial', '/liquor Transfer; variants unverified'); frm_breakageentry = @('Partial', '/liquor Breakage; no accounting/excise')
    frm_payment = @('Missing', 'Accounting'); frm_receipt_voucher = @('Missing', 'Accounting'); frm_contra_entry = @('Missing', 'Accounting'); frm_journal_vch = @('Missing', 'Accounting'); frm_reconciliation = @('Missing', 'Accounting'); frm_cheque = @('Missing', 'Accounting')
    frm_dayclose = @('Missing', 'Business day lock/reopen'); frm_fine = @('Blocked', 'Detailed source audit needed')
    frm_scheme = @('Missing', 'Scheme engine'); frm_OfferMaster = @('Missing', 'Offers'); frm_ReportForm = @('Partial', 'Existing reports + /liquor operational stock book only'); frm_ReportsPreview = @('Missing', 'Crystal layout parity')
    frm_tally_export = @('Missing', 'Tally'); frm_data_fetch = @('Missing', 'Legacy import/migration'); frm_restore = @('Changed', 'Operator-managed PostgreSQL runbook')
}
$forms = @(Get-ChildItem -LiteralPath $root -Filter '*.cs' -File | Where-Object { $_.BaseName -match '(?i)^frm' -and $_.Name -notlike '*.Designer.cs' } | Sort-Object Name | ForEach-Object {
    $entry = $mapping[$_.BaseName]
    [ordered]@{ name = $_.BaseName; file = $_.Name; sha256 = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash; pilotStatus = $(if ($entry) { $entry[0] } else { 'Unknown' }); pilotMapping = $(if ($entry) { $entry[1] } else { 'Not yet individually mapped' }); parity = 'Not independently verified; see workflow-map.md' }
})
$reports = @(Get-ChildItem -LiteralPath $root -Filter '*.rpt' -File | Sort-Object Name | ForEach-Object {
    [ordered]@{ name = $_.BaseName; file = $_.Name; sha256 = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash; parity = 'Blocked: no exported output / Crystal formula validation' }
})
$data = [ordered]@{ source = $root; evidence = 'Read-only decompiled source inventory; names/hashes are not parity proof'; formCount = $forms.Count; reportCount = $reports.Count; forms = $forms; reports = $reports }
$data | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $output -Encoding utf8
Write-Output "Inventoried $($forms.Count) forms and $($reports.Count) reports. No legacy files modified."
