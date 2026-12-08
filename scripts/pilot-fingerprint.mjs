import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";

const rootFiles = [
  ".dockerignore", ".env.example", ".gitignore", "Dockerfile", "compose.yaml", "next.config.ts",
  "package-lock.json", "package.json", "postcss.config.mjs", "prisma.config.ts", "tsconfig.json",
];
function filesUnder(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = directory + "/" + entry.name;
    if (entry.isDirectory()) return path === "src/generated" ? [] : filesUnder(path);
    return entry.isFile() && path !== "deploy/app.env" && !entry.name.startsWith(".") && !/\.pyc$/.test(path) ? [path] : [];
  });
}
const hash = createHash("sha256");
const paths = [...rootFiles, ...["src", "public", "prisma", "scripts", "tests", "deploy"].flatMap(filesUnder)].sort();
for (const path of paths) {
  hash.update(path + "\0");
  hash.update(createHash("sha256").update(readFileSync(path)).digest());
}
console.log("SHA-256 " + hash.digest("hex") + " (" + paths.length + " files)");
