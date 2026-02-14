const puppeteer = require("puppeteer-extra");
const StealthPlugin = require("puppeteer-extra-plugin-stealth");
const path = require("path");
const fs = require("fs");

// Configure stealth with all evasions enabled
const stealth = StealthPlugin();
stealth.enabledEvasions.delete("iframe.contentWindow");
puppeteer.use(stealth);

const WALLET = "0xE2b39f4cfFA5B17434e47Ab5F54b984155e4b7aD";
const FAUCET_URL = "https://faucet.circle.com/";
const COOLDOWN_MS = 20 * 60 * 1000;
const PROFILE_DIR = path.join(__dirname, "chrome-profile");
const BUSTER_DIR = path.join(__dirname, "buster-extension");
const SCREENSHOTS_DIR = path.join(__dirname, "screenshots");

const NETWORKS = [
  "Arc Testnet",
  "Ethereum Sepolia",
  "Algorand Testnet",
  "Aptos Testnet",
  "Arbitrum Sepolia",
  "Avalanche Fuji",
  "Base Sepolia",
  "Celo Sepolia",
  "Codex Sepolia",
  "Edge Testnet",
  "Hedera Testnet",
  "HyperEVM Testnet",
  "Ink Sepolia",
  "Linea Sepolia",
  "Monad Testnet",
  "Near Testnet",
  "Noble Testnet",
  "OP Sepolia",
  "Polkadot Westend",
  "Plume Testnet",
  "Polygon PoS Amoy",
  "Sei Testnet",
  "Solana Devnet",
  "Sonic Testnet",
  "Starknet Sepolia",
  "Sui Testnet",
  "Unichain Sepolia",
  "Worldchain Sepolia",
  "XDC Apothem",
  "Stellar Testnet",
  "XRP Ledger Testnet",
  "ZKsync Sepolia",
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ts = () => new Date().toLocaleTimeString();
const rand = (min, max) => Math.random() * (max - min) + min;

async function humanScroll(page) {
  const scrolls = Math.floor(rand(2, 5));
  for (let i = 0; i < scrolls; i++) {
    const dist = Math.floor(rand(50, 300));
    const dir = Math.random() > 0.3 ? dist : -dist;
    await page.evaluate((d) => window.scrollBy({ top: d, behavior: "smooth" }), dir);
    await sleep(rand(300, 900));
  }
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
  await sleep(rand(200, 500));
}

async function humanMouseMove(page) {
  const moves = Math.floor(rand(5, 12));
  for (let i = 0; i < moves; i++) {
    const x = rand(80, 1100);
    const y = rand(60, 750);
    await page.mouse.move(x, y);
    await sleep(rand(100, 600));
    if (Math.random() < 0.25) {
      await sleep(rand(800, 2000));
    }
  }
}

async function dismissCookies(page) {
  try {
    const btn = await page.$("#onetrust-accept-btn-handler");
    if (btn) { await btn.click(); await sleep(500); }
  } catch {}
}

function findAllAnchorFrames(page) {
  try {
    return page.frames().filter((f) => {
      try {
        const u = f.url();
        return u.includes("recaptcha/api2/anchor") || u.includes("recaptcha/enterprise/anchor");
      } catch { return false; }
    });
  } catch { return []; }
}

function findChallengeFrame(page) {
  try {
    return page.frames().find((f) => {
      try {
        const u = f.url();
        return u.includes("recaptcha/api2/bframe") || u.includes("recaptcha/enterprise/bframe");
      } catch { return false; }
    });
  } catch { return null; }
}

async function checkRecaptchaSolved(page) {
  try {
    const frames = findAllAnchorFrames(page);
    for (const af of frames) {
      try {
        const solved = await af.evaluate(() => {
          const anchor = document.querySelector("#recaptcha-anchor");
          if (anchor && anchor.getAttribute("aria-checked") === "true") return true;
          const cb = document.querySelector("[role='checkbox']");
          if (cb && cb.getAttribute("aria-checked") === "true") return true;
          return false;
        }).catch(() => false);
        if (solved) return true;
      } catch {}
    }
  } catch {}
  return false;
}

async function solveRecaptcha(page) {
  console.log(`[${ts()}]   Checking for reCAPTCHA...`);
  await sleep(rand(1500, 3000));

  for (let attempt = 0; attempt < 5; attempt++) {
    if (await checkRecaptchaSolved(page)) {
      console.log(`[${ts()}]   reCAPTCHA already solved`);
      return true;
    }

    console.log(`[${ts()}]   [Attempt ${attempt + 1}/5] Trying to solve captcha...`);

    // Try clicking checkbox in anchor frame
    const anchorFrames = findAllAnchorFrames(page);
    for (const anchorFrame of anchorFrames) {
      const checkboxSelectors = ["#recaptcha-anchor", ".recaptcha-checkbox-border", ".recaptcha-checkbox", "[role='checkbox']"];
      for (const sel of checkboxSelectors) {
        try {
          const el = await anchorFrame.waitForSelector(sel, { timeout: 2000 });
          if (el) {
            const box = await el.boundingBox();
            if (box && box.width > 0) {
              console.log(`[${ts()}]   Found checkbox via "${sel}", clicking...`);
              await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
              await sleep(rand(50, 200));
              await page.mouse.down();
              await sleep(rand(30, 100));
              await page.mouse.up();
              break;
            }
          }
        } catch {}
      }
    }

    // Try clicking directly on iframe
    try {
      const captchaIframes = await page.$$('iframe[src*="recaptcha"]');
      for (const captchaIframe of captchaIframes) {
        const iBox = await captchaIframe.boundingBox();
        if (iBox && iBox.width > 0 && iBox.height > 50) {
          await page.mouse.move(iBox.x + 27, iBox.y + iBox.height / 2);
          await sleep(rand(50, 200));
          await page.mouse.click(iBox.x + 27, iBox.y + iBox.height / 2);
          await sleep(rand(2000, 4000));
          if (await checkRecaptchaSolved(page)) break;
        }
      }
    } catch {}

    await sleep(rand(3000, 6000));

    if (await checkRecaptchaSolved(page)) {
      console.log(`[${ts()}]   reCAPTCHA SOLVED!`);
      return true;
    }

    // Try challenge frame
    const challengeFrame = findChallengeFrame(page);
    if (challengeFrame) {
      console.log(`[${ts()}]   Challenge appeared...`);

      // Try to get token from bframe
      try {
        const bframeToken = await challengeFrame.evaluate(() => {
          const tok = document.querySelector("#recaptcha-token");
          return tok ? tok.value : null;
        });

        if (bframeToken && bframeToken.length > 20) {
          console.log(`[${ts()}]   Got token (${bframeToken.length} chars), injecting...`);
          await page.evaluate((token) => {
            const textareas = document.querySelectorAll('textarea[name="g-recaptcha-response"]');
            for (const ta of textareas) ta.value = token;
          }, bframeToken);
          await sleep(rand(1000, 2000));
          if (await checkRecaptchaSolved(page)) return true;
        }
      } catch (e) {
        console.log(`[${ts()}]   Token error: ${e.message}`);
      }

      // Try Buster
      try {
        const busterBtn = await challengeFrame.$("#solver-button, .help-button-holder button");
        if (busterBtn) {
          console.log(`[${ts()}]   Clicking Buster...`);
          await busterBtn.click();
          for (let w = 0; w < 20; w++) {
            await sleep(1000);
            if (await checkRecaptchaSolved(page)) {
              console.log(`[${ts()}]   reCAPTCHA SOLVED by Buster!`);
              return true;
            }
          }
        }
      } catch {}
    }

    await sleep(rand(2000, 4000));
  }

  // Manual fallback
  console.log(`[${ts()}]   AUTO-SOLVE FAILED — waiting 60s for manual solve...`);
  for (let w = 0; w < 60; w++) {
    await sleep(1000);
    if (await checkRecaptchaSolved(page)) {
      console.log(`[${ts()}]   reCAPTCHA solved manually!`);
      return true;
    }
  }
  return false;
}

async function claimForNetwork(browser, network) {
  let page = null;
  try {
    page = await browser.newPage();

    // Setup page
    await page.setViewport({ width: 1280, height: 900 });
    await page.evaluateOnNewDocument(() => {
      Object.defineProperty(navigator, "webdriver", { get: () => undefined });
    });

    console.log(`\n[${ts()}] === ${network} ===`);

    await page.goto(FAUCET_URL, { waitUntil: "networkidle2", timeout: 30000 });
    await sleep(rand(2000, 4000));
    await dismissCookies(page);

    // Human behavior
    await humanMouseMove(page);
    await humanScroll(page);

    // Select USDC
    await page.evaluate(() => {
      const radios = document.querySelectorAll('input[name="currency"]');
      if (radios[0]) radios[0].click();
    });
    await sleep(rand(500, 1000));

    // Open dropdown
    console.log(`[${ts()}]   Opening dropdown...`);
    const dropdownBtn = await page.$('button[aria-haspopup="listbox"]');
    if (!dropdownBtn) {
      console.log(`[${ts()}]   ERROR: No dropdown`);
      return false;
    }
    const dBox = await dropdownBtn.boundingBox();
    if (dBox) {
      await page.mouse.move(dBox.x + dBox.width / 2, dBox.y + dBox.height / 2);
      await sleep(rand(100, 300));
      await page.mouse.click(dBox.x + dBox.width / 2, dBox.y + dBox.height / 2);
    }
    await sleep(rand(1000, 1800));

    // Select network
    console.log(`[${ts()}]   Selecting "${network}"...`);
    const selected = await page.evaluate((net) => {
      const opts = document.querySelectorAll('span[role="option"]');
      for (const o of opts) {
        if (o.textContent.trim() === net) { o.click(); return true; }
      }
      return false;
    }, network);

    if (!selected) {
      console.log(`[${ts()}]   SKIP: not in dropdown`);
      return false;
    }
    await sleep(rand(1000, 2000));

    // Enter address
    console.log(`[${ts()}]   Entering address...`);
    const addrInput = await page.$('input[name="address"]');
    if (!addrInput) {
      console.log(`[${ts()}]   ERROR: No address input`);
      return false;
    }
    const iBox = await addrInput.boundingBox();
    if (iBox) {
      await page.mouse.click(iBox.x + iBox.width / 2, iBox.y + iBox.height / 2);
    }
    await sleep(rand(300, 600));

    // Type address character by character
    for (const char of WALLET) {
      await page.keyboard.type(char, { delay: rand(30, 100) });
    }
    await sleep(rand(500, 1000));

    // Wait for Send button
    let sendReady = false;
    for (let i = 0; i < 15; i++) {
      sendReady = await page.evaluate(() => {
        const b = [...document.querySelectorAll("button")].find(
          (b) => b.textContent.includes("Send") && b.textContent.includes("USDC")
        );
        return b && !b.disabled;
      });
      if (sendReady) break;
      await sleep(500);
    }

    // Click Send
    console.log(`[${ts()}]   Clicking Send...`);
    const sendBtn = await page.evaluateHandle(() => {
      return [...document.querySelectorAll("button")].find(
        (b) => b.textContent.includes("Send") && b.textContent.includes("USDC")
      );
    });
    const sBox = await sendBtn.boundingBox().catch(() => null);
    if (sBox) {
      await page.mouse.move(sBox.x + sBox.width / 2, sBox.y + sBox.height / 2);
      await sleep(rand(80, 200));
      await page.mouse.click(sBox.x + sBox.width / 2, sBox.y + sBox.height / 2);
    }

    // Check for captcha
    await sleep(3000);
    const hasRecaptcha = await page.evaluate(() => {
      if (document.querySelector('iframe[src*="recaptcha"]')) return true;
      if (document.querySelector('.g-recaptcha, [data-sitekey]')) return true;
      const text = document.body?.innerText || "";
      if (text.includes("not a robot") || text.includes("verify that you")) return true;
      return false;
    });

    if (hasRecaptcha) {
      console.log(`[${ts()}]   reCAPTCHA appeared!`);
      const captchaSolved = await solveRecaptcha(page);
      if (!captchaSolved) {
        console.log(`[${ts()}]   FAILED: CAPTCHA not solved for ${network}`);
        return false;
      }
      await sleep(1000);
      const needReclick = await page.evaluate(() => {
        const b = [...document.querySelectorAll("button")].find(
          (b) => b.textContent.includes("Send") && b.textContent.includes("USDC")
        );
        return b && !b.disabled;
      });
      if (needReclick) {
        console.log(`[${ts()}]   Re-clicking Send...`);
        await page.evaluate(() => {
          const b = [...document.querySelectorAll("button")].find(
            (b) => b.textContent.includes("Send") && b.textContent.includes("USDC")
          );
          if (b) b.click();
        });
      }
    }

    await sleep(5000);

    const result = await page.evaluate(() => {
      const body = document.body.innerText.toLowerCase();
      if (body.includes("limit exceeded")) return "LIMIT";
      if (body.includes("success")) return "SUCCESS";
      if (body.includes("invalid") || body.includes("failed")) return "ERROR";
      return "SENT";
    });

    const safeName = network.replace(/\s+/g, "_");
    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, `${safeName}.png`) }).catch(() => {});

    const label = { SUCCESS: "OK", LIMIT: "COOLDOWN", ERROR: "FAIL", SENT: "SENT" }[result] || result;
    console.log(`[${ts()}]   ${label}: ${network}`);

    // Close this page
    await page.close().catch(() => {});

    return result !== "ERROR" && result !== "LIMIT";
  } catch (err) {
    console.log(`[${ts()}]   EXCEPTION: ${network} — ${err.message}`);
    return false;
  }
}

async function runCycle(browser, cycleNum, saveCookiesFn) {
  console.log(`\n${"=".repeat(60)}`);
  console.log(`[${ts()}] CYCLE #${cycleNum} — ${NETWORKS.length} networks`);
  console.log("=".repeat(60));

  let ok = 0, fail = 0;
  for (const net of NETWORKS) {
    (await claimForNetwork(browser, net)) ? ok++ : fail++;
    await sleep(rand(1500, 3000));
  }
  console.log(`\n[${ts()}] Cycle #${cycleNum} done: ${ok} ok / ${fail} failed`);
}

async function main() {
  console.log("╔══════════════════════════════════════════════════╗");
  console.log("║   Circle Faucet USDC Claimer (v5 — Simplified) ║");
  console.log("╚══════════════════════════════════════════════════╝");
  console.log(`  Wallet:    ${WALLET}`);
  console.log(`  Networks:  ${NETWORKS.length}`);
  console.log(`  Cooldown:  ${COOLDOWN_MS / 60000} min`);

  const hasBuster = fs.existsSync(path.join(BUSTER_DIR, "manifest.json"));
  console.log(`  Buster:    ${hasBuster ? "LOADED" : "NOT FOUND"}`);
  console.log();

  for (const dir of [SCREENSHOTS_DIR, PROFILE_DIR]) {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  }

  // Cookie persistence
  const COOKIE_FILE = path.join(__dirname, "cookies.json");

  async function saveCookies(page) {
    try {
      const cookies = await page.cookies();
      fs.writeFileSync(COOKIE_FILE, JSON.stringify(cookies, null, 2));
      console.log(`[${ts()}] Cookies saved (${cookies.length} cookies)`);
    } catch (e) {
      console.log(`[${ts()}] Cookie save failed: ${e.message}`);
    }
  }

  async function loadCookies(page) {
    try {
      if (fs.existsSync(COOKIE_FILE)) {
        const cookies = JSON.parse(fs.readFileSync(COOKIE_FILE, "utf8"));
        await page.setCookie(...cookies);
        console.log(`[${ts()}] Cookies loaded (${cookies.length} cookies)`);
        return true;
      }
    } catch (e) {
      console.log(`[${ts()}] Cookie load failed: ${e.message}`);
    }
    return false;
  }

  // Cleanup
  for (const lockFile of ["SingletonLock", "SingletonSocket", "SingletonCookie"]) {
    const p = path.join(PROFILE_DIR, lockFile);
    try { fs.unlinkSync(p); } catch {}
  }

  const viewportWidth = rand(1200, 1400);
  const viewportHeight = rand(800, 950);
  console.log(`[${ts()}] Viewport: ${Math.round(viewportWidth)}x${Math.round(viewportHeight)}`);

  const args = [
    "--no-sandbox",
    "--disable-setuid-sandbox",
    "--disable-blink-features=AutomationControlled",
    "--disable-infobars",
    "--window-size=1280,900",
    "--lang=en-US,en",
  ];

  const browser = await puppeteer.launch({
    headless: false,
    defaultViewport: { width: Math.round(viewportWidth), height: Math.round(viewportHeight) },
    userDataDir: null, // Disable profile to avoid crashes
    args,
  });

  // Create a page just to load cookies
  const page = await browser.newPage();
  await loadCookies(page);

  // Visit Google once for cookies
  try {
    await page.goto("https://www.google.com", { waitUntil: "networkidle2", timeout: 15000 });
    await sleep(rand(2000, 4000));
  } catch {}

  // Go to faucet once to setup
  await page.goto(FAUCET_URL, { waitUntil: "networkidle2", timeout: 30000 });
  await sleep(rand(2000, 4000));
  await page.close();

  let cycle = 1;
  while (true) {
    try {
      await runCycle(browser, cycle, saveCookies);
    } catch (err) {
      console.log(`[${ts()}] Cycle error: ${err.message}`);
    }
    cycle++;
    const next = new Date(Date.now() + COOLDOWN_MS).toLocaleTimeString();
    console.log(`\n[${ts()}] Next cycle at ${next}. Ctrl+C to stop.`);
    await sleep(COOLDOWN_MS);
  }
}

main().catch((e) => {
  console.error("Fatal:", e);
  process.exit(1);
});
