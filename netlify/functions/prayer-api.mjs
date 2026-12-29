import { getStore } from "@netlify/blobs";
import { createHash, createHmac, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";

// 오직예수로교회 2027 새해 기도제목(/prayer2027/) 전용 서버 저장소 API
// - 개인 기도제목(prayers)은 관리자(목사님) 토큰이 있을 때만 반환한다.
// - 공동체 중보기도(community_prayers)는 공개 목록이며 '아멘' 카운트만 공개로 올릴 수 있다.
// - 기존 홈페이지 cms.mjs(owjc-cms), 앱 app-api.mjs(onewayjesus-app)와 분리된 저장소를 쓴다.

const STORE_NAME = "onewayjesus-prayer2027";
const PRAYERS_KEY = "prayers";
const COMMUNITY_KEY = "community_prayers";

// 비밀번호는 평문을 보관하지 않는다. scrypt(salt, 64바이트) 해시와 16바이트 salt만 둔다.
// Netlify 환경변수 PRAYER_ADMIN_PASSWORD가 설정돼 있으면 그 값도 함께 허용한다.
const PASS_SALT = "129df557d2ea4946dca830441c37c88e";
const PASS_HASH = "999759c5aa2ba142f2a1fff8ea0fea255f9173121eebfe43a087613e936a35a9fab2886918c4d8dd748e688c78e799a70ecdabdc08ca6709153b4560ba193a57";

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000; // 12시간

const NAME_MAX = 40;
const PHONE_MAX = 30;
const PRAYER_FIELD_MAX = 600;
const COMMUNITY_TITLE_MAX = 120;
const COMMUNITY_CONTENT_MAX = 2000;
const COMMUNITY_CATEGORIES = ["교회/예배", "선교/전도", "다음세대", "나라/민족", "중보/기타"];

const jsonHeaders = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

// 요청(invocation)마다 새 Blobs 클라이언트를 만든다 — 모듈 최상위에 캐시하면
// NETLIFY_BLOBS_CONTEXT(짧은 수명 토큰)가 만료돼 "Token expired"(502)가 난다.
function prayerStore() {
  return getStore({ name: STORE_NAME, consistency: "strong" });
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: jsonHeaders });
}

function isObj(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function safeEqual(a, b) {
  const left = Buffer.isBuffer(a) ? a : Buffer.from(String(a), "utf8");
  const right = Buffer.isBuffer(b) ? b : Buffer.from(String(b), "utf8");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

function sha256(value) {
  return createHash("sha256").update(String(value), "utf8").digest();
}

// 비밀번호 검증: scrypt 해시(상수) + 필요 시 환경변수 PRAYER_ADMIN_PASSWORD
function verifyPassword(password) {
  if (typeof password !== "string" || password.length === 0 || password.length > 256) return false;
  const expected = Buffer.from(PASS_HASH, "hex");
  const salt = Buffer.from(PASS_SALT, "hex");
  const derived = scryptSync(password, salt, expected.length);
  let ok = safeEqual(derived, expected);
  const envPassword = process.env.PRAYER_ADMIN_PASSWORD;
  if (typeof envPassword === "string" && envPassword.length > 0) {
    ok = safeEqual(sha256(password), sha256(envPassword)) || ok;
  }
  return ok;
}

// 세션 토큰: HMAC 서명 토큰(무상태) — 페이로드(만료시각+난수) + 서명, 유효기간 12시간
function sessionSecret() {
  const envPassword = process.env.PRAYER_ADMIN_PASSWORD;
  const material = "owjc-prayer2027-session:" + PASS_HASH + (envPassword ? ":" + envPassword : "");
  return createHash("sha256").update(material, "utf8").digest();
}

function signToken() {
  const payload = Buffer.from(
    JSON.stringify({ exp: Date.now() + TOKEN_TTL_MS, n: randomBytes(12).toString("hex") }),
    "utf8"
  ).toString("base64url");
  const sig = createHmac("sha256", sessionSecret()).update(payload).digest("base64url");
  return payload + "." + sig;
}

function verifyToken(token) {
  if (typeof token !== "string" || token.length === 0 || token.length > 512) return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  if (!payload || !sig) return false;
  const expected = createHmac("sha256", sessionSecret()).update(payload).digest("base64url");
  if (!safeEqual(sig, expected)) return false;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return isObj(data) && typeof data.exp === "number" && data.exp > Date.now();
  } catch {
    return false;
  }
}

function bearerToken(req) {
  const header = req.headers.get("authorization") || "";
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : "";
}

function isAuthorized(req) {
  return verifyToken(bearerToken(req));
}

function unauthorized() {
  return json({ ok: false, error: "관리자 인증이 필요합니다." }, 401);
}

// ---------------------------------------------------------------
// 저장소 읽기/쓰기
// ---------------------------------------------------------------
async function readList(store, key) {
  const raw = await store.get(key);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isObj) : [];
  } catch {
    return [];
  }
}

function str(value, max) {
  return typeof value === "string" ? value.slice(0, max) : "";
}

function normPersonal(item) {
  const createdAt = Number(item.createdAt);
  return {
    id: str(item.id, 80),
    name: str(item.name, NAME_MAX),
    phone: str(item.phone, PHONE_MAX),
    family: str(item.family, PRAYER_FIELD_MAX),
    health: str(item.health, PRAYER_FIELD_MAX),
    work: str(item.work, PRAYER_FIELD_MAX),
    church: str(item.church, PRAYER_FIELD_MAX),
    other: str(item.other, PRAYER_FIELD_MAX),
    prayed: item.prayed === true,
    createdAt: Number.isFinite(createdAt) ? createdAt : 0,
  };
}

function normCommunity(item) {
  const createdAt = Number(item.createdAt);
  const amenCount = Number(item.amenCount);
  return {
    id: str(item.id, 80),
    category: str(item.category, 40) || "중보/기타",
    title: str(item.title, COMMUNITY_TITLE_MAX),
    content: str(item.content, COMMUNITY_CONTENT_MAX),
    amenCount: Number.isFinite(amenCount) && amenCount > 0 ? Math.floor(amenCount) : 0,
    createdAt: Number.isFinite(createdAt) ? createdAt : 0,
  };
}

function newId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`;
}

function fieldValue(body, key, label, max, required, errors) {
  const raw = body[key];
  if (raw === undefined || raw === null) {
    if (required) errors.push(`${label} 항목을 입력해 주세요.`);
    return "";
  }
  if (typeof raw !== "string") {
    errors.push(`${label} 항목의 형식이 올바르지 않습니다.`);
    return "";
  }
  const value = raw.trim();
  if (required && !value) {
    errors.push(`${label} 항목을 입력해 주세요.`);
    return "";
  }
  if (value.length > max) {
    errors.push(`${label} 항목은 ${max}자 이내로 입력해 주세요.`);
    return "";
  }
  return value;
}

// ---------------------------------------------------------------
// 핸들러
// ---------------------------------------------------------------
async function handleSubmit(body) {
  const errors = [];
  const name = fieldValue(body, "name", "이름", NAME_MAX, true, errors);
  const phone = fieldValue(body, "phone", "연락처", PHONE_MAX, false, errors);
  const family = fieldValue(body, "family", "가정 및 가족", PRAYER_FIELD_MAX, false, errors);
  const health = fieldValue(body, "health", "건강 및 치유", PRAYER_FIELD_MAX, false, errors);
  const work = fieldValue(body, "work", "직장/학업/사업/진로", PRAYER_FIELD_MAX, false, errors);
  const church = fieldValue(body, "church", "교회 및 영적 성장", PRAYER_FIELD_MAX, false, errors);
  const other = fieldValue(body, "other", "개인 소원 및 기타", PRAYER_FIELD_MAX, false, errors);

  if (errors.length > 0) return json({ ok: false, error: errors[0] }, 400);
  if (!family && !health && !work && !church && !other) {
    return json({ ok: false, error: "기도제목을 최소 1개 이상 입력해 주세요." }, 400);
  }

  const store = prayerStore();
  const list = await readList(store, PRAYERS_KEY);
  const id = newId("p");
  list.push({
    id,
    name,
    phone,
    family,
    health,
    work,
    church,
    other,
    prayed: false,
    createdAt: Date.now(),
  });
  await store.setJSON(PRAYERS_KEY, list);

  // 공개 응답에는 기존 목록을 절대 싣지 않는다.
  return json({ ok: true, id });
}

async function handleCommunityGet() {
  const list = (await readList(prayerStore(), COMMUNITY_KEY)).map(normCommunity).filter((item) => item.id);
  list.sort((a, b) => b.createdAt - a.createdAt);
  return json({ ok: true, community: list });
}

async function handleAmen(body) {
  const id = typeof body.id === "string" ? body.id.trim() : "";
  if (!id) return json({ ok: false, error: "기도제목 ID가 필요합니다." }, 400);

  const store = prayerStore();
  const list = await readList(store, COMMUNITY_KEY);
  const item = list.find((entry) => entry.id === id);
  if (!item) return json({ ok: false, error: "공동체 기도제목을 찾을 수 없습니다." }, 404);

  const current = Number.isFinite(Number(item.amenCount)) ? Math.max(0, Math.floor(Number(item.amenCount))) : 0;
  const next = Math.min(current + 1, 999999);
  item.amenCount = next;
  await store.setJSON(COMMUNITY_KEY, list);
  return json({ ok: true, id, amenCount: next });
}

async function handleLogin(body) {
  const password = typeof body.password === "string" ? body.password : "";
  if (!verifyPassword(password)) {
    return json({ ok: false, error: "비밀번호가 올바르지 않습니다." }, 401);
  }
  return json({ ok: true, token: signToken() });
}

async function handlePrayersGet() {
  const list = (await readList(prayerStore(), PRAYERS_KEY)).map(normPersonal).filter((item) => item.id);
  list.sort((a, b) => b.createdAt - a.createdAt);
  return json({ ok: true, prayers: list });
}

async function handleTogglePrayed(body) {
  const id = typeof body.id === "string" ? body.id.trim() : "";
  if (!id) return json({ ok: false, error: "기도제목 ID가 필요합니다." }, 400);

  const store = prayerStore();
  const list = await readList(store, PRAYERS_KEY);
  const item = list.find((entry) => entry.id === id);
  if (!item) return json({ ok: false, error: "기도제목을 찾을 수 없습니다." }, 404);

  item.prayed = item.prayed !== true;
  await store.setJSON(PRAYERS_KEY, list);
  return json({ ok: true, id, prayed: item.prayed === true });
}

async function handleDelete(store, key, id, notFoundMessage) {
  const list = await readList(store, key);
  const index = list.findIndex((entry) => entry.id === id);
  if (index === -1) return json({ ok: false, error: notFoundMessage }, 404);
  list.splice(index, 1);
  await store.setJSON(key, list);
  return json({ ok: true, deleted: id });
}

async function handleDeletePrayer(body) {
  const id = typeof body.id === "string" ? body.id.trim() : "";
  if (!id) return json({ ok: false, error: "기도제목 ID가 필요합니다." }, 400);
  return await handleDelete(prayerStore(), PRAYERS_KEY, id, "기도제목을 찾을 수 없습니다.");
}

async function handleCreateCommunity(body) {
  const errors = [];
  const title = fieldValue(body, "title", "제목", COMMUNITY_TITLE_MAX, true, errors);
  const content = fieldValue(body, "content", "기도제목 내용", COMMUNITY_CONTENT_MAX, true, errors);
  if (errors.length > 0) return json({ ok: false, error: errors[0] }, 400);

  let category = typeof body.category === "string" ? body.category.trim() : "";
  if (!COMMUNITY_CATEGORIES.includes(category)) category = "중보/기타";

  const store = prayerStore();
  const list = await readList(store, COMMUNITY_KEY);
  const id = newId("c");
  list.push({
    id,
    category,
    title,
    content,
    amenCount: 0,
    createdAt: Date.now(),
  });
  await store.setJSON(COMMUNITY_KEY, list);
  return json({ ok: true, id });
}

async function handleDeleteCommunity(body) {
  const id = typeof body.id === "string" ? body.id.trim() : "";
  if (!id) return json({ ok: false, error: "기도제목 ID가 필요합니다." }, 400);
  return await handleDelete(prayerStore(), COMMUNITY_KEY, id, "공동체 기도제목을 찾을 수 없습니다.");
}

const ADMIN_ACTIONS = new Set([
  "toggle-prayed",
  "delete-prayer",
  "create-community",
  "delete-community",
]);

export default async (req) => {
  try {
    if (req.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "Cache-Control": "no-store",
          "Access-Control-Allow-Headers": "Content-Type, Authorization",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        },
      });
    }

    const url = new URL(req.url);

    if (req.method === "GET") {
      const action = (url.searchParams.get("action") || "").trim().toLowerCase();
      if (action === "community") return await handleCommunityGet();
      if (action === "prayers") {
        if (!isAuthorized(req)) return unauthorized();
        return await handlePrayersGet();
      }
      return json({ ok: false, error: "알 수 없는 요청입니다." }, 400);
    }

    if (req.method !== "POST") {
      return json({ ok: false, error: "허용되지 않은 메서드입니다." }, 405);
    }

    let body = {};
    try {
      body = await req.json();
    } catch {
      return json({ ok: false, error: "JSON 본문이 필요합니다." }, 400);
    }
    if (!isObj(body)) {
      return json({ ok: false, error: "JSON 본문이 필요합니다." }, 400);
    }

    const action = typeof body.action === "string" ? body.action.trim() : "";

    // 공개(성도용) 요청
    if (action === "submit") return await handleSubmit(body);
    if (action === "amen") return await handleAmen(body);
    if (action === "login") return await handleLogin(body);

    // 관리자(목사님) 전용 요청 — Authorization: Bearer <token> 필수
    if (ADMIN_ACTIONS.has(action)) {
      if (!isAuthorized(req)) return unauthorized();
      if (action === "toggle-prayed") return await handleTogglePrayed(body);
      if (action === "delete-prayer") return await handleDeletePrayer(body);
      if (action === "create-community") return await handleCreateCommunity(body);
      if (action === "delete-community") return await handleDeleteCommunity(body);
    }

    return json({ ok: false, error: "알 수 없는 작업입니다." }, 400);
  } catch (err) {
    console.error("[prayer-api] error:", err);
    return json({ ok: false, error: "서버 처리 중 오류가 발생했습니다." }, 500);
  }
};
