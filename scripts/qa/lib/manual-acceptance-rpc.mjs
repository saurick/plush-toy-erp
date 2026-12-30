export function rpcURL(backendURL, domain) {
  return new URL(`/rpc/${domain}`, `${backendURL}/`).toString();
}

export async function callManualSource({
  backendURL,
  domain,
  method,
  params = {},
  token,
  fetchImpl = fetch,
}, CliError, idPrefix, requestParams) {
  const response = await fetchImpl(rpcURL(backendURL, domain), {
    method: "POST",
    redirect: "error",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: `${idPrefix}-${domain}-${method}-${Date.now()}`,
      method,
      params: requestParams(domain, method, params),
    }),
  });
  return readAcceptanceRpc(response, domain, method, CliError);
}

export async function readAcceptanceRpc(response, domain, method, CliError) {
  if (response.redirected === true) {
    throw new CliError(`${domain}.${method} refused a redirected response`);
  }
  if (!response.ok)
    throw new CliError(`${domain}.${method} HTTP ${response.status}`);
  const json = await response.json();
  if (json?.result?.code !== 0) {
    throw new CliError(
      `${domain}.${method} code=${json?.result?.code} message=${json?.result?.message}`,
    );
  }
  return json.result.data || {};
}
