const puppeteer = require("puppeteer-extra");
const StealthPlugin = require("puppeteer-extra-plugin-stealth");
const { createCursor } = require("ghost-cursor");
const path = require("path");
const fs = require("fs");

// Configure stealth with all evasions enabled
const stealth = StealthPlugin();
stealth.enabledEvasions.delete("iframe.contentWindow"); // can cause issues
puppeteer.use(stealth);

const WALLET = "0xE2b39f4cfFA5B17434e47Ab5F54b984155e4b7aD";
const FAUCET_URL = "https://faucet.circle.com/";
const COOLDOWN_MS = 20 * 60 * 1000;
const PROFILE_DIR = path.join(__dirname, "chrome-profile");
const BUSTER_DIR = path.join(__dirname, "buster-extension");
const SCREENSHOTS_DIR = path.join(__dirname, "screenshots");

// All networks (exact names from DOM)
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

// ─── HUMAN-LIKE BEHAVIOR HELPERS ───────────────────────────────────
async function humanScroll(page) {
  const scrolls = Math.floor(rand(2, 5));
  for (let i = 0; i < scrolls; i++) {
    const dist = Math.floor(rand(50, 300));
    const dir = Math.random() > 0.3 ? dist : -dist;
    await page.evaluate((d) => window.scrollBy({ top: d, behavior: "smooth" }), dir);
    await sleep(rand(300, 900));
  }
  // Scroll back to top
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
  await sleep(rand(200, 500));
}

async function humanMouseWander(cursor, page) {
  // Realistic mouse wandering — move to random page elements
  const moves = Math.floor(rand(5, 12));
  for (let i = 0; i < moves; i++) {
    const target = {
      x: rand(80, 1100),
      y: rand(60, 750),
    };
    try {
      await cursor.moveTo(target);
    } catch {}
    await sleep(rand(100, 600));
    // Occasionally "read" (pause longer)
    if (Math.random() < 0.25) {
      await sleep(rand(800, 2000));
    }
  }
}

async function warmUpPage(page, cursor) {
  console.log(`[${ts()}]   Warming up page (building trust)...`);
  // Simulate a human reading the page
  await sleep(rand(1000, 2500));
  await humanMouseWander(cursor, page);
  await humanScroll(page);
  await sleep(rand(500, 1500));
  // Move cursor to some interactive elements on the page to build engagement
  const links = await page.$$("a, button, summary");
  const toHover = links.slice(0, Math.min(links.length, 3));
  for (const el of toHover) {
    try {
      const box = await el.boundingBox();
      if (box && box.y > 0 && box.y < 800) {
        await cursor.moveTo({
          x: box.x + box.width / 2 + rand(-5, 5),
          y: box.y + box.height / 2 + rand(-3, 3),
        });
        await sleep(rand(200, 700));
      }
    } catch {}
  }
  await sleep(rand(300, 800));
}

// ─── GOOGLE PRE-WARM (establishes Google cookies = massive trust boost) ──
async function preWarmGoogle(page, cursor) {
  console.log(`[${ts()}] Pre-warming: visiting Google to establish trust cookies...`);

  try {
    // 1. Visit Google.com — sets NID, 1P_JAR cookies that reCAPTCHA reads
    await page.goto("https://www.google.com", { waitUntil: "networkidle2", timeout: 15000 });
    await sleep(rand(2000, 4000));
    await humanMouseWander(cursor, page);

    // Interact with search box (natural behavior signals)
    const searchBox = await page.$('textarea[name="q"], input[name="q"]');
    if (searchBox) {
      const sBox = await searchBox.boundingBox();
      if (sBox) {
        await cursor.moveTo({ x: sBox.x + sBox.width / 2, y: sBox.y + sBox.height / 2 });
        await sleep(rand(200, 500));
        await cursor.click();
        await sleep(rand(300, 800));
        // Type a natural query then clear it
        const queries = ["circle usdc faucet", "testnet faucet", "usdc testnet", "crypto faucet"];
        const q = queries[Math.floor(Math.random() * queries.length)];
        for (const char of q) {
          await searchBox.type(char, { delay: 0 });
          await sleep(rand(40, 130));
        }
        await sleep(rand(800, 1500));
        // Select all and delete (don't actually search)
        await searchBox.click({ clickCount: 3 });
        await searchBox.press("Backspace");
      }
    }

    await humanScroll(page);
    await sleep(rand(1000, 2000));

    // 2. Visit accounts.google.com briefly — triggers more cookie setting
    await page.goto("https://accounts.google.com", { waitUntil: "domcontentloaded", timeout: 10000 }).catch(() => {});
    await sleep(rand(1500, 3000));
    await humanMouseWander(cursor, page);

    // 3. Visit a Google service — builds browsing history in Google's view
    await page.goto("https://www.google.com/intl/en/about/", { waitUntil: "domcontentloaded", timeout: 10000 }).catch(() => {});
    await sleep(rand(1000, 2500));
    await humanScroll(page);

    console.log(`[${ts()}] Pre-warm complete (Google cookies established)`);
  } catch (e) {
    console.log(`[${ts()}] Pre-warm partially failed (${e.message}) — continuing anyway`);
  }
}

// ─── reCAPTCHA FRAME HELPERS ───────────────────────────────────────
// Circle's faucet may use recaptcha/api2 OR recaptcha/enterprise — detect both
// It also has MULTIPLE recaptcha instances — one invisible (score-based) + one checkbox
function findAnchorFrame(page) {
  return page.frames().find((f) => {
    const u = f.url();
    return u.includes("recaptcha/api2/anchor") || u.includes("recaptcha/enterprise/anchor");
  });
}

function findAllAnchorFrames(page) {
  return page.frames().filter((f) => {
    const u = f.url();
    return u.includes("recaptcha/api2/anchor") || u.includes("recaptcha/enterprise/anchor");
  });
}

function findChallengeFrame(page) {
  return page.frames().find((f) => {
    const u = f.url();
    return u.includes("recaptcha/api2/bframe") || u.includes("recaptcha/enterprise/bframe");
  });
}

async function checkRecaptchaSolved(page) {
  // Check ALL anchor frames (there may be multiple recaptcha instances)
  const frames = findAllAnchorFrames(page);
  for (const af of frames) {
    const solved = await af.evaluate(() => {
      // Standard v2
      const anchor = document.querySelector("#recaptcha-anchor");
      if (anchor && anchor.getAttribute("aria-checked") === "true") return true;
      // Enterprise / alternative selectors
      const cb = document.querySelector("[role='checkbox']");
      if (cb && cb.getAttribute("aria-checked") === "true") return true;
      const cls = document.querySelector(".recaptcha-checkbox");
      if (cls && cls.classList.contains("recaptcha-checkbox-checked")) return true;
      return false;
    }).catch(() => false);
    if (solved) return true;
  }
  // Also check if the page itself reports success via a token in the DOM
  const hasToken = await page.evaluate(() => {
    const textarea = document.querySelector('textarea[name="g-recaptcha-response"]');
    return textarea && textarea.value && textarea.value.length > 20;
  }).catch(() => false);
  return hasToken;
}

async function solveRecaptcha(page, cursor) {
  console.log(`[${ts()}]   Checking for reCAPTCHA...`);
  await sleep(rand(1500, 3000));

  // Step 0: Human-like behavior before touching captcha
  await humanMouseWander(cursor, page);
  await sleep(rand(500, 1000));

  // Debug: log all captcha-related iframes
  const captchaFrameUrls = page.frames().map(f => f.url()).filter(u => u.includes("recaptcha") || u.includes("captcha"));
  console.log(`[${ts()}]   Captcha iframes found: ${captchaFrameUrls.length}`);
  for (const u of captchaFrameUrls) {
    console.log(`[${ts()}]     → ${u.substring(0, 120)}`);
  }

  let solved = false;

  for (let attempt = 0; attempt < 5 && !solved; attempt++) {
    // Check if already solved
    if (await checkRecaptchaSolved(page)) {
      console.log(`[${ts()}]   reCAPTCHA already solved`);
      return true;
    }

    console.log(`[${ts()}]   [Attempt ${attempt + 1}/5] Trying to solve captcha...`);

    // STRATEGY 1: Find and click checkbox inside anchor iframe
    // There may be MULTIPLE anchor frames (invisible + checkbox) — try ALL of them
    const anchorFrames = findAllAnchorFrames(page);
    let clickedCheckbox = false;

    for (const anchorFrame of anchorFrames) {
      if (clickedCheckbox) break;
      // Try multiple selectors (standard v2 vs Enterprise have different DOM)
      const checkboxSelectors = [
        "#recaptcha-anchor",
        ".recaptcha-checkbox-border",
        ".recaptcha-checkbox",
        "[role='checkbox']",
        ".rc-anchor-content",
        "#rc-anchor-container",
      ];

      for (const sel of checkboxSelectors) {
        try {
          const el = await anchorFrame.waitForSelector(sel, { timeout: 2000 });
          if (el) {
            const box = await el.boundingBox();
            if (box && box.width > 0) {
              console.log(`[${ts()}]   Found checkbox via "${sel}" in frame ${anchorFrame.url().substring(0, 80)}, clicking...`);
              // Natural mouse approach
              await cursor.moveTo({ x: rand(50, 300), y: rand(400, 600) });
              await sleep(rand(200, 500));
              await cursor.moveTo({
                x: box.x + box.width / 2 + rand(-3, 3),
                y: box.y + box.height / 2 + rand(-3, 3),
              });
              await sleep(rand(50, 200));
              await page.mouse.down();
              await sleep(rand(30, 100));
              await page.mouse.up();
              clickedCheckbox = true;
              break;
            }
          }
        } catch {}
      }

      // If no selector found in this frame, dump content for debugging
      if (!clickedCheckbox) {
        try {
          const frameContent = await anchorFrame.evaluate(() => {
            return document.body?.innerHTML?.substring(0, 500) || "empty";
          });
          console.log(`[${ts()}]   Anchor frame (${anchorFrame.url().substring(60, 90)}) content: ${frameContent.substring(0, 150)}`);
        } catch {}
      }
    }

    // STRATEGY 2: Click on each captcha iframe element directly on the parent page
    if (!clickedCheckbox) {
      try {
        const captchaIframes = await page.$$('iframe[src*="recaptcha"]');
        for (const captchaIframe of captchaIframes) {
          const iBox = await captchaIframe.boundingBox();
          if (iBox && iBox.width > 0 && iBox.height > 50) {
            console.log(`[${ts()}]   Clicking directly on captcha iframe (${Math.round(iBox.width)}x${Math.round(iBox.height)})...`);
            // The checkbox is typically at x=27, y=center of the iframe
            await cursor.moveTo({
              x: iBox.x + 27 + rand(-3, 3),
              y: iBox.y + iBox.height / 2 + rand(-3, 3),
            });
            await sleep(rand(50, 200));
            await page.mouse.down();
            await sleep(rand(30, 100));
            await page.mouse.up();
            clickedCheckbox = true;
            await sleep(rand(2000, 4000));
            if (await checkRecaptchaSolved(page)) break;
          }
        }
      } catch {}
    }

    // Wait for verification
    await sleep(rand(3000, 6000));

    // Check if solved
    if (await checkRecaptchaSolved(page)) {
      console.log(`[${ts()}]   reCAPTCHA SOLVED via checkbox click!`);
      return true;
    }

    // STRATEGY 2.5: Try programmatic Enterprise execution
    try {
      const execResult = await page.evaluate(() => {
        if (window.grecaptcha && window.grecaptcha.enterprise) {
          // Try to get the response directly
          const resp = window.grecaptcha.enterprise.getResponse?.();
          if (resp && resp.length > 20) return { method: "getResponse", token: resp };

          // Try execute with each site key on the page
          const widgets = document.querySelectorAll(".g-recaptcha");
          for (const w of widgets) {
            const key = w.getAttribute("data-sitekey");
            if (key) {
              const widgetId = w.getAttribute("data-widget-id");
              if (widgetId !== null) {
                const r = window.grecaptcha.enterprise.getResponse?.(parseInt(widgetId));
                if (r && r.length > 20) return { method: "widgetResponse", token: r };
              }
            }
          }
        }
        return null;
      });
      if (execResult) {
        console.log(`[${ts()}]   Got Enterprise token via ${execResult.method} (${execResult.token.length} chars)`);
        // Inject it
        await page.evaluate((token) => {
          const tas = document.querySelectorAll('textarea[name="g-recaptcha-response"]');
          for (const ta of tas) ta.value = token;
        }, execResult.token);
        await sleep(rand(1000, 2000));
        if (await checkRecaptchaSolved(page)) {
          console.log(`[${ts()}]   reCAPTCHA SOLVED via Enterprise API!`);
          return true;
        }
      }
    } catch {}

    // STRATEGY 3: Challenge frame appeared — try programmatic token + Buster + audio
    const challengeFrame = findChallengeFrame(page);
    if (challengeFrame) {
      console.log(`[${ts()}]   Challenge appeared — inspecting...`);
      await sleep(rand(1500, 3000));

      // Debug: dump challenge frame content
      try {
        const challengeContent = await challengeFrame.evaluate(() => {
          const body = document.body;
          const ids = Array.from(body.querySelectorAll("[id]")).map(el => el.id).join(", ");
          const classes = Array.from(body.querySelectorAll("[class]")).slice(0, 10).map(el => el.className).join(" | ");
          return `IDs: ${ids.substring(0, 200)} | Classes: ${classes.substring(0, 200)}`;
        });
        console.log(`[${ts()}]   Challenge DOM: ${challengeContent.substring(0, 250)}`);
      } catch {}

      // STRATEGY 3a: Read the bframe's recaptcha-token and try to use it
      try {
        console.log(`[${ts()}]   Reading bframe token...`);
        const bframeToken = await challengeFrame.evaluate(() => {
          const tok = document.querySelector("#recaptcha-token");
          if (!tok) return { status: "not-found" };
          return {
            status: "found",
            tag: tok.tagName,
            value: tok.value || tok.textContent || tok.innerHTML || null,
            attrs: Array.from(tok.attributes || []).map(a => `${a.name}=${a.value}`).join(" "),
          };
        });
        console.log(`[${ts()}]   Bframe token: ${JSON.stringify(bframeToken).substring(0, 200)}`);
        if (bframeToken.status === "found" && bframeToken.value && bframeToken.value.length > 20) {
          console.log(`[${ts()}]   Token is valid (${bframeToken.value.length} chars), injecting into page...`);
          const injected = await page.evaluate((token) => {
            // Set g-recaptcha-response textarea
            const textareas = document.querySelectorAll('textarea[name="g-recaptcha-response"]');
            for (const ta of textareas) {
              ta.value = token;
              ta.style.display = "none";
            }
            // Try to call the recaptcha callback
            if (window.grecaptcha) {
              // Enterprise uses different callback structure
              try {
                const clients = window.___grecaptcha_cfg?.clients;
                if (clients) {
                  for (const key of Object.keys(clients)) {
                    const client = clients[key];
                    // Walk the client object to find the callback function
                    const findCallback = (obj, depth = 0) => {
                      if (depth > 5 || !obj) return null;
                      for (const k of Object.keys(obj)) {
                        if (typeof obj[k] === "function" && k.length < 5) return obj[k];
                        if (typeof obj[k] === "object" && obj[k]) {
                          const found = findCallback(obj[k], depth + 1);
                          if (found) return found;
                        }
                      }
                      return null;
                    };
                    const cb = findCallback(client);
                    if (cb) {
                      cb(token);
                      return "callback-invoked";
                    }
                  }
                }
              } catch {}
              // Try standard callback
              try { window.grecaptcha.enterprise?.execute?.(); } catch {}
            }
            return textareas.length > 0 ? "textarea-filled" : "no-textarea";
          }, bframeToken.value);
          console.log(`[${ts()}]   Injection result: ${injected}`);
          await sleep(rand(1000, 2000));

          // Check if this triggered the form to submit or captcha to resolve
          if (await checkRecaptchaSolved(page)) {
            console.log(`[${ts()}]   reCAPTCHA SOLVED via token injection!`);
            return true;
          }

          // Try clicking Send again after injecting token
          const sendBtn = await page.$('button[type="submit"], button:has-text("Send"), form button').catch(() => null);
          if (sendBtn) {
            const sBox = await sendBtn.boundingBox().catch(() => null);
            if (sBox) {
              console.log(`[${ts()}]   Clicking Send with injected token...`);
              await cursor.moveTo({ x: sBox.x + sBox.width/2, y: sBox.y + sBox.height/2 });
              await sleep(rand(100, 300));
              await page.mouse.click(sBox.x + sBox.width/2, sBox.y + sBox.height/2);
              await sleep(rand(3000, 5000));
              // Check for success indicators
              const pageText = await page.evaluate(() => document.body.innerText).catch(() => "");
              if (pageText.includes("Sent") || pageText.includes("Success") || pageText.includes("claimed")) {
                console.log(`[${ts()}]   CLAIM SUCCESSFUL after token injection!`);
                return true;
              }
            }
          }
        }
      } catch (e) {
        console.log(`[${ts()}]   Token injection error: ${e.message}`);
      }

      // STRATEGY 3b: Try Buster extension button
      console.log(`[${ts()}]   Checking for Buster...`);
      for (const sel of ["#solver-button", ".help-button-holder button", "button[id*='solver']"]) {
        const busterBtn = await challengeFrame.$(sel).catch(() => null);
        if (busterBtn) {
          const bBox = await busterBtn.boundingBox().catch(() => null);
          if (bBox && bBox.width > 0) {
            console.log(`[${ts()}]   Found Buster button, clicking...`);
            await cursor.moveTo({ x: bBox.x + bBox.width / 2, y: bBox.y + bBox.height / 2 });
            await sleep(rand(100, 300));
            await cursor.click();
            for (let w = 0; w < 20; w++) {
              await sleep(1000);
              if (await checkRecaptchaSolved(page)) {
                console.log(`[${ts()}]   reCAPTCHA SOLVED by Buster!`);
                return true;
              }
            }
            break;
          }
        }
      }

      // STRATEGY 3c: Try audio challenge
      console.log(`[${ts()}]   Trying audio challenge fallback...`);
      const anchorForAudio = findAllAnchorFrames(page).find(f => true) || findAnchorFrame(page);
      solved = await tryAudioChallenge(page, challengeFrame, anchorForAudio);
      if (solved) return true;

      // Reload captcha for retry
      if (attempt < 4) {
        console.log(`[${ts()}]   Reloading captcha...`);
        const reloadBtn = await challengeFrame.$("#recaptcha-reload-button").catch(() => null);
        if (reloadBtn) {
          await reloadBtn.click();
          await sleep(rand(2000, 4000));
        }
      }
    }

    await sleep(rand(2000, 4000));
  }

  // Manual fallback — wait for user
  if (!solved) {
    console.log(`[${ts()}]   AUTO-SOLVE FAILED — waiting 60s for you to solve manually in the browser...`);
    for (let w = 0; w < 60; w++) {
      await sleep(1000);
      if (await checkRecaptchaSolved(page)) {
        console.log(`[${ts()}]   reCAPTCHA solved manually!`);
        return true;
      }
    }
    console.log(`[${ts()}]   Timed out waiting for manual solve`);
  }

  return solved;
}

// ─── AUDIO CHALLENGE SOLVER (100% local — no API keys) ─────────────
async function tryAudioChallenge(page, challengeFrame, anchorFrame) {
  for (let audioAttempt = 0; audioAttempt < 3; audioAttempt++) {
    try {
      // Check if we're on the audio challenge already or need to switch
      const onAudio = await challengeFrame.$("#audio-source").catch(() => null);
      if (!onAudio) {
        const audioBtn = await challengeFrame.$("#recaptcha-audio-button");
        if (!audioBtn) {
          console.log(`[${ts()}]   No audio button available`);
          return false;
        }
        await sleep(rand(500, 1200));
        await audioBtn.click();
        await sleep(rand(2000, 4000));
      }

      // Check if audio was blocked ("try again later")
      const blocked = await challengeFrame.evaluate(() => {
        const body = document.body?.innerText || "";
        return body.includes("try again later") || body.includes("automated queries");
      }).catch(() => false);

      if (blocked) {
        console.log(`[${ts()}]   Audio challenges blocked by Google — need to wait`);
        return false;
      }

      const audioSrc = await challengeFrame.evaluate(() => {
        return document.querySelector("#audio-source")?.src || null;
      });

      if (!audioSrc) {
        console.log(`[${ts()}]   No audio source found (attempt ${audioAttempt + 1})`);
        const replayBtn = await challengeFrame.$("#recaptcha-reload-button, .rc-button-reload");
        if (replayBtn) {
          await replayBtn.click();
          await sleep(rand(2000, 4000));
        }
        continue;
      }

      console.log(`[${ts()}]   Got audio clip, transcribing in-browser (attempt ${audioAttempt + 1})...`);

      // Use Chrome's built-in webkitSpeechRecognition — NO external API needed.
      // The audio is played through AudioContext → MediaStreamDestination,
      // then picked up by SpeechRecognition via the fake audio device.
      const text = await transcribeInBrowser(page, audioSrc);

      if (!text) {
        console.log(`[${ts()}]   In-browser transcription returned nothing, retrying...`);
        const replayBtn = await challengeFrame.$("#recaptcha-reload-button, .rc-button-reload");
        if (replayBtn) {
          await replayBtn.click();
          await sleep(rand(2000, 4000));
        }
        continue;
      }

      // Clean up transcription
      const cleaned = text.replace(/[^a-zA-Z0-9 ]/g, "").trim().toLowerCase();
      console.log(`[${ts()}]   Heard: "${cleaned}"`);

      const input = await challengeFrame.$("#audio-response");
      if (!input) continue;

      // Type like a human
      await input.click({ clickCount: 3 });
      await sleep(rand(100, 300));
      await input.press("Backspace");
      await sleep(rand(100, 200));

      for (const char of cleaned) {
        await input.type(char, { delay: 0 });
        await sleep(rand(30, 120));
      }
      await sleep(rand(400, 900));

      const verify = await challengeFrame.$("#recaptcha-verify-button");
      if (verify) await verify.click();
      await sleep(rand(3000, 5000));

      const solved = await anchorFrame.evaluate(() =>
        document.querySelector("#recaptcha-anchor")?.getAttribute("aria-checked") === "true"
      ).catch(() => false);

      if (solved) {
        console.log(`[${ts()}]   Audio challenge SOLVED!`);
        return true;
      }

      console.log(`[${ts()}]   Wrong answer, getting new audio...`);
      const reloadBtn = await challengeFrame.$("#recaptcha-reload-button, .rc-button-reload");
      if (reloadBtn) {
        await reloadBtn.click();
        await sleep(rand(2000, 4000));
      }
    } catch (e) {
      console.log(`[${ts()}]   Audio challenge error: ${e.message}`);
    }
  }
  return false;
}

// Transcribe reCAPTCHA audio using Chrome's built-in speech recognition.
// Opens a temporary page, fetches & plays the audio internally, and
// uses webkitSpeechRecognition to convert speech to text.
// Zero external API calls — everything runs inside the browser.
async function transcribeInBrowser(page, audioUrl) {
  const browser = page.browser();
  const tempPage = await browser.newPage();
  try {
    // Navigate to a page so we have a valid origin for SpeechRecognition
    await tempPage.goto("https://www.google.com/blank.html", {
      waitUntil: "domcontentloaded",
      timeout: 10000,
    }).catch(() => tempPage.goto("about:blank"));
    await sleep(500);

    const result = await tempPage.evaluate(async (url) => {
      return new Promise(async (resolve) => {
        try {
          // Fetch the audio
          const response = await fetch(url);
          const arrayBuf = await response.arrayBuffer();

          // Decode audio
          const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
          const audioBuffer = await audioCtx.decodeAudioData(arrayBuf);

          // Create source and destination
          const source = audioCtx.createBufferSource();
          source.buffer = audioBuffer;
          const dest = audioCtx.createMediaStreamDestination();
          source.connect(dest);
          source.connect(audioCtx.destination);

          // Set up speech recognition
          const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
          if (!SpeechRecognition) {
            resolve(null);
            return;
          }

          const recognition = new SpeechRecognition();
          recognition.lang = "en-US";
          recognition.interimResults = false;
          recognition.maxAlternatives = 3;
          recognition.continuous = false;

          let resolved = false;
          const timeout = setTimeout(() => {
            if (!resolved) {
              resolved = true;
              try { recognition.stop(); } catch {}
              resolve(null);
            }
          }, 15000);

          recognition.onresult = (event) => {
            if (resolved) return;
            resolved = true;
            clearTimeout(timeout);
            const transcript = event.results[0][0].transcript;
            resolve(transcript || null);
          };

          recognition.onerror = () => {
            if (resolved) return;
            resolved = true;
            clearTimeout(timeout);
            resolve(null);
          };

          recognition.onend = () => {
            if (resolved) return;
            resolved = true;
            clearTimeout(timeout);
            resolve(null);
          };

          // Start listening, then play audio
          recognition.start();
          source.start(0);
        } catch (e) {
          resolve(null);
        }
      });
    }, audioUrl);

    return result;
  } catch (e) {
    console.log(`[${ts()}]   Browser STT error: ${e.message}`);
    return null;
  } finally {
    await tempPage.close().catch(() => {});
  }
}

// ─── COOKIE BANNER ─────────────────────────────────────────────────
async function dismissCookies(page) {
  try {
    const btn = await page.$("#onetrust-accept-btn-handler");
    if (btn) { await btn.click(); await sleep(500); }
  } catch {}
}

// ─── CLAIM USDC ON ONE NETWORK ─────────────────────────────────────
async function claimForNetwork(page, cursorRef, network) {
  try {
    console.log(`\n[${ts()}] === ${network} ===`);

    await page.goto(FAUCET_URL, { waitUntil: "networkidle2", timeout: 30000 });
    // Re-create cursor after navigation to avoid detached frame issues
    const cursor = createCursor(page);
    await sleep(rand(1500, 3000));
    await dismissCookies(page);

    // Warm up page — builds reCAPTCHA v3 trust score
    await warmUpPage(page, cursor);

    // Ensure USDC is selected
    await page.evaluate(() => {
      const radios = document.querySelectorAll('input[name="currency"]');
      if (radios[0]) radios[0].click();
    });
    await sleep(300);

    // Open network dropdown
    console.log(`[${ts()}]   Opening dropdown...`);
    const dropdownBtn = await page.$('button[aria-haspopup="listbox"]');
    if (!dropdownBtn) {
      console.log(`[${ts()}]   ERROR: No dropdown`);
      return false;
    }
    const dBox = await dropdownBtn.boundingBox();
    if (dBox) {
      await cursor.moveTo({ x: dBox.x + dBox.width / 2, y: dBox.y + dBox.height / 2 });
      await sleep(rand(80, 200));
      await cursor.click();
    }
    await sleep(800);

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
    await sleep(800);

    // Enter wallet address
    console.log(`[${ts()}]   Entering address...`);
    const addrInput = await page.$('input[name="address"]');
    if (!addrInput) {
      console.log(`[${ts()}]   ERROR: No address input`);
      return false;
    }
    const iBox = await addrInput.boundingBox();
    if (iBox) {
      await cursor.moveTo({ x: iBox.x + iBox.width / 2, y: iBox.y + iBox.height / 2 });
      await sleep(rand(50, 150));
      await cursor.click();
    }
    await sleep(200);
    await addrInput.click({ clickCount: 3 });
    await addrInput.press("Backspace");
    await addrInput.type(WALLET, { delay: rand(10, 30) });
    await sleep(500);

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

    // Click Send with ghost-cursor
    console.log(`[${ts()}]   Clicking Send...`);
    const sendBtn = await page.evaluateHandle(() => {
      return [...document.querySelectorAll("button")].find(
        (b) => b.textContent.includes("Send") && b.textContent.includes("USDC")
      );
    });
    const sBox = await sendBtn.boundingBox().catch(() => null);
    if (sBox) {
      await cursor.moveTo({ x: sBox.x + sBox.width / 2, y: sBox.y + sBox.height / 2 });
      await sleep(rand(80, 200));
      await cursor.click();
    } else {
      await page.evaluate(() => {
        const b = [...document.querySelectorAll("button")].find(
          (b) => b.textContent.includes("Send") && b.textContent.includes("USDC")
        );
        if (b) b.click();
      });
    }

    // Check for reCAPTCHA — wait a bit and check for both iframe variants
    await sleep(3000);
    const hasRecaptcha = await page.evaluate(() => {
      // Check for recaptcha iframe (api2 or enterprise)
      if (document.querySelector('iframe[src*="recaptcha"]')) return true;
      // Check for recaptcha container div
      if (document.querySelector('.g-recaptcha, [data-sitekey]')) return true;
      // Check for "verify you are not a robot" text
      const text = document.body?.innerText || "";
      if (text.includes("not a robot") || text.includes("verify that you")) return true;
      return false;
    });

    if (hasRecaptcha) {
      console.log(`[${ts()}]   reCAPTCHA / verification appeared!`);
      const captchaSolved = await solveRecaptcha(page, cursor);
      if (!captchaSolved) {
        console.log(`[${ts()}]   FAILED: CAPTCHA not solved for ${network}`);
        return false;
      }
      // Re-click send if needed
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

    // Wait for result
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
async function runCycle(page, cursor, cycleNum) {
  console.log(`\n${"=".repeat(60)}`);
  console.log(`[${ts()}] CYCLE #${cycleNum} — ${NETWORKS.length} networks`);
  console.log("=".repeat(60));

  let ok = 0, fail = 0;
  for (const net of NETWORKS) {
    (await claimForNetwork(page, cursor, net)) ? ok++ : fail++;
    await sleep(rand(1500, 3000));
  }
  console.log(`\n[${ts()}] Cycle #${cycleNum} done: ${ok} ok / ${fail} failed`);
}

// ─── MAIN ──────────────────────────────────────────────────────────
async function main() {
  console.log("╔══════════════════════════════════════════════════╗");
  console.log("║   Circle Faucet USDC Claimer (FREE v4 — No API)  ║");
  console.log("╚══════════════════════════════════════════════════╝");
  console.log(`  Wallet:    ${WALLET}`);
  console.log(`  Networks:  ${NETWORKS.length}`);
  console.log(`  Cooldown:  ${COOLDOWN_MS / 60000} min`);

  // Check for Buster extension
  const hasBuster = fs.existsSync(path.join(BUSTER_DIR, "manifest.json"));
  console.log(`  Buster:    ${hasBuster ? "LOADED" : "NOT FOUND (optional: node setup.js)"}`);
  console.log(`  Solver:    Google pre-warm + stealth + browser STT${hasBuster ? " + Buster" : ""}`);
  console.log(`  API Keys:  NONE NEEDED`);
  console.log();

  for (const dir of [SCREENSHOTS_DIR, PROFILE_DIR]) {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  }

  // Clean up Chrome crash artifacts from previous sessions
  for (const lockFile of ["SingletonLock", "SingletonSocket", "SingletonCookie"]) {
    const p = path.join(PROFILE_DIR, lockFile);
    try { fs.unlinkSync(p); } catch {}
  }
  // Remove corrupted BrowserMetrics file (causes in_range_cast crash on macOS)
  const bmpFile = path.join(PROFILE_DIR, "BrowserMetrics-spare.pma");
  try { if (fs.existsSync(bmpFile)) fs.unlinkSync(bmpFile); } catch {}

  // Build launch args — keep it simple, avoid flag combos that crash Chromium on macOS
  const args = [
    "--no-sandbox",
    "--disable-setuid-sandbox",
    "--disable-blink-features=AutomationControlled",
    "--disable-infobars",
    "--window-size=1280,900",
    "--lang=en-US,en",
    "--use-fake-ui-for-media-stream",          // auto-grant mic permission
    "--autoplay-policy=no-user-gesture-required",
  ];

  // Load Buster extension if available
  if (hasBuster) {
    args.push(`--disable-extensions-except=${BUSTER_DIR}`);
    args.push(`--load-extension=${BUSTER_DIR}`);
  }

  const browser = await puppeteer.launch({
    headless: false,
    defaultViewport: { width: 1280, height: 900 },
    userDataDir: PROFILE_DIR, // Persistent profile — builds reCAPTCHA trust over time
    args,
  });

  const page = await browser.newPage();
  await page.setUserAgent(
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
  );

  // Extra stealth patches — comprehensive anti-detection
  await page.evaluateOnNewDocument(() => {
    // Hide webdriver flag
    Object.defineProperty(navigator, "webdriver", { get: () => undefined });
    delete navigator.__proto__.webdriver;

    // Realistic plugins array
    Object.defineProperty(navigator, "plugins", {
      get: () => {
        const plugins = [
          { name: "Chrome PDF Plugin", filename: "internal-pdf-viewer", description: "Portable Document Format" },
          { name: "Chrome PDF Viewer", filename: "mhjfbmdgcfjbbpaeojofohoefgiehjai", description: "" },
          { name: "Native Client", filename: "internal-nacl-plugin", description: "" },
        ];
        plugins.length = 3;
        return plugins;
      },
    });

    // Languages
    Object.defineProperty(navigator, "languages", { get: () => ["en-US", "en"] });
    Object.defineProperty(navigator, "language", { get: () => "en-US" });

    // Platform consistency
    Object.defineProperty(navigator, "platform", { get: () => "MacIntel" });
    Object.defineProperty(navigator, "hardwareConcurrency", { get: () => 8 });
    Object.defineProperty(navigator, "deviceMemory", { get: () => 8 });
    Object.defineProperty(navigator, "maxTouchPoints", { get: () => 0 });

    // Chrome object
    window.chrome = {
      runtime: {
        PlatformOs: { MAC: "mac", WIN: "win", ANDROID: "android", CROS: "cros", LINUX: "linux", OPENBSD: "openbsd" },
        PlatformArch: { ARM: "arm", X86_32: "x86-32", X86_64: "x86-64", MIPS: "mips", MIPS64: "mips64" },
        PlatformNaclArch: { ARM: "arm", X86_32: "x86-32", X86_64: "x86-64", MIPS: "mips", MIPS64: "mips64" },
        RequestUpdateCheckStatus: { THROTTLED: "throttled", NO_UPDATE: "no_update", UPDATE_AVAILABLE: "update_available" },
        OnInstalledReason: { INSTALL: "install", UPDATE: "update", CHROME_UPDATE: "chrome_update", SHARED_MODULE_UPDATE: "shared_module_update" },
        OnRestartRequiredReason: { APP_UPDATE: "app_update", OS_UPDATE: "os_update", PERIODIC: "periodic" },
        connect: () => {},
        sendMessage: () => {},
      },
      csi: () => ({}),
      loadTimes: () => ({
        commitLoadTime: Date.now() / 1000 - 2,
        connectionInfo: "h2",
        finishDocumentLoadTime: Date.now() / 1000 - 1.5,
        finishLoadTime: Date.now() / 1000 - 1,
        firstPaintAfterLoadTime: 0,
        firstPaintTime: Date.now() / 1000 - 1.8,
        navigationType: "Other",
        npnNegotiatedProtocol: "h2",
        requestTime: Date.now() / 1000 - 2.5,
        startLoadTime: Date.now() / 1000 - 2.2,
        wasAlternateProtocolAvailable: false,
        wasFetchedViaSpdy: true,
        wasNpnNegotiated: true,
      }),
    };

    // Pass permissions check
    const origQuery = window.navigator.permissions.query;
    window.navigator.permissions.query = (params) =>
      params.name === "notifications"
        ? Promise.resolve({ state: Notification.permission })
        : origQuery(params);

    // Prevent iframe detection of automation
    const originalAttachShadow = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function () {
      return originalAttachShadow.apply(this, arguments);
    };

    // WebGL renderer spoofing
    const getParameterProxyHandler = {
      apply: function (target, thisArg, args) {
        const param = args[0];
        const gl = thisArg;
        // UNMASKED_VENDOR_WEBGL
        if (param === 37445) return "Google Inc. (Apple)";
        // UNMASKED_RENDERER_WEBGL
        if (param === 37446) return "ANGLE (Apple, Apple M1 Pro, OpenGL 4.1)";
        return target.apply(thisArg, args);
      },
    };
    try {
      const getParameter = WebGLRenderingContext.prototype.getParameter;
      WebGLRenderingContext.prototype.getParameter = new Proxy(getParameter, getParameterProxyHandler);
      const getParameter2 = WebGL2RenderingContext.prototype.getParameter;
      WebGL2RenderingContext.prototype.getParameter = new Proxy(getParameter2, getParameterProxyHandler);
    } catch {}
  });

  // Create ghost-cursor instance (realistic bezier mouse movement)
  let cursor = createCursor(page);

  page.on("dialog", async (d) => await d.accept());

  // Pre-warm: visit Google properties ONCE at startup to establish trust cookies.
  // This is the #1 factor for getting checkbox-only reCAPTCHA passes.
  await preWarmGoogle(page, cursor);

  // Navigate to the faucet and re-create cursor (pre-warm detaches old frame refs)
  await page.goto(FAUCET_URL, { waitUntil: "networkidle2", timeout: 30000 });
  cursor = createCursor(page);

  let cycle = 1;
  while (true) {
    try {
      await runCycle(page, cursor, cycle);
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
