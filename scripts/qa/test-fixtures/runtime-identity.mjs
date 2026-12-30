export function runtimeIdentityResponse() {
  return {
    ok: true,
    status: 200,
    redirected: false,
    headers: {
      get: (name) =>
        name === "X-ERP-Runtime-Identity-Proof" ? "matched-v1" : null,
    },
    async text() {
      return "runtime identity matched";
    },
  };
}
