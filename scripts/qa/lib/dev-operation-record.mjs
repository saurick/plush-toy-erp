export function assertExactKeys(value, expected, field) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.getPrototypeOf(value) !== Object.prototype
  ) {
    throw new Error(`${field} must be a plain object`);
  }
  const actual = Object.keys(value).sort();
  const wanted = [...expected].sort();
  if (
    actual.length !== wanted.length ||
    actual.some((key, index) => key !== wanted[index])
  ) {
    throw new Error(`${field} contains unsupported fields`);
  }
  return value;
}

export function assertSafeText(value, field, { allowEmpty = false, max = 500 } = {}) {
  if (
    typeof value !== "string" ||
    (!allowEmpty && value.length < 1) ||
    value.length > max ||
    /[\u0000-\u001f\u007f]/u.test(value) ||
    /(?:password|secret|token|authorization|cookie|dsn)/iu.test(value) ||
    /(?:^|[\s"'=])(?:[A-Za-z]:[\\/]|\\\\|\/(?:Users|home|private|var|tmp)\/)/u.test(
      value,
    ) ||
    /(?:^|[\s"'=])[a-z][a-z0-9+.-]*:\/\//iu.test(value)
  ) {
    throw new Error(`${field} contains unsafe content`);
  }
  return value;
}

export function validateRepository(repository, label, commitPattern = /^[0-9a-f]{40,64}$/u) {
  assertExactKeys(
    repository,
    ["commit", "dirty", "fingerprint"],
    `${label} repository`,
  );
  if (
    !commitPattern.test(repository.commit) ||
    typeof repository.dirty !== "boolean" ||
    !/^[0-9a-f]{64}$/u.test(repository.fingerprint)
  ) {
    throw new Error(`${label} repository is invalid`);
  }
  return repository;
}
