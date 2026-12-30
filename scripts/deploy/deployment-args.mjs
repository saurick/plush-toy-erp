function optionKey(token) {
  return token.slice(2).replace(/-([a-z])/gu, (_, letter) => letter.toUpperCase());
}

export function parseDeploymentArgs(argv, required, optional = []) {
  const allowed = new Set([...required, ...optional]);
  const options = { json: false, help: false };
  for (const token of required) options[optionKey(token)] = "";
  for (const token of optional) options[optionKey(token)] = null;
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === "--json") {
      options.json = true;
    } else if (token === "--help" || token === "-h") {
      options.help = true;
    } else if (allowed.has(token)) {
      const value = argv[++index];
      if (!value || value.startsWith("--")) throw new Error(`${token} requires a value`);
      options[optionKey(token)] = value;
    } else {
      throw new Error(`unsupported argument: ${token}`);
    }
  }
  if (!options.help && required.some((token) => !options[optionKey(token)])) {
    throw new Error(required.slice(0, -1).join(", ") + " and " + required.at(-1) + " are required");
  }
  return options;
}
