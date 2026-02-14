// Circle Faucet USDC Claimer - Playwright Version
// Uses Playwright with manual stealth evasion
// Includes human-in-the-loop for image challenges

const { chromium, firefox, webkit } = require("playwright");
const path = require("path");
const fs = require("fs");

const WALLET = "0xE2b39f4cfFA5B17434e47Ab5F54b984155e4b7aD";
const FAUCET_URL = "https://faucet.circle.com/";
const COOLDOWN_MS = 20 * 60 * 1000;
const PROFILE_DIR = path.join(__dirname, "chrome-profile");
const SCREENSHOTS_DIR = path.join(__dirname, "screenshots");
const BUSTER_DIR = path.join(__dirname, "buster-extension");

// All networks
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

// ─── STEALTH EVASION (manual implementation) ────────────────────────
async function applyStealth(context) {
  await context.addInitScript(() => {
    Object.defineProperty(navigator, "webdriver", { get: () => undefined });
    Object.defineProperty(navigator, "plugins", { get: () => [1, 2, 3, 4, 5] });
    Object.defineProperty(navigator, "languages", { get: () => ["en-US", "en"] });
    Object.defineProperty(navigator, "platform", { get: () => "MacIntel" });
    Object.defineProperty(navigator, "hardwareConcurrency", { get: () => 8 });
    Object.defineProperty(navigator, "deviceMemory", { get: () => 8 });
    window.chrome = { runtime: {} };
    const originalQuery = window.navigator.permissions.query;
    window.navigator.permissions.query = (parameters) =>
      parameters.name === "notifications"
        ? Promise.resolve({ state: Notification.permission })
        : originalQuery(parameters);
  });
}

// ─── HUMAN-LIKE BEHAVIOR ───────────────────────────────────────────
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

async function warmUpPage(page) {
  console.log(`[${ts()}]   Warming up page...`);
  await sleep(rand(1000, 2500));
  await humanMouseMove(page);
  await humanScroll(page);
  await sleep(rand(500, 1500));
  
  const elements = await page.locator("a, button").all();
  for (const el of elements.slice(0, 3)) {
    try {
      const box = await el.boundingBox();
      if (box && box.y > 0 && box.y < 800) {
        await el.hover().catch(() => {});
        await sleep(rand(200, 700));
      }
    } catch {}
  }
  await sleep(rand(300, 800));
}

// ─── GOOGLE PRE-WARM (builds trust cookies) ────────────────────────
async function preWarmGoogle(page) {
  console.log(`[${ts()}] Pre-warming: visiting Google to establish trust cookies...`);

  try {
    await page.goto("https://www.google.com", { waitUntil: "networkidle", timeout: 15000 });
    await sleep(rand(2000, 4000));
    await humanMouseMove(page);

    const searchBox = page.locator('textarea[name="q"], input[name="q"]');
    if (await searchBox.isVisible()) {
      await searchBox.click();
      await sleep(rand(300, 800));
      const queries = ["circle usdc faucet", "testnet faucet", "usdc testnet"];
      const q = queries[Math.floor(Math.random() * queries.length)];
      for (const char of q) {
        await searchBox.press(char);
        await sleep(rand(40, 130));
      }
      await sleep(rand(800, 1500));
      await searchBox.press("Control+A");
      await searchBox.press("Backspace");
    }

    await humanScroll(page);
    await sleep(rand(1000, 2000));

    await page.goto("https://accounts.google.com", { waitUntil: "domcontentloaded", timeout: 10000 }).catch(() => {});
    await sleep(rand(1500, 3000));
    await humanMouseMove(page);

    console.log(`[${ts()}] Pre-warm complete`);
  } catch (e) {
    console.log(`[${ts()}] Pre-warm partially failed (${e.message}) — continuing`);
  }
}

// ─── CHECK FOR CAPTCHA ──────────────────────────────────────────────
async function checkRecaptchaSolved(page) {
  const solved = await page.evaluate(() => {
    const anchor = document.querySelector("#recaptcha-anchor");
    if (anchor && anchor.getAttribute("aria-checked") === "true") return true;
    const cb = document.querySelector("[role='checkbox']");
    if (cb && cb.getAttribute("aria-checked") === "true") return true;
    return false;
  }).catch(() => false);
  
  if (solved) return true;
  
  const hasToken = await page.evaluate(() => {
    const textarea = document.querySelector('textarea[name="g-recaptcha-response"]');
    return textarea && textarea.value && textarea.value.length > 20;
  }).catch(() => false);
  
  return hasToken;
}

// ─── DETECT IMAGE CHALLENGE ─────────────────────────────────────────
async function isImageChallenge(page) {
  return await page.evaluate(() => {
    const text = document.body?.innerText || "";
    return text.includes("Select all images with") ||
           text.includes("select all images") ||
           text.includes("Verify you are a human") ||
           document.querySelector(".rc-imagechallenge") !== null ||
           document.querySelector(".rc-image-challenge-container") !== null;
  }).catch(() => false);
}

// ─── HUMAN-IN-THE-LOOP CAPTCHA SOLVER ─────────────────────────────
async function solveCaptcha(page) {
  console.log(`[${ts()}]   Checking for CAPTCHA...`);
  await sleep(rand(1500, 3000));

  if (await checkRecaptchaSolved(page)) {
    console.log(`[${ts()}]   CAPTCHA already solved!`);
    return true;
  }

  const checkboxSelectors = [
    "#recaptcha-anchor",
    ".recaptcha-checkbox-border",
    ".recaptcha-checkbox",
    "[role='checkbox']",
    ".rc-anchor-content",
  ];

  for (const sel of checkboxSelectors) {
    try {
      const checkbox = page.locator(sel).first();
      if (await checkbox.isVisible().catch(() => false)) {
        console.log(`[${ts()}]   Found checkbox, clicking...`);
        await checkbox.click();
        await sleep(rand(2000, 4000));
        
        if (await checkRecaptchaSolved(page)) {
          console.log(`[${ts()}]   CAPTCHA SOLVED via checkbox!`);
          return true;
        }
        
        if (await isImageChallenge(page)) {
          console.log(`[${ts()}]   Image challenge appeared!`);
          return await waitForManualSolve(page);
        }
      }
    } catch {}
  }

  if (await isImageChallenge(page)) {
    console.log(`[${ts()}]   Image challenge detected!`);
    return await waitForManualSolve(page);
  }

  try {
    const iframes = await page.locator('iframe[src*="recaptcha"]').all();
    for (const iframe of iframes) {
      const box = await iframe.boundingBox();
      if (box && box.width > 0 && box.height > 50) {
        console.log(`[${ts()}]   Clicking on captcha iframe...`);
        await page.mouse.click(box.x + 27, box.y + box.height / 2);
        await sleep(rand(2000, 4000));
        
        if (await checkRecaptchaSolved(page)) {
          return true;
        }
        
        if (await isImageChallenge(page)) {
          return await waitForManualSolve(page);
        }
      }
    }
  } catch {}

  if (await checkRecaptchaSolved(page)) {
    console.log(`[${ts()}]   CAPTCHA SOLVED!`);
    return true;
  }

  return await waitForManualSolve(page);
}

// ─── WAIT FOR MANUAL SOLVE (Human-in-the-Loop) ─────────────────────
async function waitForManualSolve(page) {
  console.log(`\n`);
  console.log(`╔════════════════════════════════════════════════════════╗`);
  console.log(`║           MANUAL CAPTCHA SOLVE REQUIRED!                ║`);
  console.log(`║                                                        ║`);
  console.log(`║   Please solve the CAPTCHA in the browser window:      ║`);
  console.log(`║   • Check the checkbox (if not done)                   ║`);
  console.log(`║   • Select all images with: [motorcycle, etc]         ║`);
  console.log(`║                                                        ║`);
  console.log(`║   The script will continue automatically...           ║`);
  console.log(`╚════════════════════════════════════════════════════════╝\n`);
  
  console.log(`[${ts()}] Waiting for manual solve... (checking every 2 seconds)`);
  
  let attempts = 0;
  const maxAttempts = 300;
  
  while (attempts < maxAttempts) {
    await sleep(2000);
    attempts++;
    
    if (await checkRecaptchaSolved(page)) {
      console.log(`[${ts()}]   ✅ CAPTCHA SOLVED! Continuing...`);
      return true;
    }
    
    if (attempts % 15 === 0) {
      const mins = Math.floor(attempts * 2 / 60);
      console.log(`[${ts()}]   Still waiting... (${mins} min ${(attempts * 2) % 60}s elapsed)`);
    }
  }
  
  console.log(`[${ts()}]   ⚠️ Timeout waiting for manual solve`);
  return false;
}

// ─── COOKIE BANNER ─────────────────────────────────────────────────
async function dismissCookies(page) {
  try {
    const btn = page.locator("#onetrust-accept-btn-handler");
    if (await btn.isVisible().catch(() => false)) {
      await btn.click();
      await sleep(500);
    }
  } catch {}
}

// ─── CLAIM USDC ON ONE NETWORK ─────────────────────────────────────
async function claimForNetwork(page, network) {
  try {
    console.log(`\n[${ts()}] === ${network} ===`);

    await page.goto(FAUCET_URL, { waitUntil: "domcontentloaded", timeout: 60000 });
    await sleep(rand(1500, 3000));
    await dismissCookies(page);

    await warmUpPage(page);

    await page.evaluate(() => {
      const radios = document.querySelectorAll('input[name="currency"]');
      if (radios[0]) radios[0].click();
    });
    await sleep(300);

    console.log(`[${ts()}]   Opening dropdown...`);
    const dropdownBtn = page.locator('button[aria-haspopup="listbox"]');
    if (await dropdownBtn.isVisible().catch(() => false)) {
      await dropdownBtn.click();
      await sleep(800);
    }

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
    await sleep(800);

    console.log(`[${ts()}]   Entering address...`);
    const addrInput = page.locator('input[name="address"]');
    if (await addrInput.isVisible().catch(() => false)) {
      await addrInput.click();
      await sleep(rand(200, 500));
      await addrInput.fill("");
      await addrInput.type(WALLET, { delay: rand(10, 30) });
      await sleep(500);
    }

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

    console.log(`[${ts()}]   Clicking Send...`);
    const sendBtn = await page.evaluateHandle(() => {
      return [...document.querySelectorAll("button")].find(
        (b) => b.textContent.includes("Send") && b.textContent.includes("USDC")
      );
    });
    
    if (sendBtn) {
      await sendBtn.click();
    }

    await sleep(3000);
    const hasRecaptcha = await page.evaluate(() => {
      if (document.querySelector('iframe[src*="recaptcha"]')) return true;
      if (document.querySelector('.g-recaptcha, [data-sitekey]')) return true;
      const text = document.body?.innerText || "";
      return text.includes("not a robot") || text.includes("verify that you");
    });

    if (hasRecaptcha) {
      console.log(`[${ts()}]   CAPTCHA detected!`);
      const captchaSolved = await solveCaptcha(page);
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
    return result !== "ERROR" && result !== "LIMIT";
  } catch (err) {
    console.log(`[${ts()}]   EXCEPTION: ${network} — ${err.message}`);
    return false;
  }
}

// ─── CYCLE THROUGH ALL NETWORKS ────────────────────────────────────
async function runCycle(page, cycleNum) {
  console.log(`\n${"=".repeat(60)}`);
  console.log(`[${ts()}] CYCLE #${cycleNum} — ${NETWORKS.length} networks`);
  console.log("=".repeat(60));

  let ok = 0, fail = 0;
  for (const net of NETWORKS) {
    (await claimForNetwork(page, net)) ? ok++ : fail++;
    await sleep(rand(1500, 3000));
  }
  console.log(`\n[${ts()}] Cycle #${cycleNum} done: ${ok} ok / ${fail} failed`);
}

// ─── FIND AVAILABLE BROWSER ─────────────────────────────────────────
async function getBrowser() {
  // Check for Brave browser first (best for anti-detection)
  const bravePaths = [
    "/opt/brave.com/brave/brave",
    "/usr/bin/brave-browser",
    "/usr/bin/brave",
  ];
  
  for (const bravePath of bravePaths) {
    if (fs.existsSync(bravePath)) {
      console.log(`[${ts()}] Using Brave browser at: ${bravePath}`);
      return { type: "brave", path: bravePath };
    }
  }
  
  // Check for Chromium in common locations
  const chromiumPaths = [
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome",
  ];
  
  for (const chromPath of chromiumPaths) {
    if (fs.existsSync(chromPath)) {
      console.log(`[${ts()}] Using Chromium at: ${chromPath}`);
      return { type: "chromium", path: chromPath };
    }
  }
  
  // Fallback to Playwright's bundled Chromium
  console.log(`[${ts()}] Using Playwright's bundled Chromium`);
  return { type: "bundled", path: null };
}

// ─── MAIN ──────────────────────────────────────────────────────────
async function main() {
  console.log("╔══════════════════════════════════════════════════╗");
  console.log("║   Circle Faucet USDC Claimer (Playwright v2)    ║");
  console.log("╚══════════════════════════════════════════════════╝");
  console.log(`  Wallet:    ${WALLET}`);
  console.log(`  Networks:  ${NETWORKS.length}`);
  console.log(`  Cooldown:  ${COOLDOWN_MS / 60000} min`);
  
  // Check for Buster extension
  const hasBuster = fs.existsSync(path.join(BUSTER_DIR, "manifest.json"));
  console.log(`  Buster:    ${hasBuster ? "LOADED" : "NOT FOUND (optional: node setup.js)"}`);
  console.log(`  Solver:    Auto-solve + Buster + Manual fallback`);
  console.log(`  API Keys:  NONE NEEDED`);
  console.log();

  for (const dir of [SCREENSHOTS_DIR, PROFILE_DIR]) {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  }

  // Clean up any corrupted profile
  for (const f of ["SingletonLock", "SingletonSocket", "SingletonCookie", "lockfile", "Lockfile"]) {
    try { 
      const p = path.join(PROFILE_DIR, f);
      if (fs.existsSync(p)) fs.unlinkSync(p);
    } catch {}
  }

  // Get available browser
  const browserInfo = await getBrowser();
  
  // Launch browser - try multiple methods
  let browser;
  let launchOptions = {
    headless: false,
    defaultViewport: { width: 1280, height: 900 },
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-blink-features=AutomationControlled",
      "--disable-infobars",
      "--window-size=1280,900",
      "--lang=en-US,en",
    ],
  };
  
  if (browserInfo.type === "brave" || browserInfo.type === "chromium") {
    // Use system browser (Brave or Chromium)
    launchOptions.executablePath = browserInfo.path;
    try {
      browser = await chromium.launch(launchOptions);
    } catch (e) {
      console.log(`[${ts()}] System browser failed: ${e.message}`);
      console.log(`[${ts()}] Falling back to bundled Chromium...`);
      launchOptions.executablePath = null;
      browser = await chromium.launch(launchOptions);
    }
  } else {
    // Use bundled Chromium from Playwright
    browser = await chromium.launch(launchOptions);
  }

  // Create context with persistent profile for better trust
  const context = await browser.newContext({
    storageState: undefined, // Don't persist state, build fresh trust
  });

  // Apply stealth to context
  await applyStealth(context);

  const page = await context.newPage();

  await preWarmGoogle(page);

  await page.goto(FAUCET_URL, { waitUntil: "domcontentloaded", timeout: 60000 });

  let cycle = 1;
  while (true) {
    try {
      await runCycle(page, cycle);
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
