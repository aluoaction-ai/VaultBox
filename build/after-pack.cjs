const fs = require("node:fs/promises");
const path = require("node:path");

module.exports = async function afterPack({ appOutDir, packager }) {
  await fs.rm(path.join(appOutDir, "resources", "default_app.asar"), { force: true });
  const lines = [];
  async function walk(dir) {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const file = path.join(dir, entry.name);
      const relative = path.relative(appOutDir, file).split(path.sep).join("\\");
      if (
        /[\x00-\x1f"$*?:<>|!]/.test(relative) ||
        /^(data|runtime)(\\|$)/i.test(relative) ||
        /\.enc$/i.test(relative) ||
        entry.isSymbolicLink()
      ) {
        throw new Error("Unsafe package entry: " + relative);
      }
      if (entry.isDirectory()) {
        await walk(file);
        lines.push('RMDir "$INSTDIR\\' + relative + '"');
      } else if (entry.isFile()) {
        lines.push('Delete "$INSTDIR\\' + relative + '"');
      } else {
        throw new Error("Unsupported package entry: " + relative);
      }
    }
  }
  await walk(appOutDir);
  if (!lines.includes('Delete "$INSTDIR\\VaultBox.exe"')) {
    throw new Error("VaultBox.exe missing from Windows package");
  }
  await fs.writeFile(
    path.join(packager.info.buildResourcesDir, "installed-files.nsh"),
    "\uFEFF" + lines.join("\r\n") + "\r\n",
    "utf8"
  );
};
