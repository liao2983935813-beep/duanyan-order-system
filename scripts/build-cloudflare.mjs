import { mkdir, copyFile } from "node:fs/promises";

await mkdir("dist", { recursive: true });
await Promise.all([
  copyFile("index.html", "dist/index.html"),
  copyFile("admin.html", "dist/admin.html")
]);
console.log("Built DUANYAN catalogue and admin page into dist/");
