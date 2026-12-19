import "server-only";

// accounting modülü — sunucu public girişi (3.4)
// members → accounting YASAK; accounting → members/auth/organization İZİNLİ.

export { listBookings, listBookingsForExport, BOOKING_SORTABLE_FIELDS, BOOKING_DEFAULT_SORT } from "./queries/list-bookings";
export type { BookingListFilterKeys } from "./queries/list-bookings";
export { getBooking } from "./queries/get-booking";
export { listAccountBalances, listAccountOptions, listAllAccounts } from "./queries/list-accounts";
export { listCategoryOptions, listAllCategories } from "./queries/list-categories";
export { listProjectOptions, listAllProjects } from "./queries/list-projects";
export { getBudget } from "./queries/get-budget";
export { getLedgerReport } from "./queries/get-ledger";
export { getIncomeExpenseReport, getAnnualReportData } from "./queries/get-income-expense-report";
export { getTreasurerReportData } from "./queries/treasurer-report";
export { computeTreasurerReport } from "./services/treasurer-report";
export { getTreasurerReportAction, generateTreasurerReportPdfAction } from "./actions/treasurer-report";
export { getProjectReport } from "./queries/get-project-report";
export { getAccountingStats } from "./queries/get-accounting-stats";
export { listYearsWithBookings } from "./queries/list-years";
export { getSettings } from "./queries/get-settings";
export { getMemberSyncPreview } from "./queries/preview-member-sync";
export { createBookingAction, updateBookingAction, reverseBookingAction } from "./actions/booking-actions";
// Faz 5 (§ 6): bağış modülünün fiş API'si — izin denetimi çağıran (donations)'ta.
export {
  createSourcedBooking,
  reverseSourcedBooking,
  nextVersionedSourcedBookingId,
  getDonationBookingTargets,
  donationAccountKeyFor,
  listActiveCategoryOptions,
  getPaymentAccountTargets,
  type SourcedBookingInput,
} from "./services/sourced-bookings";
export { createAccountAction, updateAccountAction } from "./actions/account-actions";
export { createCategoryAction, updateCategoryAction } from "./actions/category-actions";
export { createProjectAction, updateProjectAction } from "./actions/project-actions";
export { saveBudgetAction } from "./actions/budget-actions";
export { closeYearAction, unlockYearAction } from "./actions/year-actions";
export { previewMemberSyncAction, runMemberSyncAction } from "./actions/sync-actions";
export { saveSettingsAction } from "./actions/settings-actions";
export { deleteBookingFileAction } from "./actions/delete-file";
export { exportBookingsHandler } from "./handlers/export-bookings";
export { exportIncomeExpenseHandler } from "./handlers/export-income-expense";
export { exportLedgerHandler } from "./handlers/export-ledger";
export { ledgerPdfHandler } from "./handlers/ledger-pdf";
export { annualReportPdfHandler } from "./handlers/annual-report-pdf";
export { bookingVoucherPdfHandler, bookingListPdfHandler } from "./handlers/booking-pdfs";
export { uploadBookingFileHandler } from "./handlers/upload-file";
export { downloadBookingFileHandler } from "./handlers/download-file";
export { berlinToday } from "./utils";
// Entegrasyon carileri (CRM ← Ordvexa Life): dış anahtarla idempotent upsert ve anonimleştirme.
export {
  upsertExternalCustomer,
  findExternalCustomerId,
  anonymizeExternalCustomer,
  type ExternalCustomerInput,
} from "./services/external-contacts";
export { AccountingListView } from "./views/booking-list-view";
export { AccountingCreateView } from "./views/booking-create-view";
export { AccountingDetailView } from "./views/booking-detail-view";
export { AccountingEditView } from "./views/booking-edit-view";
export { AccountingSetupView } from "./views/setup-view";
export { BudgetView } from "./views/budget-view";
export { YearClosingView } from "./views/year-closing-view";
export { MemberSyncView } from "./views/member-sync-view";
export { ReportsView } from "./views/reports-view";
export { TaxView } from "./views/tax-view";
export { ContactsView } from "./views/contacts-view";
export { BankView } from "./views/bank-view";
export { gobdExportHandler, gobdProcedureHandler } from "./handlers/gobd-export";
export { GobdView } from "./views/gobd-view";
export { auditorReportHandler } from "./handlers/auditor-report";
export { treasurerReportHandler } from "./handlers/treasurer-report";
export { treasurerReportPdfHandler } from "./handlers/treasurer-report-pdf";
export { ExtrasView } from "./views/extras-view";
export { dunningPdfHandler } from "./handlers/dunning-pdf";
export { paymentRunHandler } from "./handlers/payment-run";
export { uploadPayableHandler, downloadPayableFileHandler, payableEInvoicePdfHandler } from "./handlers/payable-files";
export { xrechnungHandler, zugferdHandler } from "./handlers/xrechnung";
export { PayablesView, PayableDetailView } from "./views/payables-view";
export { exportDatevHandler } from "./handlers/export-datev";
// Faturalar / proformalar ve belge çıktıları.
export { invoicePdfHandler, renderEventTicketInvoiceForMail } from "./handlers/invoice-pdf";
export { InvoicesView } from "./views/invoices-view";
export { InvoiceDetailView } from "./views/invoice-detail-view";
export {
  createInvoiceAction,
  updateInvoiceAction,
  deleteInvoiceDraftAction,
  issueInvoiceAction,
  convertProformaAction,
  recordInvoicePaymentAction,
  cancelInvoiceAction,
  saveInvoiceSettingsAction,
} from "./actions/invoice-actions";

export { applyAccountingPreset, ACCOUNTING_PRESETS, type OrganizationType } from "./services/setup-preset";
// Banka bağlantısı (banking modülü) hareketleri aynı eşleştirme akışına buradan aktarır.
export { importBankTransactions } from "./services/bank-import";
export type { ParsedTransaction as BankTransactionInput } from "./services/bank-parsers";
// Gelen faturalar kutusuna belge alma (e-posta içe aktarma da bunu kullanır).
export { importPayableFile, payablePrefillSchema, type PayablePrefill } from "./services/payable-import";
// Diğer modüllerin (ör. evrak → "Muhasebeye aktar") kullanıcı yetkisini denetlemesi için.
export { accountingPermissions } from "./permissions";
export { PAYABLE_FILE_EXTENSIONS } from "./handlers/payable-files";
// Envanter ↔ demirbaş senkronu (envanter modülü çağırır).
export { saveAssetForInventoryItem, unlinkAssetFromInventoryItem } from "./services/inventory-assets";
// CRM ve diğer modüller için cari özeti/arama (banka ve vergi bilgisi içermez).
export { getContactSummaries, searchContacts, type ContactSummary } from "./queries/contact-summaries";
export {
  listProjectBookings,
  listProjectBookingFiles,
  PROJECT_BOOKING_FILES_LIMIT,
  type ProjectBookingRow,
  type ProjectBookingFileRow,
} from "./queries/project-bookings";
export { getSepaCreditorSettings } from "./queries/sepa-creditor";
export { AuditRoomView } from "./views/audit-room-view";

export { reopenBankTransactionForBooking, transferBankSettlement } from "./services/bank-reopen";

export { cancelEventTicketInvoice, issueEventTicketInvoice, isEventTicketInvoicePaid, listEventTicketInvoiceOutcomes, quoteEventTicketPrices } from "./services/event-ticket-invoices";
