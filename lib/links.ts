export function phantomLink(currentUrl: string, origin: string): string {
  return `https://phantom.com/ul/browse/${encodeURIComponent(currentUrl)}?ref=${encodeURIComponent(origin)}`;
}

export function solflareLink(currentUrl: string, origin: string): string {
  return `https://solflare.com/ul/v1/browse/${encodeURIComponent(currentUrl)}?ref=${encodeURIComponent(origin)}`;
}

export function isInAppBrowser(userAgent: string): boolean {
  return /WhatsApp|Telegram|FB_IAB|FBAN|FBAV|Instagram|Line\/|Snapchat|TikTok|Twitter|MicroMessenger/i.test(
    userAgent,
  );
}

export function explorerTx(signature: string): string {
  return `https://explorer.solana.com/tx/${signature}`;
}

export function whatsappShare(url: string, text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(`${text}\n${url}`)}`;
}

export function telegramShare(url: string, text: string): string {
  return `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
}
