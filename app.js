/************************************************************************
 *  Module: app.js                                                      *
 *  Description: Renders questions.json one section per page, keeps     *
 *               drafts in the browser, checks 0.5-step ranges, the      *
 *               D1 > D2 >= D3 order and unanswered items/values.       *
 *  Pipeline: static GitHub Pages site; answers go to CFG.endpoint or   *
 *            to a file the respondent mails back                       *
 ************************************************************************/
"use strict";

(function () {
  const app = document.getElementById("app");
  const state = { survey: null, page: 0, consented: false, orderAck: "", contact: "" };

  // ---------- small DOM helpers ----------
  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k === "class") node.className = v;
      else if (k === "text") node.textContent = v;
      else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v === true ? "" : v);
    }
    for (const c of [].concat(children || [])) {
      if (c === null || c === undefined) continue;
      node.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    }
    return node;
  }

  // Render "**bold**" markers from the plan as <strong>, everything else as text.
  function rich(text) {
    const frag = document.createDocumentFragment();
    text.split(/(\*\*[^*]+\*\*)/).forEach(function (part) {
      if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
        frag.appendChild(el("strong", { text: part.slice(2, -2) }));
      } else if (part) {
        frag.appendChild(document.createTextNode(part));
      }
    });
    return frag;
  }

  // ---------- modal ----------
  function ask(message, okLabel, cancelLabel) {
    return new Promise(function (resolve) {
      const modal = document.getElementById("modal");
      const ok = document.getElementById("modal-ok");
      const cancel = document.getElementById("modal-cancel");
      document.getElementById("modal-text").textContent = message;
      ok.textContent = okLabel;
      cancel.textContent = cancelLabel;
      modal.hidden = false;
      ok.focus();
      function done(v) {
        modal.hidden = true;
        ok.onclick = cancel.onclick = null;
        resolve(v);
      }
      ok.onclick = function () { done(true); };
      cancel.onclick = function () { done(false); };
    });
  }

  // ---------- rendering of one item ----------
  let uid = 0;
  function nextId() { uid += 1; return "f" + uid; }

  function optionRow(type, name, value, label, item) {
    const id = nextId();
    return el("label", { class: "opt", for: id }, [
      el("input", { type: type, name: name, id: id, value: value, "data-item": item }),
      el("span", { text: label }),
    ]);
  }

  function numberInput(key, unit, min, max, step, label) {
    return el("div", { class: "num" }, [
      el("input", {
        type: "number", inputmode: "decimal", "data-key": key, "data-num": "1",
        min: min, max: max, step: step || "any", "aria-label": label,
      }),
      unit ? el("span", { class: "unit", text: unit }) : null,
    ]);
  }

  // Value box tied to one option: always shown, greyed out (disabled) until
  // that option is chosen, with a hint saying what opens it.
  function subBox(forValue, child, hint) {
    child.querySelectorAll("input").forEach(function (i) { i.disabled = true; });
    if (child.matches("input")) child.disabled = true;
    return el("div", { class: "sub", "data-for": forValue }, [child, el("span", { class: "hint", text: hint })]);
  }

  function hintFor(option) {
    return option.indexOf("○") >= 0 ? "이 항목을 고르면 입력" : "「" + option + "」를 고르면 입력";
  }

  function otherInput(key, item) {
    return el("input", { type: "text", maxlength: "300", "data-key": key, "aria-label": item.id + " 기타 내용" });
  }

  function renderChoices(item, multi) {
    const group = item.id;
    const box = el("div", { class: "opts" });
    item.options.forEach(function (o) {
      box.appendChild(optionRow(multi ? "checkbox" : "radio", group, o, o, item.id));
      if (item.other && o === item.other) {
        box.appendChild(subBox(o, otherInput(group + "_other", item), hintFor(o)));
      }
      if (item.number_for && item.number_for[o] !== undefined) {
        box.appendChild(subBox(o, numberInput(group + "_value", item.number_for[o], "0", undefined, undefined, item.id + " 값"), hintFor(o)));
      }
    });
    return box;
  }

  function renderScale(name, labels) {
    const wrap = el("div", {});
    const row = el("div", { class: "scale" });
    for (let i = 1; i <= 5; i++) row.appendChild(optionRow("radio", name, String(i), String(i), name));
    wrap.appendChild(row);
    if (labels && labels.length === 2) {
      wrap.appendChild(el("div", { class: "scale-ends" }, [el("span", { text: labels[0] }), el("span", { text: labels[1] })]));
    }
    return wrap;
  }

  function renderBody(item) {
    switch (item.type) {
      case "single": return renderChoices(item, false);
      case "multi": return renderChoices(item, true);
      case "choice_text":
        return el("div", {}, [renderChoices(item, false),
          el("textarea", { "data-key": item.id + "_text", maxlength: "5000", rows: "3", class: "sub-text", "aria-label": item.form })]);
      case "need_number": {
        const box = renderChoices(item, false);
        const need = item.options[0];
        box.insertBefore(subBox(need, numberInput(item.id + "_value", item.unit, "0", undefined, undefined, item.id + " 값"), hintFor(need)), box.children[1]);
        return box;
      }
      case "identity":
        return el("div", { class: "fields" }, item.fields.map(function (f, i) {
          const id = nextId();
          return el("div", {}, [el("label", { class: "field-label", for: id, text: f }),
            el("input", { type: "text", id: id, maxlength: "300", "data-key": item.id + (i === 0 ? "_name" : "_org") })]);
        }));
      case "consent": {
        const id = nextId();
        return el("label", { class: "opt", for: id }, [
          el("input", { type: "checkbox", id: id, "data-key": item.id, "data-consent": "1" }), el("span", { text: "동의" })]);
      }
      case "number": return numberInput(item.id, item.unit, item.min, item.max, item.step);
      case "text": return el("textarea", { "data-key": item.id, maxlength: "5000", rows: "4", "aria-label": item.stem });
      case "scale5": return renderScale(item.id, item.scale_labels);
    }
    return el("p", { text: "?" });
  }

  function renderItem(item) {
    const stem = el("div", { class: "q-stem" + (item.type === "consent" ? " consent-text" : "") });
    stem.appendChild(rich(item.type === "consent" ? item.stem.replace(/ (?=[②③④])/g, "\n") : item.stem));
    return el("div", { class: "q", "data-qid": item.id }, [
      el("div", { class: "q-head" }, [el("span", { class: "q-id", text: item.id }), stem]),
      el("div", { class: "q-form", text: item.form }),
      renderBody(item),
      el("div", { class: "err", "data-err": item.id }),
    ]);
  }

  // ---------- pages ----------
  function renderIntro(sv) {
    const card = el("section", { class: "card page", "data-page": "0" }, [el("h1", { text: sv.title })]);
    sv.intro.forEach(function (p) { card.appendChild(el("p", { text: p })); });
    card.appendChild(el("p", { class: "contact", text: sv.contact_prefix + " " + state.contact }));
    card.appendChild(el("div", { class: "nav" }, [el("div", { class: "nav-right" },
      [el("button", { type: "button", class: "btn primary", text: "시작하기", onclick: function () { go(1); } })])]));
    return card;
  }

  function renderSection(sec, index, total) {
    const card = el("section", { class: "card page", "data-page": String(index), hidden: true }, [el("h2", { text: sec.title })]);
    if (sec.note) card.appendChild(el("p", { class: "note", text: sec.note }));
    sec.items.forEach(function (it) { card.appendChild(renderItem(it)); });
    const last = index === total;
    card.appendChild(el("div", { class: "nav" }, [
      el("button", { type: "button", class: "btn ghost", text: "이전", onclick: function () { go(index - 1); } }),
      el("span", { class: "saved", "data-saved": "1" }),
      el("div", { class: "nav-right" }, [
        index > 1 ? el("button", { type: "button", class: "btn ghost", text: "임시 저장", onclick: function () { saveDraft(true); } }) : null,
        el("button", { type: "button", class: "btn primary", text: last ? "제출" : "다음",
          onclick: function () { last ? submit() : go(index + 1); } }),
      ]),
    ]));
    return card;
  }

  function render(sv) {
    document.getElementById("survey-title").textContent = sv.title;
    document.title = sv.title;
    app.textContent = "";
    app.appendChild(renderIntro(sv));
    sv.sections.forEach(function (sec, i) { app.appendChild(renderSection(sec, i + 1, sv.sections.length)); });
    app.addEventListener("change", onChange);
    app.addEventListener("input", function (e) { if (e.target.dataset.num) checkNumber(e.target, false); });
  }

  // ---------- dynamic behaviour ----------
  function onChange(e) {
    const t = e.target;
    if (t.dataset.num) checkNumber(t, true);
    if (t.dataset.consent) state.consented = t.checked;
    refreshBoxes();
    // Choosing the option that opens a box moves the cursor there.
    if ((t.type === "radio" || t.type === "checkbox") && t.checked) {
      const box = Array.from(t.closest(".opts").querySelectorAll(":scope > .sub"))
        .find(function (b) { return b.dataset.for === t.value; });
      if (box) box.querySelector("input").focus();
    }
  }

  // Enable each value box only while its option is chosen (per option group).
  function refreshBoxes() {
    app.querySelectorAll(".opts").forEach(function (group) {
      const chosen = new Set();
      group.querySelectorAll(":scope > .opt input:checked").forEach(function (i) { chosen.add(i.value); });
      group.querySelectorAll(":scope > .sub").forEach(function (box) {
        const on = chosen.has(box.dataset.for);
        box.classList.toggle("off", !on);
        box.querySelectorAll("input").forEach(function (i) {
          i.disabled = !on;
          if (!on && i.dataset.num) box.closest(".q").querySelector(".err").textContent = "";
        });
      });
    });
  }

  // Returns an error message for a number input or "" when fine/empty.
  function numberError(input) {
    if (input.value === "" && !input.validity.badInput) return "";
    const v = Number(input.value);
    if (input.validity.badInput || !isFinite(v)) return "숫자를 입력해 주세요.";
    const min = input.min === "" ? -Infinity : Number(input.min);
    const max = input.max === "" ? Infinity : Number(input.max);
    const step = input.step === "any" || input.step === "" ? 0 : Number(input.step);
    if (v < min || v > max || (step > 0 && Math.abs(v / step - Math.round(v / step)) > 1e-9)) {
      if (max === Infinity) return "0 이상의 숫자를 입력해 주세요.";
      return step + " 단위로 " + min + "~" + max + " 사이 값을 입력해 주세요.";
    }
    return "";
  }

  function checkNumber(input, show) {
    const msg = numberError(input);
    const q = input.closest(".q");
    if (show || !msg) q.querySelector(".err").textContent = msg;
    return msg === "";
  }

  // ---------- collecting answers ----------
  // Boxes of unchosen options are disabled and never saved or submitted.
  function visible(node) {
    return !node.disabled;
  }

  function collect() {
    const a = {};
    state.survey.sections.forEach(function (sec) {
      sec.items.forEach(function (it) {
        const q = app.querySelector('[data-qid="' + it.id + '"]');
        q.querySelectorAll("input[type=radio]:checked").forEach(function (r) {
          a[r.name] = it.type === "scale5" ? Number(r.value) : r.value;
        });
        if (it.type === "multi") {
          const vals = Array.from(q.querySelectorAll("input[type=checkbox]:checked")).map(function (c) { return c.value; });
          if (vals.length) a[it.id] = vals;
        }
        q.querySelectorAll("[data-key]").forEach(function (f) {
          if (!visible(f)) return;
          const key = f.dataset.key;
          if (f.dataset.consent) { if (f.checked) a[key] = true; return; }
          if (f.dataset.num) { if (f.value !== "" && numberError(f) === "") a[key] = Number(f.value); return; }
          if (f.value.trim() !== "") a[key] = f.value;
        });
      });
    });
    return a;
  }

  function fill(answers) {
    Object.entries(answers || {}).forEach(function ([key, val]) {
      const vals = [].concat(val).map(String);
      app.querySelectorAll('input[name="' + key + '"]').forEach(function (r) { r.checked = vals.includes(r.value); });
      app.querySelectorAll('[data-key="' + key + '"]').forEach(function (f) {
        if (f.dataset.consent) { f.checked = val === true; state.consented = val === true; }
        else f.value = String(val);
      });
    });
    refreshBoxes();
  }

  // ---------- page checks ----------
  function pageNumbersOk(index) {
    let ok = true;
    app.querySelectorAll('[data-page="' + index + '"] [data-num]').forEach(function (f) {
      if (visible(f) && !checkNumber(f, true)) ok = false;
    });
    return ok;
  }

  function orderBroken(a) {
    const has = function (k) { return typeof a[k] === "number"; };
    if (has("D1") && has("D2") && !(a.D1 > a.D2)) return true;
    if (has("D2") && has("D3") && !(a.D2 >= a.D3)) return true;
    if (has("D1") && has("D3") && !(a.D1 > a.D3)) return true;
    return false;
  }

  async function orderOk(a) {
    if (!orderBroken(a)) return true;
    const sig = [a.D1, a.D2, a.D3].join("|");
    if (state.orderAck === sig) return true;
    app.querySelector('[data-err="D1"]').textContent = state.survey.order_warning_text;
    const keep = await ask(state.survey.order_warning_text + ".\n입력하신 값 그대로 제출할까요?", "그대로 진행", "고치기");
    if (keep) state.orderAck = sig;
    return keep;
  }

  // Same rule as survey.UnansweredList on the server: empty objective units
  // ("B2"), chosen options whose number box is empty ("E2 값") and chosen
  // "기타" without its text ("F1 기타 내용").
  function unanswered(a) {
    const out = [];
    const otherEmpty = function (it, key) {
      return !!it.other && [].concat(a[key]).includes(it.other) && a[key + "_other"] === undefined;
    };
    state.survey.sections.forEach(function (sec) {
      sec.items.forEach(function (it) {
        if (!it.objective || it.type === "consent") return;
        if (a[it.id] === undefined) { out.push(it.id); return; }
        const opens = it.type === "need_number" ? a[it.id] === it.options[0]
          : !!(it.number_for && it.number_for[a[it.id]] !== undefined);
        if (opens && a[it.id + "_value"] === undefined) out.push(it.id + " 값");
        if (otherEmpty(it, it.id)) out.push(it.id + " 기타 내용");
      });
    });
    return out;
  }

  async function canLeave(from, to) {
    if (to < from || from === 0) return true;
    if (!pageNumbersOk(from)) return false;
    if (from === 1 && !state.consented) {
      app.querySelector('[data-err="A6"]').textContent = "개인정보 수집·이용에 동의해 주시면 다음으로 넘어갈 수 있습니다.";
      return false;
    }
    app.querySelector('[data-err="A6"]').textContent = "";
    const dIndex = state.survey.sections.findIndex(function (s) { return s.id === "D"; }) + 1;
    if (from === dIndex) return orderOk(collect());
    return true;
  }

  async function go(index) {
    const total = state.survey.sections.length;
    if (index < 0 || index > total) return;
    if (!(await canLeave(state.page, index))) return;
    if (state.page >= 1 && state.consented) saveDraft(false);
    state.page = index;
    app.querySelectorAll(".page").forEach(function (p) { p.hidden = Number(p.dataset.page) !== index; });
    const prog = document.getElementById("progress");
    prog.hidden = index === 0;
    document.getElementById("progress-label").textContent = index + " / " + total;
    document.getElementById("progress-bar").style.width = (100 * index / total) + "%";
    window.scrollTo(0, 0);
  }

  // ---------- local draft and delivery ----------
  const CFG = window.SURVEY_CONFIG || {};
  const DRAFT = "jeju-lowsalt-survey-draft";

  function showSaved(text) {
    app.querySelectorAll("[data-saved]").forEach(function (s) { s.textContent = text; });
  }

  // The draft never leaves this browser.
  function saveDraft(manual) {
    if (!state.consented) return;
    try {
      localStorage.setItem(DRAFT, JSON.stringify(collect()));
      const t = new Date();
      showSaved("이 컴퓨터에 임시 저장됨 " + String(t.getHours()).padStart(2, "0") + ":" + String(t.getMinutes()).padStart(2, "0"));
    } catch (e) {
      if (manual) showSaved("저장하지 못했습니다");
    }
  }

  function clearDraft() {
    try { localStorage.removeItem(DRAFT); } catch (e) { /* private mode */ }
  }

  async function submit() {
    const total = state.survey.sections.length;
    if (!pageNumbersOk(total)) return;
    for (let p = 1; p <= total; p++) {
      if (!pageNumbersOk(p)) { go(p); return; }
    }
    const a = collect();
    if (!a.A6) { await go(1); return; }
    if (!(await orderOk(a))) {
      const dIndex = state.survey.sections.findIndex(function (s) { return s.id === "D"; }) + 1;
      state.page = 0; // skip leave-checks when jumping back
      go(dIndex);
      return;
    }
    if (!a.A5_name || !a.A5_org) {
      await go(1);
      app.querySelector('[data-err="A5"]').textContent = "성명과 소속을 적어 주세요.";
      return;
    }
    const left = unanswered(a);
    if (left.length > 0) {
      const yes = await ask("답하지 않은 문항 " + left.length + "개\n" + left.join(", ") + "\n이대로 제출할까요?", "제출", "돌아가기");
      if (!yes) return;
    }
    deliver(a);
  }

  // A tab may have been opened before the collector URL was published or changed.
  function refreshConfig() {
    return new Promise(function (resolve) {
      const s = document.createElement("script");
      s.src = "config.js?t=" + Date.now();
      s.onload = s.onerror = function () { resolve(); };
      setTimeout(resolve, 5000);
      document.head.appendChild(s);
    });
  }

  async function deliver(a) {
    await refreshConfig();
    const endpoint = (window.SURVEY_CONFIG || CFG).endpoint || CFG.endpoint;
    const record = { survey: "jeju-lowsalt-stage", submitted_at: new Date().toISOString(), answers: a };
    const text = JSON.stringify(record, null, 2);
    if (endpoint) {
      try {
        const res = await fetch(endpoint, { method: "POST", credentials: "omit",
          headers: { "Content-Type": "text/plain;charset=utf-8" }, body: text });
        const body = await res.json();
        if (body.ok) { clearDraft(); return showDone(); }
      } catch (e) { /* fall through to the file route */ }
    }
    showFile(text, a.A5_name);
  }

  function finish(children) {
    document.getElementById("progress").hidden = true;
    document.getElementById("modal").hidden = true;
    app.textContent = "";
    app.appendChild(el("section", { class: "card done" }, children));
    window.scrollTo(0, 0);
  }

  function showDone() {
    finish([el("h1", { text: "제출이 완료되었습니다." }),
      el("p", { class: "muted", text: "바쁘신 가운데 응답해 주셔서 감사합니다." })]);
  }

  // No collector: the respondent sends the answers back as a mail attachment.
  function showFile(text, name) {
    const fileName = "저염분설문_응답_" + String(name).replace(/[^0-9A-Za-z가-힣]/g, "") + ".json";
    const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    const area = el("textarea", { rows: "6", readonly: true, "aria-label": "응답 내용" });
    area.value = text;
    const copied = el("p", { class: "muted", text: "" });
    finish([el("h1", { text: "마지막 한 단계가 남았습니다." }),
      el("p", { text: "① 아래 단추로 응답 파일을 내려받아 주세요." }),
      el("p", {}, [el("a", { class: "btn primary", href: url, download: fileName, text: "응답 파일 내려받기" })]),
      el("p", { text: "② 링크를 받으신 메일에 회신하면서 내려받은 파일(" + fileName + ")을 첨부해 보내 주세요." }),
      el("p", { class: "muted", text: "파일이 내려받아지지 않으면 아래 내용을 복사해 회신 본문에 붙여 주세요." }),
      area,
      el("p", {}, [el("button", { type: "button", class: "btn ghost", text: "내용 복사", onclick: function () {
        area.select();
        navigator.clipboard.writeText(text).then(function () { copied.textContent = "복사했습니다."; });
      } })]),
      copied]);
  }

  async function start() {
    try {
      const res = await fetch("questions.json", { cache: "no-cache" });
      state.survey = await res.json();
      state.contact = CFG.contact || "";
      render(state.survey);
      let draft = {};
      try { draft = JSON.parse(localStorage.getItem(DRAFT) || "{}"); } catch (e) { draft = {}; }
      fill(draft);
    } catch (e) {
      app.textContent = "설문을 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요.";
    }
  }

  start();
})();
