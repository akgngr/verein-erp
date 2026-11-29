import "server-only";

// Diğer modüller için (erişim onayı gerekir): import { sendBulkMail } from "@/modules/mailings/server";
export { mailingsPermissions } from "./permissions";
export { sendBulkMail } from "./services/campaigns";
export { getApiDeliveryOutcomes, isEmailChannelReady, listCampaignSummaries } from "./services/campaigns";
export { previewMailingAction, sendMailingTestAction, launchCampaignAction } from "./actions/mailing-actions";
// Kanal eklentileri için (ör. Telegram webhook): ayarlar yalnız sunucuda çözülür.
export { getChannelConfig } from "./services/campaigns";
export { campaignShortcutHref } from "./services/shortcuts";
// Kanal eklentilerinin teslim/okundu bildirimleri için.
export { recordProviderStatus } from "./services/tracking";
export { listDirectChannels, sendDirectMessage } from "./services/direct";
// Kanal eklentilerinin abonelik olaylarını (Telegram /start, /stop) kaynağın rızasına yazması için (#581).
export { recordChannelConsent } from "./services/channel-consent";
