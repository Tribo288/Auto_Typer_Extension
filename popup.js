const inputText = document.getElementById("inputText");
const speedProfileInput = document.getElementById("speedProfile");
const randomnessInput = document.getElementById("randomness");
const pausePresetInput = document.getElementById("pausePreset");
const startBtn = document.getElementById("startBtn");
const clearBtn = document.getElementById("clearBtn");
const guideBtn = document.getElementById("guideBtn");
const guideEl = document.getElementById("guide");
const promptText = document.getElementById("promptText");
const copyPromptBtn = document.getElementById("copyPromptBtn");
const statusEl = document.getElementById("status");
const completionSound = document.getElementById("completionSound");
const delimiter = "###";
const soundFile = "universfield-positive-notification-351299 (1).mp3";

function setStatus(msg, type = "") {
  statusEl.textContent = msg;
  statusEl.className = "status" + (type ? " " + type : "");
}

// Khôi phục dữ liệu đã lưu
chrome.storage.local.get(
  ["inputText", "speedProfile", "randomness", "pausePreset"],
  (data) => {
    if (typeof data.inputText === "string") inputText.value = data.inputText;
    if (data.speedProfile) speedProfileInput.value = data.speedProfile;
    if (data.randomness) randomnessInput.value = data.randomness;
    if (data.pausePreset) pausePresetInput.value = data.pausePreset;
  }
);

function saveState() {
  chrome.storage.local.set({
    inputText: inputText.value,
    speedProfile: speedProfileInput.value,
    randomness: randomnessInput.value,
    pausePreset: pausePresetInput.value,
  });
}

inputText.addEventListener("input", saveState);
speedProfileInput.addEventListener("change", saveState);
randomnessInput.addEventListener("change", saveState);
pausePresetInput.addEventListener("change", saveState);

clearBtn.addEventListener("click", () => {
  inputText.value = "";
  saveState();
  setStatus("Đã xoá nội dung.");
});

guideBtn.addEventListener("click", () => {
  const isOpen = !guideEl.hidden;
  guideEl.hidden = isOpen;
  guideBtn.setAttribute("aria-expanded", String(!isOpen));
  guideBtn.textContent = isOpen
    ? "XEM HƯỚNG DẪN SỬ DỤNG"
    : "ĐÓNG HƯỚNG DẪN";
});

copyPromptBtn.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(promptText.textContent);
    setStatus("Đã copy prompt.", "ok");
  } catch (err) {
    const range = document.createRange();
    range.selectNodeContents(promptText);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    const copied = document.execCommand("copy");
    selection.removeAllRanges();

    if (copied) {
      setStatus("Đã copy prompt.", "ok");
    } else {
      setStatus("Không thể copy prompt. Hãy bôi đen nội dung rồi copy.", "err");
    }
  }
});

startBtn.addEventListener("click", async () => {
  const rawText = inputText.value;
  const typingConfig = {
    speedProfile: speedProfileInput.value,
    randomness: randomnessInput.value,
    pausePreset: pausePresetInput.value,
  };

  if (!rawText) {
    setStatus("Vui lòng nhập nội dung trước!", "err");
    return;
  }

  saveState();

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) {
    setStatus("Không tìm thấy tab đang mở.", "err");
    return;
  }

  setStatus("Đang tự động nhập vào trang web...");

  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: autoTypeIntoPage,
      args: [rawText, delimiter, typingConfig],
    });
    const res = results?.[0]?.result;
    if (res?.ok) {
      setStatus(res.message, "ok");
      await playCompletionSound();
    } else {
      setStatus(res?.message || "Không thể nhập vào trang này.", "err");
    }
  } catch (err) {
    setStatus("Lỗi: " + err.message, "err");
  }
});

async function playCompletionSound() {
  completionSound.src = chrome.runtime.getURL(soundFile);
  completionSound.currentTime = 0;

  try {
    await completionSound.play();
  } catch (err) {
    setStatus("Đã nhập xong nhưng không thể phát âm thông báo.", "err");
  }
}

// Hàm chạy trực tiếp trong ngữ cảnh trang web hiện tại
async function autoTypeIntoPage(rawText, delimiter, typingConfig) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const randomBetween = (min, max) => min + Math.random() * (max - min);

  const profiles = {
    slow: [20, 35],
    natural: [40, 55],
    fast: [55, 75],
    veryFast: [75, 100],
  };
  const jitterRanges = {
    low: [0.9, 1.1],
    medium: [0.75, 1.25],
    high: [0.6, 1.4],
  };
  const pauseConfigs = {
    none: [0, 0],
    rare: [0.02, [80, 180]],
    natural: [0.1, [100, 320]],
    frequent: [0.2, [160, 420]],
  };

  function getCharacterDelay(char) {
    const wpmRange = profiles[typingConfig.speedProfile] || profiles.natural;
    const jitterRange = jitterRanges[typingConfig.randomness] || jitterRanges.medium;
    const wpm = randomBetween(wpmRange[0], wpmRange[1]);
    const charsPerSecond = (wpm * 5) / 60;
    const jitter = randomBetween(jitterRange[0], jitterRange[1]);
    let delay = (1000 / charsPerSecond) * jitter;

    const pauseConfig = pauseConfigs[typingConfig.pausePreset] || pauseConfigs.natural;
    if (Math.random() < pauseConfig[0]) {
      delay += randomBetween(pauseConfig[1][0], pauseConfig[1][1]);
    }

    if (char === " " && Math.random() < 0.12) {
      delay += randomBetween(60, 140);
    }

    return Math.round(delay);
  }

  function getFocusableInputs() {
    const selector = [
      'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([disabled])',
      'textarea:not([disabled])',
      '[contenteditable="true"]',
    ].join(",");

    return Array.from(document.querySelectorAll(selector)).filter((el) => {
      const style = window.getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return (
        style.display !== "none" &&
        style.visibility !== "hidden" &&
        rect.width > 0 &&
        rect.height > 0 &&
        el.tabIndex !== -1
      );
    });
  }

  function setNativeValue(el, value) {
    const proto =
      el.tagName === "TEXTAREA"
        ? window.HTMLTextAreaElement.prototype
        : window.HTMLInputElement.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
    if (descriptor && descriptor.set) {
      descriptor.set.call(el, value);
    } else {
      el.value = value;
    }
  }

  function dispatchInputEvents(el, char = "") {
    el.dispatchEvent(
      new KeyboardEvent("keydown", { key: char, bubbles: true, cancelable: true })
    );
    el.dispatchEvent(
      new InputEvent("input", {
        data: char,
        inputType: "insertText",
        bubbles: true,
        cancelable: true,
      })
    );
    el.dispatchEvent(
      new KeyboardEvent("keyup", { key: char, bubbles: true, cancelable: true })
    );
  }

  async function typeSegment(el, text) {
    el.focus();
    const isEditable = el.isContentEditable;

    if (isEditable) {
      el.innerText = "";
    } else {
      setNativeValue(el, "");
    }

    let current = "";
    for (const ch of text) {
      current += ch;
      if (isEditable) {
        el.innerText = current;
      } else {
        setNativeValue(el, current);
      }
      dispatchInputEvents(el, ch);
      await sleep(getCharacterDelay(ch));
    }
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function triggerTabAndMoveNext(currentEl, focusables) {
    currentEl.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Tab",
        code: "Tab",
        keyCode: 9,
        which: 9,
        bubbles: true,
        cancelable: true,
      })
    );
    currentEl.dispatchEvent(
      new KeyboardEvent("keyup", {
        key: "Tab",
        code: "Tab",
        keyCode: 9,
        which: 9,
        bubbles: true,
        cancelable: true,
      })
    );

    const idx = focusables.indexOf(currentEl);
    if (idx !== -1 && idx + 1 < focusables.length) {
      focusables[idx + 1].focus();
      return focusables[idx + 1];
    }
    return null;
  }

  const focusables = getFocusableInputs();
  if (focusables.length === 0) {
    return { ok: false, message: "Không tìm thấy textbox nào trên trang này!" };
  }

  let currentEl = document.activeElement;
  if (!focusables.includes(currentEl)) {
    currentEl = focusables[0];
    currentEl.focus();
  }

  const segments = rawText.split(delimiter);
  let filledCount = 0;

  for (let i = 0; i < segments.length; i++) {
    if (!currentEl) break;
    await typeSegment(currentEl, segments[i]);
    filledCount++;

    if (i < segments.length - 1) {
      await sleep(80);
      currentEl = triggerTabAndMoveNext(currentEl, focusables);
      await sleep(80);
    }
  }

  return {
    ok: true,
    message: `Xong! Đã điền ${filledCount}/${segments.length} ô textbox.`,
  };
}
