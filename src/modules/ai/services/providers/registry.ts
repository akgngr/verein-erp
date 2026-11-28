/**
 * İzinli yapay zekâ sağlayıcıları (KVKK/DSGVO). KARAR: liste koda gömülüdür; yalnızca
 * veri işleme sözleşmesi (AVV/DPA) yapılabilen sağlayıcılar ve dernek sunucusundaki yerel
 * model vardır. Yeterlilik kararı olmayan ülkelerdeki bulut API'leri (ör. DeepSeek, GLM)
 * bilinçli olarak YOKTUR; bu modeller ancak "local" ile kendi sunucunuzda çalıştırılabilir.
 * "openrouter": OpenRouter veya benzeri OpenAI uyumlu bir bulut ağ geçidi (adres
 * değiştirilebilir); hangi alt sağlayıcının kullanılacağı ağ geçidinde belirlenir, AVV
 * yönetici sorumluluğundadır. Bu yüzden yalnız "Connected" gizlilik ön ayarında izinlidir.
 */
export const AI_PROVIDER_IDS = ["local", "mistral", "anthropic", "openai", "gemini", "openrouter"] as const;
export type AiProviderId = (typeof AI_PROVIDER_IDS)[number];

export type ProviderSettings = { id: AiProviderId; model: string | null; apiKey: string | null; baseURL: string | null };

/** Model alanı boş bırakılırsa kullanılan varsayılan (OpenAI ve yerel modelde model zorunludur). */
export const DEFAULT_MODELS: Partial<Record<AiProviderId, string>> = {
  anthropic: "claude-opus-5-5",
  mistral: "mistral-large-latest",
  gemini: "gemini-flash-latest",
  openrouter: "openrouter/auto",
};

/** Google Gemini API'nin OpenAI uyumlu ucu. */
export const GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai/";
/** "openrouter" için adres girilmezse kullanılan varsayılan ağ geçidi. */
export const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";

/** Bulut ağ geçidi adresi: yalnız https ve özel ağ dışı (yerel uçlar "local" ile girilir). */
export function isCloudGatewayUrl(value: string): boolean {
  try {
    return new URL(value).protocol === "https:" && !isPrivateEndpoint(value);
  } catch {
    return false;
  }
}

export { isPrivateEndpoint } from "./secure-endpoint";
import { isPrivateEndpoint } from "./secure-endpoint";

/** Sağlayıcı kullanıma hazır mı (anahtar + model; yerelde özel ağ adresi, anahtar isteğe bağlı). */
export function isReady(settings: ProviderSettings): boolean {
  if (!settings.model) return false;
  if (settings.id === "local") return Boolean(settings.baseURL && isPrivateEndpoint(settings.baseURL));
  return Boolean(settings.apiKey);
}
