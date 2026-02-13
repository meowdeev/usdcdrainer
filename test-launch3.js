const puppeteer = require("puppeteer-extra");
const StealthPlugin = require("puppeteer-extra-plugin-stealth");
puppeteer.use(StealthPlugin());
const path = require("path");
const fs = require("fs");

const BUSTER_DIR = path.join(__dirname, "buster-extension");
const PROFILE_DIR = path.join(__dirname, "chrome-profile");

function clean() {
  for (const f of ["SingletonLock", "SingletonSocket", "SingletonCookie"]) {
    try { fs.unlinkSync(path.join(PROFILE_DIR, f)); } catch {}
  }
}

async function test(label, extraArgs) {
  clean();
  const base = [
    "--no-sandbox", "--disable-setuid-sandbox",
    "--disable-blink-features=AutomationControlled",
    "--window-size=1280,900",
    "--disable-extensions-except=" + BUSTER_DIR,
    "--load-extension=" + BUSTER_DIR,
  ];
  try {
    const b = await puppeteer.launch({
      headless: false,
      defaultViewport: { width: 1280, height: 900 },
      userDataDir: PROFILE_DIR,
      args: [...base, ...extraArgs],
    });
    await b.close();
    clean();
    console.log("OK:", label);
  } catch(e) {
    clean();
    console.log("CRASH:", label);
  }
}

(async () => {
  // Second half flags, test each alone first:
  await test("bg-occluded alone", ["--disable-backgrounding-occluded-windows"]);
  await test("bg-renderer alone", ["--disable-renderer-backgrounding"]);
  await test("fake-ui-media alone", ["--use-fake-ui-for-media-stream"]);
  await test("fake-device-media alone", ["--use-fake-device-for-media-stream"]);
  await test("autoplay alone", ["--autoplay-policy=no-user-gesture-required"]);
  await test("auto-accept alone", ["--auto-accept-camera-and-microphone-capture"]);

  // Now combos
  await test("all media flags", [
    "--use-fake-ui-for-media-stream",
    "--use-fake-device-for-media-stream",
    "--autoplay-policy=no-user-gesture-required",
    "--auto-accept-camera-and-microphone-capture",
  ]);
  await test("bg + media", [
    "--disable-backgrounding-occluded-windows",
    "--disable-renderer-backgrounding",
    "--use-fake-ui-for-media-stream",
    "--use-fake-device-for-media-stream",
    "--autoplay-policy=no-user-gesture-required",
    "--auto-accept-camera-and-microphone-capture",
  ]);
  await test("all second-half + first-half features", [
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
  ]);
  process.exit(0);
})();
