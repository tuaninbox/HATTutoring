import { NextResponse } from "next/server";
import { isIP } from "node:net";

const API_INTERNAL_URL = process.env.API_INTERNAL_URL;
const MAX_REQUEST_BYTES = 1_048_576;
const FORWARDED_HEADERS = [
  "accept",
  "content-type",
  "idempotency-key",
  "origin",
  "x-csrf-token"
] as const;
const AUTH_COOKIES = new Set(["__Host-preauth", "__Host-session", "preauth", "session"]);

type RouteContext = { params: Promise<{ path: string[] }> };

function allowedCookieHeader(cookieHeader: string | null): string | undefined {
  if (!cookieHeader) return undefined;
  const cookies = cookieHeader.split(";").flatMap((part) => {
    const separator = part.indexOf("=");
    if (separator < 0) return [];
    const name = part.slice(0, separator).trim();
    return AUTH_COOKIES.has(name) ? [part.trim()] : [];
  });
  return cookies.length ? cookies.join("; ") : undefined;
}

async function proxy(request: Request, context: RouteContext): Promise<Response> {
  if (!API_INTERNAL_URL) {
    return NextResponse.json({ error: "API is not configured" }, { status: 503 });
  }
  const { path } = await context.params;
  if (path.some((part) => part === "." || part === ".." || !/^[a-zA-Z0-9._~-]+$/.test(part))) {
    return NextResponse.json({ error: "Invalid API path" }, { status: 400 });
  }

  const requestHeaders = new Headers();
  for (const name of FORWARDED_HEADERS) {
    const value = request.headers.get(name);
    if (value) requestHeaders.set(name, value);
  }
  const forwardedIp = request.headers.get("x-forwarded-for")?.trim();
  const configuredProxyToken = process.env.TRUSTED_PROXY_TOKEN;
  const trustedProxyRequest = Boolean(
    process.env.TRUSTED_PROXY_CONFIGURED === "true" &&
    configuredProxyToken &&
    configuredProxyToken !== "disabled" &&
    request.headers.get("x-trusted-proxy-token") === configuredProxyToken
  );
  if (trustedProxyRequest && forwardedIp && isIP(forwardedIp)) {
    requestHeaders.set("x-forwarded-for", forwardedIp);
  }
  const cookie = allowedCookieHeader(request.headers.get("cookie"));
  if (cookie) requestHeaders.set("cookie", cookie);

  let body: ArrayBuffer | undefined;
  if (request.method !== "GET" && request.method !== "HEAD") {
    const contentLength = Number(request.headers.get("content-length") ?? 0);
    if (contentLength > MAX_REQUEST_BYTES) {
      return NextResponse.json({ error: "Request body is too large" }, { status: 413 });
    }
    body = await request.arrayBuffer();
    if (body.byteLength > MAX_REQUEST_BYTES) {
      return NextResponse.json({ error: "Request body is too large" }, { status: 413 });
    }
  }

  const target = new URL(`/api/${path.map(encodeURIComponent).join("/")}`, API_INTERNAL_URL);
  target.search = new URL(request.url).search;
  const isLogout = request.method === "POST" && path.join("/") === "v1/auth/logout";
  let upstream: Response;
  try {
    upstream = await fetch(target, {
      method: request.method,
      headers: requestHeaders,
      body,
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(20_000)
    });
  } catch {
    if (!isLogout) throw new Error("API request failed");
    const response = NextResponse.json({ error: "Logout request failed" }, { status: 503 });
    response.headers.append("set-cookie", "__Host-session=; Max-Age=0; Path=/; Secure; HttpOnly; SameSite=Lax");
    response.headers.append("set-cookie", "session=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax");
    return response;
  }

  const responseHeaders = new Headers({ "Cache-Control": "no-store" });
  for (const name of ["content-type", "x-request-id", "location"]) {
    const value = upstream.headers.get(name);
    if (value) responseHeaders.set(name, value);
  }
  for (const value of upstream.headers.getSetCookie()) {
    responseHeaders.append("set-cookie", value);
  }
  if (isLogout) {
    responseHeaders.append(
      "set-cookie",
      "__Host-session=; Max-Age=0; Path=/; Secure; HttpOnly; SameSite=Lax"
    );
    responseHeaders.append(
      "set-cookie",
      "session=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax"
    );
  }

  const responseBody = upstream.status === 204 ? null : upstream.body;
  return new Response(responseBody, {
    status: upstream.status,
    headers: responseHeaders
  });
}

export const GET = proxy;
export const POST = proxy;
export const PATCH = proxy;
export const PUT = proxy;
export const DELETE = proxy;
