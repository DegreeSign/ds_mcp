/* Showcase behaviour for @degreesign/mcp. */
(() => {
    "use strict";

    const pick = (selector, root = document) => root.querySelector(selector);
    const pickAll = (selector, root = document) =>
        Array.from(root.querySelectorAll(selector));

    /* Two solved exchanges, captured from the harness. */
    const steps = [
        {
            label: "Refused",
            method: "POST /mcp",
            status: "200 · -32602",
            note: "A paid tool without a key is rejected before any debit.",
            body: {
                jsonrpc: "2.0",
                id: 7,
                error: {
                    code: -32602,
                    message: "lookup needs an api key",
                },
            },
        },
        {
            label: "Challenged",
            method: "POST /credits/pack",
            status: "402 · payment required",
            note: "Payment-Required and WWW-Authenticate carry the same challenge.",
            body: {
                x402Version: 2,
                accepts: [{
                    scheme: "exact",
                    network: "lnbtc:000000000019d6689c085ae165831e93",
                    asset: "BTC",
                    amount: "21000",
                    maxTimeoutSeconds: 300,
                    extra: {
                        assetTransferMethod: "bolt11",
                        credits: 20,
                    },
                }],
                extensions: {
                    credits: 20,
                    expiresAt: 1796225031000,
                },
            },
        },
        {
            label: "Settled",
            method: "POST /credits/pack",
            status: "200 · payment-signature",
            note: "One key and one grant line are written before the reply.",
            body: {
                credits: 20,
                key: "mcp_KQ2V7ZR4XW8ND3PM5TAH6YBC",
                hmac: "9f1c4b2d6a8e0c3f5b7d9a1e2c4b6d8f",
            },
        },
        {
            label: "Priced",
            method: "POST /mcp",
            status: "200 · 2 credits",
            note: "The debit is already in the ledger when the handler runs.",
            body: {
                jsonrpc: "2.0",
                id: 8,
                result: {
                    content: [{
                        type: "text",
                        text: "{\"record\":\"a-42\"}",
                    }],
                    _meta: {
                        price: { credits: 2 },
                        requiresPayment: true,
                    },
                },
            },
        },
    ];

    const view = {
        thread: pick(".thread"),
        status: pick(".demo_status"),
        badge: pick(".demo_badge"),
        speed: pick(".demo_speed"),
        progress: pick(".demo_progress"),
        run: pick("[data-demo-run]"),
        stop: pick("[data-demo-stop]"),
        reset: pick("[data-demo-reset]"),
    };

    const empty = view.thread ? pick(".thread_empty", view.thread) : null;

    let
        runId = 0,
        timer = 0,
        index = 0,
        stopped = false;

    const setStatus = (text) => {
        if (view.status) view.status.textContent = text;
    };

    const setProgress = (done) => {
        if (view.progress) {
            view.progress.hidden = false;
            view.progress.value = done;
        }
        if (view.speed) view.speed.textContent = `${done} of ${steps.length}`;
    };

    const clearThread = () => {
        if (!view.thread) return;
        for (const entry of pickAll(".entry", view.thread)) entry.remove();
        if (empty) {
            empty.hidden = false;
            view.thread.appendChild(empty);
        }
    };

    const addEntry = (step) => {
        if (!view.thread) return;
        if (empty) empty.hidden = true;

        const article = document.createElement("article");
        article.className = "entry";

        const head = document.createElement("div");
        head.className = "entry_head";

        const label = document.createElement("span");
        label.className = "entry_method";
        label.textContent = step.method;

        const state = document.createElement("span");
        state.className = "entry_status";
        state.textContent = step.status;

        head.appendChild(label);
        head.appendChild(document.createTextNode(` · ${step.label}`));
        head.appendChild(state);

        const code = document.createElement("pre");
        code.className = "entry_code";
        code.textContent = JSON.stringify(step.body, null, 2);

        const note = document.createElement("p");
        note.className = "entry_note";
        note.textContent = step.note;

        article.appendChild(head);
        article.appendChild(code);
        article.appendChild(note);
        view.thread.appendChild(article);
        view.thread.scrollTop = view.thread.scrollHeight;
    };

    const stop = () => {
        stopped = true;
        runId += 1;
        clearTimeout(timer);
        if (view.run) view.run.disabled = false;
        if (view.stop) view.stop.hidden = true;
        setStatus(`Stopped at step ${Math.min(index, steps.length)} of ${steps.length}.`);
    };

    const reset = () => {
        runId += 1;
        clearTimeout(timer);
        stopped = false;
        index = 0;
        if (view.progress) {
            view.progress.value = 0;
            view.progress.hidden = true;
        }
        if (view.speed) view.speed.textContent = `0 of ${steps.length}`;
        if (view.badge) view.badge.textContent = "idle";
        if (view.run) view.run.disabled = false;
        if (view.stop) view.stop.hidden = true;
        clearThread();
        setStatus("Idle. Nothing sent.");
    };

    const next = (mine) => {
        if (mine !== runId || stopped) return;
        if (index >= steps.length) {
            if (view.run) view.run.disabled = false;
            if (view.stop) view.stop.hidden = true;
            if (view.badge) view.badge.textContent = "done";
            setStatus(`Finished. 20 credits bought, one call charged 2.`);
            return;
        }

        const step = steps[index];
        addEntry(step);
        index += 1;
        setProgress(index);
        if (view.badge) view.badge.textContent = step.label.toLowerCase();
        setStatus(`Step ${index}: ${step.label}.`);

        const wait = window.matchMedia("(prefers-reduced-motion: reduce)").matches
            ? 60
            : 620;
        timer = window.setTimeout(() => next(mine), wait);
    };

    const start = () => {
        reset();
        stopped = false;
        runId += 1;
        if (view.run) view.run.disabled = true;
        if (view.stop) view.stop.hidden = false;
        setStatus("Sending the unsigned call...");
        const mine = runId;
        timer = window.setTimeout(() => next(mine), 220);
    };

    if (view.run) view.run.addEventListener("click", start);
    if (view.stop) view.stop.addEventListener("click", stop);
    if (view.reset) view.reset.addEventListener("click", reset);

    /* Copy buttons, with a file:// fallback. */
    const copyText = async (text) => {
        try {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                await navigator.clipboard.writeText(text);
                return true;
            }
        } catch {
            /* fall through to the textarea path */
        }

        try {
            const box = document.createElement("textarea");
            box.value = text;
            box.setAttribute("readonly", "readonly");
            box.className = "copy_box";
            document.body.appendChild(box);
            box.select();
            const done = document.execCommand("copy");
            box.remove();
            return done;
        } catch {
            return false;
        }
    };

    for (const button of pickAll("[data-copy]")) {
        button.addEventListener("click", async () => {
            const text = button.getAttribute("data-copy") || "";
            const ok = await copyText(text);
            const before = button.textContent;
            button.textContent = ok ? "Copied" : "Copy failed";
            button.disabled = true;
            window.setTimeout(() => {
                button.textContent = before;
                button.disabled = false;
            }, 1800);
        });
    }

    /* Section menu tracking. */
    const links = pickAll(".menu_link");
    const sections = links
        .map(link => {
            const id = (link.getAttribute("href") || "").slice(1);
            const section = id ? document.getElementById(id) : null;
            return section ? { link, section } : null;
        })
        .filter(Boolean);

    const activate = (link) => {
        for (const item of links)
            item.classList.toggle("menu_link_active", item === link);
    };

    if ("IntersectionObserver" in window && sections.length) {
        const seen = new Map();
        const observer = new IntersectionObserver((entries) => {
            for (const entry of entries) seen.set(entry.target, entry);
            let best = null;
            for (const [section, entry] of seen) {
                if (!entry.isIntersecting) continue;
                if (!best || entry.intersectionRatio > best.ratio)
                    best = { section, ratio: entry.intersectionRatio };
            }
            if (!best) return;
            const found = sections.find(item => item.section === best.section);
            if (found) activate(found.link);
        }, { rootMargin: "-20% 0px -60% 0px", threshold: [0.05, 0.4, 0.8] });

        for (const { section } of sections) observer.observe(section);
    }

    /* Scroll reveal. */
    const reveals = pickAll(".reveal");
    if ("IntersectionObserver" in window && reveals.length) {
        for (const item of reveals) item.classList.add("reveal_off");

        const observer = new IntersectionObserver((entries) => {
            for (const entry of entries) {
                if (!entry.isIntersecting) continue;
                entry.target.classList.remove("reveal_off");
                observer.unobserve(entry.target);
            }
        }, { threshold: 0.12 });

        for (const item of reveals) observer.observe(item);
    }
})();
