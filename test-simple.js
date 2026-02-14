const puppeteer = require("puppeteer-extra");
const StealthPlugin = require("puppeteer-extra-plugin-stealth");
const path = require("path");
const fs = require("fs");

const stealth = StealthPlugin();
puppeteer.use(stealth);

const WALLET = "0xE2b39f4cfFA5B17434e47Ab5F54b984155e4b7aD";
const FAUCET_URL = "https://faucet.circle.com/";
const COOLDOWN_MS = 20 * 60 * 1000;

const NETWORKS = ["Arc Testnet", "Ethereum Sepolia", "Avalanche Fuji", "Base Sepolia", "Polygon PoS Amoy"];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ts = () => new Date().toLocaleTimeString();
const rand = (min, max) => Math.random() * (max - min) + min;

async function claimForNetwork(browser, network) {
  let page = null;
  try {
    console.log(`\n[${ts()}] === ${network} ===`);

    page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 900 });

    await page.goto(FAUCET_URL, { waitUntil: "networkidle2", timeout: 30000 });
    await sleep(rand(2000, 4000));

    // Dismiss cookies
    try {
      const btn = await page.$("#onetrust-accept-btn-handler");
      if (btn) await btn.click();
    } catch {}

    // Click USDC radio
    await page.evaluate(() => {
      const radios = document.querySelectorAll('input[name="currency"]');
      if (radios[0]) radios[0].click();
    });
    await sleep(500);

    // Open dropdown
    const dropdownBtn = await page.$('button[aria-haspopup="listbox"]');
    if (!dropdownBtn) {
      console.log(`[${ts()}]   No dropdown`);
      await page.close();
      return false;
    }
    await dropdownBtn.click();
    await sleep(1000);

    // Select network
    const selected = await page.evaluate((net) => {
      const opts = document.querySelectorAll('span[role="option"]');
      for (const o of opts) {
        if (o.textContent.trim() === net) { o.click(); return true; }
      }
      return false;
    }, network);

    if (!selected) {
      console.log(`[${ts()}]   Network not in dropdown`);
      await page.close();
      return false;
    }
    await sleep(1000);

    // Enter address
    const addrInput = await page.$('input[name="address"]');
    if (!addrInput) {
      console.log(`[${ts()}]   No address input`);
      await page.close();
      return false;
    }
    await addrInput.type(WALLET, { delay: 50 });
    await sleep(500);

    // Click Send
    const sendBtn = await page.evaluateHandle(() => {
      return [...document.querySelectorAll("button")].find(
        (b) => b.textContent.includes("Send") && b.textContent.includes("USDC")
      );
    });
    if (sendBtn) await sendBtn.click();

    await sleep(5000);

    const result = await page.evaluate(() => {
      const body = document.body.innerText.toLowerCase();
      if (body.includes("limit")) return "LIMIT";
      if (body.includes("success")) return "SUCCESS";
      return "DONE";
    });

    console.log(`[${ts()}]   ${result}: ${network}`);
    await page.close();
    return result === "SUCCESS";
  } catch (err) {
    console.log(`[${ts()}]   ERROR: ${err.message}`);
    if (page) await page.close().catch(() => {});
    return false;
  }
}

async function main() {
  console.log("╔══════════════════════════════════╗");
  console.log("║   Circle Faucet Claimer v6   ║");
  console.log("╚══════════════════════════════════╝");

  const browser = await puppeteer.launch({
    headless: false,
    args: ["--no-sandbox", "--disable-setuid-sandbox"]
  });

  // Visit Google for cookies
  const page = await browser.newPage();
  await page.goto("https://www.google.com", { waitUntil: "networkidle2" });
  await sleep(3000);
  await page.close();

  let cycle = 1;
  while (true) {
    console.log(`\n=== CYCLE #${cycle} ===`);
    let ok = 0;
    for (const net of NETWORKS) {
      if (await claimForNetwork(browser, net)) ok++;
      await sleep(2000);
    }
    console.log(`Cycle #${cycle}: ${ok}/${NETWORKS.length} OK`);
    console.log(`Next cycle in 20 min...`);
    await sleep(COOLDOWN_MS);
    cycle++;
  }
}

main().catch(e => { console.error(e); process.exit(1); });
