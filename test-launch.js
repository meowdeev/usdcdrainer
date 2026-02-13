const puppeteer = require("puppeteer-extra");
const StealthPlugin = require("puppeteer-extra-plugin-stealth");
puppeteer.use(StealthPlugin());
const path = require("path");
const fs = require("fs");

const BUSTER_DIR = path.join(__dirname, "buster-extension");
const PROFILE_DIR = path.join(__dirname, "chrome-profile");

// Clean locks
for (const f of ["SingletonLock", "SingletonSocket", "SingletonCookie"]) {
  try { fs.unlinkSync(path.join(PROFILE_DIR, f)); } catch {}
}

async function testFlags(label, extraArgs) {
  try {
    const args = [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-blink-features=AutomationControlled",
      "--window-size=1280,900",
      "--disable-extensions-except=" + BUSTER_DIR,
      "--load-extension=" + BUSTER_DIR,
      ...extraArgs,
    ];
    const b = await puppeteer.launch({
      headless: false,
      defaultViewport: { width: 1280, height: 900 },
      userDataDir: PROFILE_DIR,
      args,
    });
    const p = await b.newPage();
    await p.goto("https://example.com", { timeout: 10000 });
    console.log(`✅ ${label}`);
    await b.close();
    // Clean locks after close
    for (const f of ["SingletonLock", "SingletonSocket", "SingletonCookie"]) {
      try { fs.unlinkSync(path.join(PROFILE_DIR, f)); } catch {}
    }
    return true;
  } catch (e) {
    console.log(`❌ ${label}: ${e.message.split("\n")[0]}`);
    for (const f of ["SingletonLock", "SingletonSocket", "SingletonCookie"]) {
      try { fs.unlinkSync(path.join(PROFILE_DIR, f)); } catch {}
    }
    return false;
  }
}

(async () => {
  // Test which flags cause the crash
  const flagSets = [
    ["base only", []],
    ["+ disable-background-timer-throttling", ["--disable-background-timer-throttling"]],
    ["+ disable-backgrounding-occluded-windows", ["--disable-backgrounding-occluded-windows"]],
    ["+ disable-renderer-backgrounding", ["--disable-renderer-backgrounding"]],
    ["+ use-fake-ui-for-media-stream", ["--use-fake-ui-for-media-stream"]],
    ["+ use-fake-device-for-media-stream", ["--use-fake-device-for-media-stream"]],
    ["+ autoplay-policy", ["--autoplay-policy=no-user-gesture-required"]],
    ["+ auto-accept-camera-and-microphone-capture", ["--auto-accept-camera-and-microphone-capture"]],
    ["+ disable-features", ["--disable-features=IsolateOrigins,site-per-process"]],
    ["+ disable-site-isolation-trials", ["--disable-site-isolation-trials"]],
    ["+ disable-infobars", ["--disable-infobars"]],
    ["+ disable-dev-shm-usage", ["--disable-dev-shm-usage"]],
    ["+ lang", ["--lang=en-US,en"]],
  ];

  for (const [label, flags] of flagSets) {
    await testFlags(label, flags);
    await new Promise(r => setTimeout(r, 1000));
  }
  console.log("\nDone testing flags.");
})();
