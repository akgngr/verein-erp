import { BlockList, isIP } from "node:net";

/** Only actual IP literals are classified by range; hostnames never match IP prefixes. */
export function isPrivateAddress(address: string): boolean {
  if (isIP(address) === 4) {
    const [a, b] = address.split(".").map(Number);
    return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
  }
  if (isIP(address) === 6) {
    const normalized = new URL(`http://[${address}]/`).hostname.slice(1, -1);
    return normalized === "::1" || /^(fc|fd)[0-9a-f]{2}:/.test(normalized);
  }
  return false;
}

export function isPrivateEndpoint(baseURL: string): boolean {
  let url: URL;
  try { url = new URL(baseURL); } catch { return false; }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.hash || url.search) return false;
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (isIP(host)) return isPrivateAddress(host);
  if (host === "localhost" || host === "host.docker.internal") return true;
  // DNS names are provisional. Every network connection must resolve and pin private IPs.
  return /\.(local|internal|lan|home\.arpa)$/.test(host) || /^[a-z0-9-]+$/.test(host);
}

const nonPublic = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 3],
] as const) nonPublic.addSubnet(network, prefix, "ipv4");

const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");
for (const [network, prefix] of [
  ["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20],
] as const) nonPublic.addSubnet(network, prefix, "ipv6");

export function isPublicAddress(address: string): boolean {
  if (isIP(address) === 4) return !nonPublic.check(address, "ipv4");
  return isIP(address) === 6 && globalV6.check(address, "ipv6") && !nonPublic.check(address, "ipv6");
}

export function isCloudGatewayUrl(value: string): boolean {
  let url: URL;
  try { url = new URL(value); } catch { return false; }
  if (url.protocol !== "https:" || url.username || url.password || url.hash || url.search || /[?#]/.test(value)) return false;
  const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (isIP(host)) return isPublicAddress(host);
  return host.includes(".") && !/\.(localhost|local|internal|lan|home\.arpa|onion)$/.test(host);
}
