/**
 * Kick.com API katmani.
 *
 * Iki farkli API kullaniliyor:
 *
 *  - Gayriresmi (kick.com/api/v2): kanal/chatroom bilgisi ve takip suresi.
 *    Cloudflare bot korumasi Node'dan gelen istegi TLS parmak izinden
 *    tanidigi icin 403 donuyor; bu cagrilar tarayici paneli uzerinden
 *    yapiliyor (bkz. browser-proxy.js).
 *
 *  - Resmi (api.kick.com/public/v1): chat'e mesaj yazma. OAuth gerektirir,
 *    Node'dan dogrudan calisiyor.
 */

const UNOFFICIAL_BASE = 'https://kick.com/api/v2';
const OFFICIAL_BASE = 'https://api.kick.com/public/v1';

class KickApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'KickApiError';
    this.status = status;
  }
}

/**
 * Kanal bilgisini ceker. chatroomId olmadan chat'e baglanamayiz.
 * @param {string} slug kick.com/<slug>
 * @param {import('./browser-proxy.js').BrowserProxy} proxy
 */
export async function getChannel(slug, proxy) {
  const data = await proxy.fetchJson(`${UNOFFICIAL_BASE}/channels/${encodeURIComponent(slug)}`);
  if (!data?.chatroom?.id) {
    throw new KickApiError(`"${slug}" icin chatroom bulunamadi`, 404);
  }
  return {
    slug: data.slug ?? slug,
    channelId: data.id,
    chatroomId: data.chatroom.id,
    // Resmi API'ye mesaj gonderirken broadcaster_user_id olarak bu lazim.
    broadcasterUserId: data.user_id,
    username: data.user?.username ?? slug,
  };
}

// Ayni kullaniciyi tekrar tekrar sorgulamayalim: {username -> {days, at}}
const followCache = new Map();
const FOLLOW_CACHE_TTL_MS = 10 * 60 * 1000;

/**
 * Kullanicinin kanali kac gundur takip ettigini dondurur.
 *
 * Bu ucu HER katilimci icin cagirmak rate-limit yer. Sadece cekilisten
 * cikan aday icin cagriliyor (bkz. giveaway.js).
 *
 * @returns {Promise<number|null>} gun sayisi, takip etmiyorsa -1, hata varsa null
 */
export async function getFollowAgeDays(channelSlug, username, proxy) {
  const key = `${channelSlug}:${username.toLowerCase()}`;
  const hit = followCache.get(key);
  if (hit && Date.now() - hit.at < FOLLOW_CACHE_TTL_MS) return hit.days;

  let days;
  try {
    const data = await proxy.fetchJson(
      `${UNOFFICIAL_BASE}/channels/${encodeURIComponent(channelSlug)}` +
        `/users/${encodeURIComponent(username)}`,
    );
    // following_since yoksa kullanici kanali takip etmiyor demektir.
    days = data?.following_since
      ? Math.floor((Date.now() - new Date(data.following_since).getTime()) / 86_400_000)
      : -1;
  } catch (err) {
    // Hatayi "takip etmiyor" saymiyoruz; cagiran taraf null'i ayirt etsin.
    console.warn(`[kick-api] takip suresi alinamadi (${username}): ${err.message}`);
    return null;
  }

  followCache.set(key, { days, at: Date.now() });
  return days;
}

/**
 * Resmi API ile chat'e mesaj yazar. chat:write scope'u gerekir.
 * type "bot" ise mesaj uygulamanin kendi adiyla gider ve
 * broadcaster_user_id gonderilmez.
 */
export async function postChatMessage(accessToken, { content, broadcasterUserId, type = 'bot' }) {
  const body = { content: content.slice(0, 500), type };
  if (type === 'user') body.broadcaster_user_id = broadcasterUserId;

  const res = await fetch(`${OFFICIAL_BASE}/chat`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    throw new KickApiError(`chat gonderilemedi -> HTTP ${res.status} ${await res.text()}`, res.status);
  }
  return res.json();
}

export { KickApiError };
