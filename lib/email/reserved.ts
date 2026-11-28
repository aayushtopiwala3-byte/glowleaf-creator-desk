// D8: reserved test domains are never sent to a real provider.

export function isReservedDomain(email: string): boolean {
  const at = email.lastIndexOf("@");
  if (at === -1) return true;
  const domain = email.slice(at + 1).toLowerCase().trim().replace(/\.$/, "");
  if (["example.com", "example.org", "example.net", "localhost"].includes(domain)) return true;
  if (domain.endsWith(".example.com") || domain.endsWith(".example.org") || domain.endsWith(".example.net")) return true;
  return /(^|\.)(example|test|invalid|localhost)$/.test(domain);
}
