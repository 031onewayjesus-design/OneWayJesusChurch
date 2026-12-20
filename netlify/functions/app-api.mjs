import { getStore } from "@netlify/blobs";
import { createHash, randomUUID } from "node:crypto";

// 오직예수로교회 모바일 웹앱(/app/) 전용 서버 저장소 API
// - 메타데이터(주보·사진첩 목록·악보/공과/동영상/CCM 목록)는 app_meta JSON 블롭 하나로,
// - 업로드된 이미지 바이너리는 media/{id} 블롭으로 분리 저장한다.
// 기존 홈페이지용 cms.mjs(owjc-cms 저장소)와는 완전히 분리된 저장소를 쓴다.

const STORE_NAME = "onewayjesus-app";
const META_KEY = "app_meta";
const MEDIA_PREFIX = "media/";
const MAX_MEDIA_BYTES = 5 * 1024 * 1024;

const MIME_EXT = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "application/pdf": "pdf",
};

const EXT_MIME = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  pdf: "application/pdf",
};

const jsonHeaders = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

// 요청(invocation)마다 새 Blobs 클라이언트를 만든다 — 모듈 최상위에 캐시하면
// NETLIFY_BLOBS_CONTEXT(짧은 수명 토큰)가 만료돼 "Token expired"(502)가 난다.
function appStore() {
  return getStore({ name: STORE_NAME, consistency: "strong" });
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: jsonHeaders });
}

function sha256(value) {
  return createHash("sha256").update(String(value), "utf8").digest("hex");
}

// 기본 관리자 비밀번호는 평문 대신 SHA-256 해시로만 보관한다.
// Netlify 환경변수 APP_ADMIN_PASSWORD를 설정하면 그 값이 우선한다.
const DEFAULT_PASSWORD_HASH = "03ac674216f3e15c761ee1a5e255f067953623c8b388b4459e13f978d7c846f4";

function passwordHash() {
  const envPassword = process.env.APP_ADMIN_PASSWORD;
  return envPassword ? sha256(envPassword) : DEFAULT_PASSWORD_HASH;
}

function sessionToken() {
  return sha256("owjc-app-session:" + passwordHash());
}

function isAuthorized(body) {
  const token = typeof body?.token === "string" ? body.token : "";
  if (token && token === sessionToken()) return true;
  const password = typeof body?.password === "string" ? body.password : "";
  return password.length > 0 && sha256(password) === passwordHash();
}

// ---------------------------------------------------------------
// 기본 초기값 (아직 서버에 저장된 데이터가 없을 때 반환)
// ---------------------------------------------------------------
const DEFAULT_META = {
  verse: {
    ref: "요한복음 14:6",
    text: "\"예수께서 이르시되 내가 곧 길이요 진리요 생명이니 나로 말미암지 않고는 아버지께로 올 자가 없느니라\"",
  },
  bulletins: [
    {
      id: "b-1",
      date: "2026.12.20 주일예배",
      title: "보잘것없어 보이는 곳에서 시작되는 영광",
      scripture: "학개 2장 1-9절",
      preacher: "박도균 담임목사",
      link: "https://onewayjesuschurch.netlify.app/",
      orders: [
        ["묵상기도", "하나님은 영이시니 예배하는 자가 신령과 진정으로 예배할지니라"],
        ["찬양", "천지에 있는 이름 중 (80장)"],
        ["사도신경", "다같이"],
        ["찬양", "내 영혼에 햇빛 비치니 (428장)"],
        ["대표기도", "목미화 사모"],
        ["성경봉독", "학개 2장 1-9절"],
        ["설교", "보잘것없어 보이는 곳에서 시작되는 영광"],
        ["봉헌", "내게 있는 모든 것을 (50장)"],
        ["축복기도", "박도균 목사"],
      ],
      news: [
        "성탄 예배 안내: 12월 25일(금) 새벽 5시 30분 / 오전 11시 성탄축하예배(성만찬)",
        "라온 방문: 12월 24일(목) 오후 3시",
        "새해 신년 예배: 1부 12월 31일(목) 밤 11시 30분 / 2부 2027년 1월 1일(금) 0시",
      ],
    },
  ],
  gallery: [
    {
      id: "p-1",
      title: "주일 오전 예배와 찬양",
      category: "교회사진",
      date: "2026.12.20",
      mode: "샘플",
      url: "https://placehold.co/600x450/0a1426/10b981?text=Sunday+Worship",
      createdAt: 1,
    },
    {
      id: "p-2",
      title: "2027 성경1독 선포식",
      category: "교회사진",
      date: "2026.12.13",
      mode: "샘플",
      url: "https://placehold.co/600x450/101d36/34d399?text=Bible+2027",
      createdAt: 2,
    },
    {
      id: "p-3",
      title: "오늘의 말씀 카드 — 요한복음 14:6",
      category: "성경말씀이미지",
      date: "2026.12.20",
      mode: "샘플",
      url: "https://placehold.co/600x450/0a1426/34d399?text=John+14:6",
      createdAt: 3,
    },
  ],
  sheets: [
    {
      id: "s-1",
      title: "오직 예수 뿐이네",
      artist: "마커스워십",
      key: "G",
      desc: "은혜 아니면 살아갈 수가 없네 호흡마저도 다 주의 것이니",
      url: "https://www.google.com/search?q=오직+예수+뿐이네+G키+악보",
      createdAt: 1,
    },
    {
      id: "s-2",
      title: "은혜 (내가 누려왔던)",
      artist: "손경민",
      key: "C",
      desc: "내가 누려왔던 모든 것들이 당연한 것 아니라 은혜였소",
      url: "https://www.google.com/search?q=은혜+C키+악보",
      createdAt: 2,
    },
    {
      id: "s-3",
      title: "주님은 신실하고",
      artist: "어노인팅",
      key: "A",
      desc: "감사함으로 그 문에 들어가며 찬송함으로",
      url: "https://www.google.com/search?q=주님은+신실하고+A키+악보",
      createdAt: 3,
    },
  ],
  lessons: [],
  videos: [
    {
      id: "v-1",
      title: "주일 오전 예배 (2026.12.13)",
      date: "2026.12.13",
      speaker: "박도균 목사",
      desc: "오직예수로교회 주일 오전 예배",
      url: "https://www.youtube.com/watch?v=C3GlC8bMc0c",
      createdAt: 1,
    },
    {
      id: "v-2",
      title: "주일 오후 찬양 예배 (2026.12.13)",
      date: "2026.12.13",
      speaker: "박도균 목사",
      desc: "",
      url: "https://www.youtube.com/watch?v=iRq1zxOqwE0",
      createdAt: 2,
    },
    {
      id: "v-3",
      title: "나라사랑 호국예배 (2026.12.12)",
      date: "2026.12.12",
      speaker: "박도균 목사",
      desc: "",
      url: "https://www.youtube.com/watch?v=BXeK1doItwQ",
      createdAt: 3,
    },
    {
      id: "v-4",
      title: "금요성령집회 (2026.12.11)",
      date: "2026.12.11",
      speaker: "박도균 목사",
      desc: "",
      url: "https://www.youtube.com/watch?v=pAcg72t42tc",
      createdAt: 4,
    },
  ],
  ccms: [
    {
      id: "c-1",
      title: "오직 예수 뿐이네",
      artist: "마커스워십",
      key: "G",
      desc: "주일예배 결단 찬양으로 추천합니다.",
      url: "https://www.youtube.com/results?search_query=마커스워십+오직+예수+뿐이네",
      createdAt: 1,
    },
    {
      id: "c-2",
      title: "성령이 오셨네",
      artist: "위러브 (WELOVE)",
      key: "D",
      desc: "금요기도회와 새벽묵상에 깊은 은혜가 됩니다.",
      url: "https://www.youtube.com/results?search_query=위러브+성령이+오셨네",
      createdAt: 2,
    },
  ],
};

// ---------------------------------------------------------------
// 정규화 유틸 (저장 데이터 모양 보장)
// ---------------------------------------------------------------
function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function isObj(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function text(value, max = 500) {
  return typeof value === "string" ? value.slice(0, max) : "";
}

function num(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function safeId(value, prefix) {
  const s = typeof value === "string" ? value : "";
  if (/^[A-Za-z0-9_-]{1,64}$/.test(s)) return s;
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function orderList(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter(Array.isArray)
    .slice(0, 80)
    .map((row) => [text(row[0], 80), text(row[1], 400)]);
}

function stringList(value, max = 40, len = 600) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => text(item, len))
    .filter(Boolean)
    .slice(0, max);
}

function normBulletin(item) {
  const o = isObj(item) ? item : {};
  return {
    id: safeId(o.id, "b"),
    date: text(o.date, 80),
    title: text(o.title, 200),
    scripture: text(o.scripture, 120),
    preacher: text(o.preacher, 120),
    link: text(o.link, 800),
    orders: orderList(o.orders),
    news: stringList(o.news, 30, 600),
  };
}

function normGallery(item) {
  const o = isObj(item) ? item : {};
  return {
    id: safeId(o.id, "p"),
    title: text(o.title, 160),
    category: o.category === "성경말씀이미지" ? "성경말씀이미지" : "교회사진",
    date: text(o.date, 40),
    mode: text(o.mode, 40),
    url: text(o.url, 1200),
    mediaId: text(o.mediaId, 90),
    createdAt: num(o.createdAt, Date.now()),
  };
}

function normSheet(item) {
  const o = isObj(item) ? item : {};
  return {
    id: safeId(o.id, "s"),
    title: text(o.title, 200),
    artist: text(o.artist, 160),
    key: text(o.key, 40),
    desc: text(o.desc, 2000),
    url: text(o.url, 1200),
    imageUrl: text(o.imageUrl, 1200),
    mediaId: text(o.mediaId, 90),
    createdAt: num(o.createdAt, Date.now()),
  };
}

function normLesson(item) {
  const o = isObj(item) ? item : {};
  return {
    id: safeId(o.id, "l"),
    title: text(o.title, 200),
    date: text(o.date, 40),
    teacher: text(o.teacher, 120),
    desc: text(o.desc, 8000),
    url: text(o.url, 1200),
    imageUrl: text(o.imageUrl, 1200),
    mediaId: text(o.mediaId, 90),
    createdAt: num(o.createdAt, Date.now()),
  };
}

function normVideo(item) {
  const o = isObj(item) ? item : {};
  return {
    id: safeId(o.id, "v"),
    title: text(o.title, 240),
    date: text(o.date, 40),
    speaker: text(o.speaker, 120),
    desc: text(o.desc, 2000),
    url: text(o.url, 1200),
    createdAt: num(o.createdAt, Date.now()),
  };
}

function normCcm(item) {
  const o = isObj(item) ? item : {};
  return {
    id: safeId(o.id, "c"),
    title: text(o.title, 200),
    artist: text(o.artist, 160),
    key: text(o.key, 40),
    desc: text(o.desc, 2000),
    url: text(o.url, 1200),
    createdAt: num(o.createdAt, Date.now()),
  };
}

const LIST_NORMALIZERS = {
  bulletins: normBulletin,
  gallery: normGallery,
  sheets: normSheet,
  lessons: normLesson,
  videos: normVideo,
  ccms: normCcm,
};

function normVerse(value) {
  if (isObj(value) && typeof value.ref === "string" && typeof value.text === "string") {
    return { ref: text(value.ref, 80), text: text(value.text, 600) };
  }
  return clone(DEFAULT_META.verse);
}

function normalizeMeta(input) {
  const src = isObj(input) ? input : {};
  const list = (key) => {
    if (!Array.isArray(src[key])) return clone(DEFAULT_META[key]);
    return src[key].filter(isObj).slice(0, 1000).map(LIST_NORMALIZERS[key]);
  };
  const meta = {
    verse: normVerse(src.verse),
    bulletins: list("bulletins"),
    gallery: list("gallery"),
    sheets: list("sheets"),
    lessons: list("lessons"),
    videos: list("videos"),
    ccms: list("ccms"),
  };
  if (typeof src.updatedAt === "string") meta.updatedAt = src.updatedAt;
  return meta;
}

function isValidMediaId(id) {
  return typeof id === "string" && /^[A-Za-z0-9_-]{1,72}\.[A-Za-z0-9]{1,5}$/.test(id) && !id.includes("..");
}

function contentTypeFromId(id) {
  const ext = id.split(".").pop().toLowerCase();
  return EXT_MIME[ext] || "application/octet-stream";
}

// ---------------------------------------------------------------
// 핸들러
// ---------------------------------------------------------------
async function handleMetaGet() {
  const raw = await appStore().get(META_KEY);
  if (!raw) {
    return json({ ok: true, initialized: false, data: DEFAULT_META, updatedAt: null });
  }
  try {
    const parsed = JSON.parse(raw);
    const meta = normalizeMeta(parsed);
    return json({ ok: true, initialized: true, data: meta, updatedAt: meta.updatedAt || null });
  } catch {
    return json({ ok: true, initialized: false, data: DEFAULT_META, updatedAt: null });
  }
}

async function handleMediaGet(mediaId) {
  if (!isValidMediaId(mediaId)) {
    return json({ ok: false, error: "잘못된 미디어 ID입니다" }, 400);
  }
  const entry = await appStore().getWithMetadata(MEDIA_PREFIX + mediaId, { type: "arrayBuffer" });
  if (!entry || !entry.data) {
    return json({ ok: false, error: "미디어를 찾을 수 없습니다" }, 404);
  }
  const metaType = entry.metadata && typeof entry.metadata.contentType === "string" ? entry.metadata.contentType.trim().toLowerCase() : "";
  const contentType = /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(metaType) ? metaType : contentTypeFromId(mediaId);
  return new Response(entry.data, {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Cache-Control": "public, max-age=31536000, immutable",
      "Content-Disposition": "inline",
      "X-Content-Type-Options": "nosniff",
      "Access-Control-Allow-Origin": "*",
    },
  });
}

async function handleSaveMeta(body) {
  const store = appStore();
  let next;

  if (isObj(body.data)) {
    next = normalizeMeta(body.data);
  } else if (typeof body.section === "string" && body.section in LIST_NORMALIZERS) {
    const currentRaw = await store.get(META_KEY);
    let current = clone(DEFAULT_META);
    if (currentRaw) {
      try {
        current = normalizeMeta(JSON.parse(currentRaw));
      } catch {
        current = clone(DEFAULT_META);
      }
    }
    const list = Array.isArray(body.value) ? body.value : [];
    current[body.section] = list.filter(isObj).slice(0, 1000).map(LIST_NORMALIZERS[body.section]);
    next = current;
  } else if (body.section === "verse") {
    const currentRaw = await store.get(META_KEY);
    let current = clone(DEFAULT_META);
    if (currentRaw) {
      try {
        current = normalizeMeta(JSON.parse(currentRaw));
      } catch {
        current = clone(DEFAULT_META);
      }
    }
    current.verse = normVerse(body.value);
    next = current;
  } else {
    return json({ ok: false, error: "저장할 데이터가 없습니다" }, 400);
  }

  next.updatedAt = new Date().toISOString();
  await store.setJSON(META_KEY, next);
  return json({ ok: true, data: next, updatedAt: next.updatedAt });
}

async function handleUploadMedia(body) {
  const raw = typeof body.dataUrl === "string" ? body.dataUrl : (typeof body.data === "string" ? body.data : "");
  if (!raw) {
    return json({ ok: false, error: "업로드할 이미지 데이터가 없습니다" }, 400);
  }

  let mime = typeof body.contentType === "string" ? body.contentType.toLowerCase() : "";
  let base64 = raw;
  const match = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,(.+)$/i.exec(raw);
  if (match) {
    if (!mime) mime = match[1].toLowerCase();
    base64 = match[2];
  } else if (!mime) {
    mime = "image/jpeg";
  }
  if (mime === "image/jpg") mime = "image/jpeg";

  const ext = MIME_EXT[mime];
  if (!ext) {
    return json({ ok: false, error: "지원하지 않는 파일 형식입니다 (JPEG/PNG/WEBP/GIF/PDF)" }, 415);
  }

  base64 = base64.replace(/\s+/g, "");
  const buffer = Buffer.from(base64, "base64");
  if (!buffer || buffer.length === 0) {
    return json({ ok: false, error: "이미지 데이터가 비어 있습니다" }, 400);
  }
  if (buffer.length > MAX_MEDIA_BYTES) {
    return json({ ok: false, error: "파일이 너무 큽니다 (최대 5MB)" }, 413);
  }

  // Buffer를 그대로 보내지 않고 ArrayBuffer로 잘라서 저장한다 (@netlify/blobs 입력 형식)
  const bytes = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
  const id = `m-${Date.now().toString(36)}-${randomUUID().slice(0, 8)}.${ext}`;
  await appStore().set(MEDIA_PREFIX + id, bytes, {
    metadata: { contentType: mime, size: buffer.length, uploadedAt: new Date().toISOString() },
  });

  return json({
    ok: true,
    id,
    url: `/.netlify/functions/app-api?media=${encodeURIComponent(id)}`,
    contentType: mime,
    size: buffer.length,
  });
}

async function handleDeleteMedia(body) {
  const id = typeof body.id === "string" ? body.id : "";
  if (!isValidMediaId(id)) {
    return json({ ok: false, error: "잘못된 미디어 ID입니다" }, 400);
  }
  await appStore().delete(MEDIA_PREFIX + id);
  return json({ ok: true, deleted: id });
}

async function handleYoutubeInfo(body) {
  const url = text(body.url, 800).trim();
  if (!/^https?:\/\//i.test(url)) {
    return json({ ok: false, error: "올바른 링크가 아닙니다" }, 400);
  }
  try {
    const endpoint = `https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`;
    const res = await fetch(endpoint, {
      headers: { "User-Agent": "OWJC-APP/1.0" },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) {
      return json({ ok: false, error: "영상 정보를 가져오지 못했습니다" }, 502);
    }
    const info = await res.json();
    return json({
      ok: true,
      title: text(info.title, 240),
      author: text(info.author_name, 120),
    });
  } catch {
    return json({ ok: false, error: "영상 정보를 가져오지 못했습니다" }, 502);
  }
}

export default async (req) => {
  try {
    if (req.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: jsonHeaders });
    }

    const url = new URL(req.url);

    if (req.method === "GET") {
      const mediaId = url.searchParams.get("media");
      if (mediaId !== null) return await handleMediaGet(mediaId);
      return await handleMetaGet();
    }

    if (req.method !== "POST") {
      return json({ ok: false, error: "허용되지 않은 메서드입니다" }, 405);
    }

    let body = {};
    try {
      body = await req.json();
    } catch {
      return json({ ok: false, error: "JSON 본문이 필요합니다" }, 400);
    }
    if (!isObj(body)) {
      return json({ ok: false, error: "JSON 본문이 필요합니다" }, 400);
    }

    const action = typeof body.action === "string" ? body.action : "";

    if (action === "login") {
      if (!isAuthorized(body)) {
        return json({ ok: false, error: "비밀번호가 올바르지 않습니다" }, 401);
      }
      return json({ ok: true, token: sessionToken() });
    }

    if (!isAuthorized(body)) {
      return json({ ok: false, error: "관리자 인증이 필요합니다" }, 401);
    }

    if (action === "verify") {
      return json({ ok: true });
    }
    if (action === "save_meta") {
      return await handleSaveMeta(body);
    }
    if (action === "upload_media") {
      return await handleUploadMedia(body);
    }
    if (action === "delete_media") {
      return await handleDeleteMedia(body);
    }
    if (action === "reset_meta") {
      await appStore().delete(META_KEY);
      return json({ ok: true, data: DEFAULT_META });
    }
    if (action === "youtube_info") {
      return await handleYoutubeInfo(body);
    }

    return json({ ok: false, error: "알 수 없는 작업입니다" }, 400);
  } catch (err) {
    console.error("[app-api] error:", err);
    return json({ ok: false, error: "서버 처리 중 오류가 발생했습니다" }, 500);
  }
};
