const puppeteer = require("puppeteer-extra");
const StealthPlugin = require("puppeteer-extra-plugin-stealth");
puppeteer.use(StealthPlugin());
const path = require("path");
const fs = require("fs");

const BUSTER_DIR = path.join(__dirname, "buster-extension");
const PROFILE_DIR = path.join(__dirname, "chrome-profile");

for (const f of ["SingletonLock", "SingletonSocket", "SingletonCookie"]) {
  try { fs.unlinkSync(path.join(PROFILE_DIR, f)); } catch {}
}

async function test(label, args) {
  for (const f of ["SingletonLock", "SingletonSocket", "SingletonCookie"]) {
    try { fs.unlinkSync(path.join(PROFILE_DIR, f)); } catch {}
  }
  try {
    const b = await puppeteer.launch({
      headless: false,
      defaultViewport: { width: 1280, height: 900 },
      userDataDir: PROFILE_DIR,
      args,
    });
    await b.close();
    console.log("OK:", label);
    return true;
  } catch(e) {
    console.log("CRASH:", label, "-", e.message.substring(0, 80));
    return false;
  }
}

(async () => {
  const base = [
    "--no-sandbox", "--disable-setuid-sandbox",
    "--disable-blink-features=AutomationControlled",
    "--window-size=1280,900",
    "--disable-extensions-except=" + BUSTER_DIR,
    "--load-extension=" + BUSTER_DIR,
  ];

  // Test all together
  const all = [
    ...base,
    "--disable-features=IsolateOrigins,site-per-process",
    "--disable-site-isolation-trials",
    "--disable-infobars", "--disable-dev-shm-usage",
    "--lang=en-US,en",
    "--disable-background-timer-throttling",
    "--disable-backgrounding-occluded-windows",
    "--disable-renderer-backgrounding",
    "--use-fake-ui-for-media-stream",
    "--use-fake-device-for-media-stream",
    "--autoplay-policy=no-user-gesture-required",
    "--auto-accept-camera-and-microphone-capture",
  ];
  if (!await test("ALL flags", all)) {
    // Binary search: first half vs second half of extra flags
    const extras = [
      "--disable-features=IsolateOrigins,site-per-process",
      "--disable-site-isolation-trials",
      "--disable-infobars", "--disable-dev-shm-usage",
      "--lang=en-US,en",
      "--disable-background-timer-throttling",
      "--disable-backgrounding-occluded-windows",
      "--disable-renderer-backgrounding",
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      "--autoplay-policy=no-user-gesture-required",
      "--auto-accept-camera-and-microphone-capture",
    ];
    const half = Math.floor(extras.length / 2);
    await test("first half", [...base, ...extras.slice(0, half)]);
    await test("second half", [...base, ...extras.slice(half)]);
  }
  process.exit(0);
})();
