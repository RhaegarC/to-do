export function isOriginAllowed(origin: string, allowedOrigins: string[]): boolean {
  return allowedOrigins.some((pattern) => {
    if (!pattern.includes("*")) {
      return pattern === origin;
    }

    const match = /^(https?):\/\/\*\.([^/]+)$/.exec(pattern);

    if (!match) {
      return false;
    }

    try {
      const url = new URL(origin);

      return url.protocol === `${match[1]}:` && url.hostname.endsWith(`.${match[2]}`);
    } catch {
      return false;
    }
  });
}
