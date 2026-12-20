const inputText = document.getElementById("inputText");
const delayInput = document.getElementById("delay");
const simulateTypingInput = document.getElementById("simulateTyping");
const startBtn = document.getElementById("startBtn");
const clearBtn = document.getElementById("clearBtn");
const guideBtn = document.getElementById("guideBtn");
const guideEl = document.getElementById("guide");
const promptText = document.getElementById("promptText");
const copyPromptBtn = document.getElementById("copyPromptBtn");
const statusEl = document.getElementById("status");
const delimiter = "###";

function setStatus(msg, type = "") {
  statusEl.textContent = msg;
  statusEl.className = "status" + (type ? " " + type : "");
}

// Khôi phục dữ liệu đã lưu
chrome.storage.local.get(
  ["inputText", "delay", "simulateTyping"],
  (data) => {
    if (typeof data.inputText === "string") inputText.value = data.inputText;
    if (typeof data.delay === "number") delayInput.value = data.delay;
    if (typeof data.simulateTyping === "boolean")
      simulateTypingInput.checked = data.simulateTyping;
  }
);

function saveState() {
  chrome.storage.local.set({
    inputText: inputText.value,
    delay: Math.max(0, Number(delayInput.value) || 0),
    simulateTyping: simulateTypingInput.checked,
  });
}

inputText.addEventListener("input", saveState);
delayInput.addEventListener("input", saveState);
simulateTypingInput.addEventListener("change", saveState);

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
  const delay = Math.max(0, Number(delayInput.value) || 0);
  const simulateTyping = simulateTypingInput.checked;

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
      args: [rawText, delimiter, delay, simulateTyping],
    });
    const res = results?.[0]?.result;
    if (res?.ok) {
      setStatus(res.message, "ok");
    } else {
      setStatus(res?.message || "Không thể nhập vào trang này.", "err");
    }
  } catch (err) {
    setStatus("Lỗi: " + err.message, "err");
  }
});

// Hàm chạy trực tiếp trong ngữ cảnh trang web hiện tại
async function autoTypeIntoPage(rawText, delimiter, delay, simulateTyping) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

    if (!simulateTyping || delay === 0) {
      if (isEditable) {
        el.innerText = text;
        el.dispatchEvent(new InputEvent("input", { bubbles: true, data: text }));
      } else {
        setNativeValue(el, text);
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      }
      return;
    }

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
      await sleep(delay);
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
