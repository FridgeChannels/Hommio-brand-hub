/** 店面脚本使用的主机。Manage API 的路径要以 Toki 发来的 reference 为准，可用 TOKI_API_URL 覆盖。 */
export const TOKI_API_ORIGIN = "https://api.buildwithtoki.com";

export type TokiConfig = { apiKey: string; apiUrl: string };

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export function tokiConfigFromEnv(env: NodeJS.ProcessEnv = process.env): TokiConfig | null {
  const apiKey = env.TOKI_API_KEY?.trim();
  if (!apiKey) return null;
  return {
    apiKey,
    apiUrl: (env.TOKI_API_URL?.trim() || TOKI_API_ORIGIN).replace(/\/$/, ""),
  };
}

export function tokiHeaders(apiKey: string): Record<string, string> {
  return {
    "X-Toki-Api-Key": apiKey,
    "Content-Type": "application/json",
    Accept: "application/json",
  };
}

/** 密钥一到就打到配置的地址。返回状态码和正文，用来确认地址和密钥是否被接受。 */
export async function probeToki(config: TokiConfig, fetchImpl: FetchLike = fetch) {
  const response = await fetchImpl(`${config.apiUrl}/graphql`, {
    method: "POST",
    headers: tokiHeaders(config.apiKey),
    body: JSON.stringify({ query: "{ __typename }" }),
  });
  const text = await response.text();
  return { status: response.status, ok: response.ok, body: text.slice(0, 500) };
}
