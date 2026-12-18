// Scope Playwright's Basic authentication to the preview server, never to third-party requests.
export function previewCredentials(
  port: number,
  password = process.env.STUDIO_PASSWORD,
) {
  if (!password) return undefined;
  if (password.length < 16)
    throw Error("STUDIO_PASSWORD must have at least 16 characters");
  return { origin: "http://127.0.0.1:" + port, username: "owner", password };
}
