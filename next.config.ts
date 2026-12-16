import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import type { NextConfig } from "next";

// Next's JS filenames can stay unchanged when only a public map asset changes.
const revision = createHash("sha256");
for (const file of readdirSync("public/network", {recursive: true}).sort()) {
  if (!statSync("public/network/" + file).isFile()) continue;
  revision.update(file).update(readFileSync("public/network/" + file));
}
const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_NETWORK_REVISION: revision.digest("hex") },
};

export default nextConfig;
