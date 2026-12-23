import { EventEmitter } from 'node:events';

/**
 * Kick chat okuyucusu.
 *
 * Kick'in chat'i public bir Pusher uygulamasi uzerinden yayinlaniyor.
 * App key ve cluster herkese acik, kimlik dogrulama gerekmiyor: subscribe
 * isteginde auth alani bos gecilir.
 *
 * Bu uclarin hicbiri dokumante degil. Kick app key'i ara sira degistiriyor;
 * baglanti aniden kesilirse guncel degeri kick.com'un network isteklerinden
 * almak gerekebilir.
 */
const PUSHER_APP_KEY = '34bf7a0ff419a2a775b9';
const PUSHER_URL =
  `wss://ws-us2.pusher.com/app/${PUSHER_APP_KEY}` +
  '?protocol=7&client=js&version=8.4.0&flash=false';

const CHAT_MESSAGE_EVENT = 'App\\Events\\ChatMessageEvent';

/**
 * Sessizlik suresi. Pusher bu degeri connection_established icinde
 * kendisi bildiriyor; asagidaki yalnizca bildirmezse kullanilan yedek.
 */
const DEFAULT_ACTIVITY_TIMEOUT_MS = 120_000;
/** Ping'e bu sure icinde pong gelmezse baglanti gercekten olmustur. */
const PONG_TIMEOUT_MS = 30_000;
const RECONNECT_BASE_MS = 1_000;
const RECONNECT_MAX_MS = 30_000;

/**
 * Olaylar:
 *   'message'   -> normalize edilmis chat mesaji
 *   'status'    -> { state: 'connecting'|'connected'|'disconnected', detail? }
 */
export class KickChatClient extends EventEmitter {
  #chatroomId;
  #ws = null;
  #activityTimer = null;
  #pongTimer = null;
  #reconnectTimer = null;
  #attempts = 0;
  #closedByUser = false;
  #activityTimeoutMs;
  #pongTimeoutMs;

  constructor(chatroomId, { activityTimeoutMs, pongTimeoutMs } = {}) {
    super();
    this.#chatroomId = chatroomId;
    // Testlerin kisa surelerle calisabilmesi icin disaridan verilebiliyor.
    this.#activityTimeoutMs = activityTimeoutMs ?? DEFAULT_ACTIVITY_TIMEOUT_MS;
    this.#pongTimeoutMs = pongTimeoutMs ?? PONG_TIMEOUT_MS;
  }

  connect() {
    this.#closedByUser = false;
    this.#openSocket();
  }

  disconnect() {
    this.#closedByUser = true;
    clearTimeout(this.#reconnectTimer);
    this.#clearTimers();
    this.#ws?.close();
    this.#ws = null;
  }

  #openSocket() {
    this.emit('status', { state: 'connecting' });

    // Node 22+ global WebSocket saglar, harici paket gerekmiyor.
    const ws = new WebSocket(PUSHER_URL);
    this.#ws = ws;

    ws.addEventListener('message', (ev) => this.#onMessage(ev));
    ws.addEventListener('error', () => {
      // 'close' zaten pesinden gelecek; yeniden baglanmayi orada yonetiyoruz.
      this.emit('status', { state: 'disconnected', detail: 'socket hatasi' });
    });
    ws.addEventListener('close', (ev) => {
      this.#clearTimers();
      if (this.#closedByUser) return;
      this.emit('status', { state: 'disconnected', detail: `kod ${ev.code}${ev.reason ? `: ${ev.reason}` : ''}` });
      this.#scheduleReconnect();
    });
  }

  #onMessage(ev) {
    this.#bumpActivityTimer();

    let frame;
    try {
      frame = JSON.parse(ev.data);
    } catch {
      return;
    }

    // Pusher payload'u string olarak tasir, bir kez daha cozmek gerekiyor.
    let data = frame.data;
    if (typeof data === 'string') {
      try {
        data = JSON.parse(data);
      } catch {
        data = {};
      }
    }

    switch (frame.event) {
      case 'pusher:connection_established':
        this.#attempts = 0;
        // Sunucu kendi sessizlik esigini bildiriyor (saniye cinsinden).
        if (data?.activity_timeout > 0) {
          this.#activityTimeoutMs = data.activity_timeout * 1000;
        }
        this.#send({
          event: 'pusher:subscribe',
          data: { auth: '', channel: `chatrooms.${this.#chatroomId}.v2` },
        });
        break;

      case 'pusher_internal:subscription_succeeded':
        this.emit('status', { state: 'connected' });
        break;

      case 'pusher:ping':
        this.#send({ event: 'pusher:pong', data: {} });
        break;

      case CHAT_MESSAGE_EVENT:
        this.emit('message', normalizeMessage(data));
        break;
    }
  }

  #send(obj) {
    if (this.#ws?.readyState === WebSocket.OPEN) {
      this.#ws.send(JSON.stringify(obj));
    }
  }

  /**
   * Pusher'in canli tutma kurali: sessizlik esigi dolunca baglantiyi
   * kapatmak yerine once ping atilir. Sessiz bir chat'te (yayin kapaliyken)
   * dogrudan kapatmak, iki dakikada bir gereksiz kopma/yeniden baglanma
   * dongusune yol aciyordu.
   */
  #bumpActivityTimer() {
    this.#clearTimers();
    this.#activityTimer = setTimeout(() => {
      this.#send({ event: 'pusher:ping', data: {} });
      // Pong (ya da herhangi bir mesaj) gelmezse baglanti gercekten olmus.
      this.#pongTimer = setTimeout(() => this.#ws?.close(), this.#pongTimeoutMs);
    }, this.#activityTimeoutMs);
  }

  #clearTimers() {
    clearTimeout(this.#activityTimer);
    clearTimeout(this.#pongTimer);
    this.#activityTimer = null;
    this.#pongTimer = null;
  }

  #scheduleReconnect() {
    const delay = Math.min(RECONNECT_BASE_MS * 2 ** this.#attempts, RECONNECT_MAX_MS);
    this.#attempts += 1;
    this.#reconnectTimer = setTimeout(() => this.#openSocket(), delay);
  }
}

/**
 * Bazi kullanicilar goruntude ayni ama farkli gorunen isim uretmek icin
 * gorunmez Unicode tag karakterleri kullaniyor. Keyword eslesmesini
 * bozmamasi icin temizliyoruz.
 */
function stripInvisible(text) {
  return text.replace(/[\u200B\u200C\u200D\uFEFF\u{E0000}-\u{E007F}]/gu, '');
}

function normalizeMessage(raw) {
  const badges = raw?.sender?.identity?.badges ?? [];
  // Kick'te kanalin ilk aboneleri "founder" rozeti tasir; onlari da abone say.
  const subBadge = badges.find((b) => b.type === 'subscriber' || b.type === 'founder');

  return {
    id: raw?.id,
    content: stripInvisible(raw?.content ?? '').trim(),
    createdAt: raw?.created_at,
    sender: {
      id: raw?.sender?.id,
      username: raw?.sender?.username ?? '',
      slug: raw?.sender?.slug,
      isSubscriber: Boolean(subBadge),
      // Abonelik ayi rozetin count alanindan bedava geliyor, ek istek gerekmiyor.
      subMonths: subBadge?.count ?? 0,
      isModerator: badges.some((b) => b.type === 'moderator'),
      badges,
    },
  };
}
