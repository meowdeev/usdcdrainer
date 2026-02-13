// Run this once first: node setup.js
// Downloads the Buster CAPTCHA Solver extension from Chrome Web Store

const https = require("https");
const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");

const EXT_ID = "mpbjkejclgfgadiemmefgebjfooflfhl"; // Buster CAPTCHA Solver
const CRX_URL = `https://clients2.google.com/service/update2/crx?response=redirect&prodversion=131.0&acceptformat=crx2,crx3&x=id%3D${EXT_ID}%26uc`;
const CRX_PATH = path.join(__dirname, "buster.crx");
const EXT_DIR = path.join(__dirname, "buster-extension");

function download(url, dest) {
  return new Promise((resolve, reject) => {
    const follow = (u) => {
      const mod = u.startsWith("https") ? https : require("http");
      mod.get(u, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          return follow(res.headers.location);
        }
        if (res.statusCode !== 200) {
          return reject(new Error(`HTTP ${res.statusCode}`));
        }
        const file = fs.createWriteStream(dest);
        res.pipe(file);
        file.on("finish", () => { file.close(); resolve(); });
      }).on("error", reject);
    };
    follow(url);
  });
}

function extractCRX(crxPath, outDir) {
  // CRX3 format: magic(4) + version(4) + header_length(4) + header(N) + zip
  const buf = fs.readFileSync(crxPath);
  const magic = buf.toString("utf8", 0, 4);

  let zipStart;
  if (magic === "Cr24") {
    const version = buf.readUInt32LE(4);
    if (version === 3) {
      const headerLen = buf.readUInt32LE(8);
      zipStart = 12 + headerLen;
    } else if (version === 2) {
      const pubKeyLen = buf.readUInt32LE(8);
      const sigLen = buf.readUInt32LE(12);
      zipStart = 16 + pubKeyLen + sigLen;
    }
  }

  if (!zipStart) {
    // Try to find PK zip header
    for (let i = 0; i < buf.length - 4; i++) {
      if (buf[i] === 0x50 && buf[i + 1] === 0x4b && buf[i + 2] === 0x03 && buf[i + 3] === 0x04) {
        zipStart = i;
        break;
      }
    }
  }

  if (!zipStart) throw new Error("Could not find ZIP data in CRX");

  const zipPath = crxPath + ".zip";
  fs.writeFileSync(zipPath, buf.slice(zipStart));

  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
  execSync(`unzip -o "${zipPath}" -d "${outDir}"`, { stdio: "pipe" });
  fs.unlinkSync(zipPath);
  console.log(`Extracted to ${outDir}`);
}

async function main() {
  console.log("Downloading Buster CAPTCHA Solver extension...");
  try {
    await download(CRX_URL, CRX_PATH);
    const size = fs.statSync(CRX_PATH).size;
    console.log(`Downloaded: ${(size / 1024).toFixed(1)} KB`);

    console.log("Extracting extension...");
    extractCRX(CRX_PATH, EXT_DIR);
    fs.unlinkSync(CRX_PATH);

    // Verify manifest exists
    const manifest = path.join(EXT_DIR, "manifest.json");
    if (fs.existsSync(manifest)) {
      const m = JSON.parse(fs.readFileSync(manifest, "utf8"));
      console.log(`\nBuster v${m.version} installed successfully!`);
      console.log("You can now run: node claim.js");
    } else {
      console.log("Warning: manifest.json not found in extracted extension");
    }
  } catch (e) {
    console.error("Download failed:", e.message);
    console.log("\nManual fallback: Install Buster from Chrome Web Store manually,");
    console.log("then the script will still work with stealth + ghost-cursor.");
  }
}

main();
