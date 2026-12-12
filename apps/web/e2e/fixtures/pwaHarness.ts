import { createServer, type Server } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import type { BrowserContext } from "@playwright/test";

// 서비스 워커가 켜진 프로덕션 빌드를 loopback 한 곳에서만 서빙하는 하네스다.
// 외부 요청은 모두 차단하고 API는 합성 응답으로 대체한다.
// 업데이트 알림 시험을 위해 sw.js 응답 끝에 개정 번호 주석을 붙여 "새 워커"를 만들 수 있다.

export const SHARE_TOKEN = "synthetic-pwa-notice";
export const SYNTHETIC_TRIP_TITLE = "PWA 알림 합성 여행";
const API_ORIGIN = process.env.PWA_NOTICE_API_ORIGIN ?? "http://localhost:8080";

const MIME: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
};

export type PwaHarness = {
  origin: string;
  /** 0이 아니면 sw.js 끝에 주석을 붙여 브라우저가 "업데이트된 워커"로 인식하게 한다. */
  setWorkerRevision(revision: number): void;
  /** true이면 sw.js가 500으로 응답해 서비스 워커 등록이 실패한다(등록 오류 시험용). */
  setWorkerFailure(failing: boolean): void;
  close(): Promise<void>;
};

export async function startPwaHarness(): Promise<PwaHarness> {
  const dist = resolve(process.env.PWA_NOTICE_DIST ?? "dist");
  let revision = 0;
  let workerFailing = false;

  const server: Server = createServer(async (request, response) => {
    try {
      const path = new URL(request.url ?? "/", "http://localhost").pathname;
      const file = extname(path) ? resolve(dist, `.${path}`) : resolve(dist, "index.html");
      if (!file.startsWith(dist + sep)) throw new Error("path");
      if (path === "/sw.js" && workerFailing) {
        response.writeHead(500, { "Cache-Control": "no-store" }).end();
        return;
      }
      let body = await readFile(file);
      if (path === "/sw.js" && revision > 0) {
        body = Buffer.concat([body, Buffer.from(`\n// synthetic worker revision ${revision}\n`)]);
      }
      response.writeHead(200, {
        "Content-Type": MIME[extname(file)] ?? "application/octet-stream",
        "Cache-Control": "no-store",
      });
      response.end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise<void>((done, fail) => server.once("error", fail).listen(0, "localhost", done));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("harness server has no port");

  return {
    origin: `http://localhost:${address.port}`,
    setWorkerRevision(next) {
      revision = next;
    },
    setWorkerFailure(failing) {
      workerFailing = failing;
    },
    close: () => new Promise<void>((done) => server.close(() => done())),
  };
}

const publicTrip = {
  trip: {
    id: "fixture-trip",
    title: SYNTHETIC_TRIP_TITLE,
    startDate: "2026-12-10",
    endDate: "2026-12-11",
    travelers: [],
    destinationCountry: "JP",
  },
  schedules: [
    { id: "fixture-visit", placeId: "fixture-place", date: "2026-12-10", time: "14:00", type: "sightseeing", title: "합성 일정" },
  ],
  places: [{ id: "fixture-place", name: "합성 장소", category: "cafe", address: "합성 주소" }],
  flights: [],
  routes: [],
  checklist: [],
};

function corsHeaders(origin: string, requested?: string) {
  // 앱이 credentials: "include"로 호출하므로 와일드카드 대신 출처를 그대로 돌려줘야 한다.
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-credentials": "true",
    "access-control-allow-headers": requested ?? "authorization,content-type",
    "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
  };
}

/**
 * 컨텍스트의 모든 요청을 loopback 하네스와 합성 API로 제한한다.
 * 하네스 밖으로 나가는 요청은 abort하고 건수를 돌려준다.
 */
export async function isolateContext(
  context: BrowserContext,
  harness: PwaHarness,
  options: { signedIn?: boolean } = {},
) {
  const blocked: string[] = [];
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin === harness.origin) return route.continue();
    if (url.origin !== new URL(API_ORIGIN).origin) {
      blocked.push(url.origin);
      return route.abort();
    }
    const headers = route.request().headers();
    if (route.request().method() === "OPTIONS") {
      return route.fulfill({ status: 204, headers: corsHeaders(harness.origin, headers["access-control-request-headers"]) });
    }

    let status = 401;
    let body: unknown = { message: "fixture unauthorized" };
    if (url.pathname === `/api/share/${SHARE_TOKEN}`) {
      status = 200;
      body = publicTrip;
    } else if (options.signedIn && url.pathname === "/api/auth/me") {
      status = 200;
      body = { user: { id: "synthetic-user", email: "synthetic@example.test" } };
    } else if (options.signedIn && url.pathname === "/api/trips/fixture-missing") {
      status = 404;
      body = { message: "fixture missing" };
    } else if (options.signedIn && url.pathname === "/api/trips" && route.request().method() === "GET") {
      status = 200;
      body = [];
    }
    return route.fulfill({
      status,
      headers: { ...corsHeaders(harness.origin), "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  });
  return { blocked };
}
