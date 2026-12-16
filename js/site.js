"use strict";
const config = window.siteConfig;
const one = (selector, root = document) => root.querySelector(selector);
const all = (selector, root = document) =>
  Array.from(root.querySelectorAll(selector));
const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
function fill(selector, value) {
  all(selector).forEach((node) => {
    node.textContent = value;
  });
}
const page = config.pages?.[document.body.dataset.pageKey] || {};
document.title = (page.title || document.body.dataset.page) + " | " + config.tabName;
const description = one('meta[name="description"]');
if (description) description.content = page.description ?? config.description ?? description.content;
one('link[rel="icon"]').href = config.favicon;
all("[data-logo]").forEach((image) => {
  image.src = config.logo;
});
fill("[data-name]", config.name);
fill("[data-cookie-key]", config.cookieStorageKey || "site-policy-v1");
fill("[data-year]", new Date().getFullYear());
fill("[data-footer]", config.footer);
fill("[data-disclaimer]", config.disclaimer);
fill("[data-address]", config.address);
fill("[data-collab-title]", config.collaboration.title);
fill("[data-collab-text]", config.collaboration.text);
all("[data-email]").forEach((link) => {
  link.textContent = config.email;
  link.href = "mailto:" + config.email;
});
all("[data-link]").forEach((link) => {
  const configured = config.links[link.dataset.link];
  if (!configured) return;
  const destination = new URL(configured, document.baseURI);
  if (link.dataset.anchor) destination.hash = link.dataset.anchor;
  const currentPath = location.pathname.replace(/\/index\.html$/, "/");
  const targetPath = destination.pathname.replace(/\/index\.html$/, "/");
  link.href = destination.origin === location.origin && currentPath === targetPath && destination.hash
    ? destination.hash
    : destination.href;
});
const menu = one("#menu");
const toggle = one(".burger");
const header = one("header");
const menuLinks = all(".menu-links a, .menu-service-link", menu);
function updateMenuCurrent() {
  const normalizePath = (path) => path.replace(/\/index\.html$/, "/");
  for (const link of menuLinks) {
    const destination = new URL(link.href);
    const current = destination.origin === location.origin &&
      normalizePath(destination.pathname) === normalizePath(location.pathname) &&
      destination.hash === location.hash;
    if (current) link.setAttribute("aria-current", destination.hash ? "location" : "page");
    else link.removeAttribute("aria-current");
  }
}
updateMenuCurrent();
window.addEventListener("hashchange", updateMenuCurrent);
let menuScrollY = 0;
function setMenu(open, restoreFocus = false) {
  if (open === !menu.hidden) return;
  if (open) {
    menuScrollY = window.scrollY;
    document.body.style.setProperty("--menu-scroll-top", `${-menuScrollY}px`);
    updateMenuCurrent();
  }
  menu.hidden = !open;
  document.body.classList.toggle("menu-open", open);
  toggle.setAttribute("aria-expanded", String(open));
  toggle.setAttribute("aria-label", open ? "Close navigation" : "Open navigation");
  for (const node of [one("main"), one("footer"), one(".cookie"), one(".desktop", header), one(".header-cta", header), one(".skip")]) {
    if (node) node.inert = open;
  }
  if (open) {
    menu.scrollTop = 0;
    one("a", menu).focus({ preventScroll: true });
  }
  else {
    document.body.style.removeProperty("--menu-scroll-top");
    window.scrollTo({ top: menuScrollY, behavior: "instant" });
    if (restoreFocus) toggle.focus({ preventScroll: true });
  }
}
toggle.addEventListener("click", () => setMenu(menu.hidden, !menu.hidden));
menu.addEventListener("click", (event) => {
  if (event.target.closest("a")) setMenu(false, true);
});
one(".brand", header).addEventListener("click", () => {
  if (!menu.hidden) setMenu(false);
});
window.addEventListener("keydown", (event) => {
  if (menu.hidden) return;
  if (event.key === "Escape") setMenu(false, true);
  if (event.key !== "Tab") return;
  const first = one(".brand", header);
  const last = all("a[href]", menu).filter((link) => link.getClientRects().length).at(-1);
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
});
window.addEventListener("pageshow", (event) => {
  if (event.persisted && !menu.hidden) setMenu(false);
});
const cookie = one(".cookie");
const key = config.cookieStorageKey || "site-policy-v1";
try {
  cookie.hidden = localStorage.getItem(key) === "acknowledged";
} catch {
  cookie.hidden = false;
}
one("button", cookie).addEventListener("click", () => {
  try {
    localStorage.setItem(key, "acknowledged");
  } catch {}
  cookie.hidden = true;
});
one(".reset")?.addEventListener("click", () => {
  try {
    localStorage.removeItem(key);
  } catch {}
  cookie.hidden = false;
  one("button", cookie).focus();
});
const observer = new IntersectionObserver(
  (entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add("reveal");
        observer.unobserve(entry.target);
      }
    });
  },
  { threshold: 0.07 },
);
all(".section").forEach((section) => observer.observe(section));
const visibleMotion = new IntersectionObserver((entries) => {
  for (const entry of entries) entry.target.classList.toggle("motion-rest", !entry.isIntersecting);
}, { rootMargin: "160px" });
all("main > section, .ticker, footer").forEach((section) => visibleMotion.observe(section));
const photos = all(".photo");
let ticking = false;
function positionPhotos() {
  for (const photo of photos) {
    const rect = photo.getBoundingClientRect();
    if (rect.bottom > 0 && rect.top < innerHeight) {
      const fraction = (innerHeight - rect.top) / (innerHeight + rect.height);
      photo.style.setProperty("--shift", -9 * fraction + "%");
    }
  }
  ticking = false;
}
window.addEventListener(
  "scroll",
  () => {
    if (!reduced.matches && !ticking && photos.length) {
      ticking = true;
      requestAnimationFrame(positionPhotos);
    }
  },
  { passive: true },
);
const form = one("form");
if (form) {
  form.action = config.form.endpoint;
  const options = one("fieldset > div", form);
  const choice = one("label", options);
  options.replaceChildren(...config.form.services.map((service) => {
    const label = choice.cloneNode(true);
    one("input", label).value = service;
    one("span", label).textContent = service;
    return label;
  }));
  all(".plan").forEach((link) =>
    link.addEventListener("click", () => {
      if (
        !form.elements.message.value ||
        form.elements.message.dataset.prefill === form.elements.message.value
      ) {
        const message =
          "I’m interested in the " + link.dataset.plan + " package. ";
        form.elements.message.value = message;
        form.elements.message.dataset.prefill = message;
      }
    }),
  );
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = one('button[type="submit"]', form);
    if (button.disabled || !form.reportValidity()) return;
    const status = one(".status", form);
    button.disabled = true;
    form.setAttribute("aria-busy", "true");
    status.textContent = config.form.pending;
    try {
      const response = await fetch(form.action, {
        method: "POST",
        body: new FormData(form),
        headers: { Accept: "application/json" },
      });
      if (
        !(response.headers.get("content-type") || "").includes(
          "application/json",
        )
      )
        throw new Error();
      const data = await response.json();
      if (!response.ok || data.ok !== true) throw new Error(data.error || "");
      status.textContent = config.form.success;
      form.reset();
    } catch {
      status.textContent = config.form.error + " ";
      const emailLink = document.createElement("a");
      emailLink.href = "mailto:" + config.email;
      emailLink.textContent = config.email;
      status.append(emailLink);
    } finally {
      button.disabled = false;
      form.removeAttribute("aria-busy");
    }
  });
}
document.addEventListener("click", (event) => {
  const link = event.target.closest("a[href]");
  if (
    !link ||
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey ||
    link.target ||
    reduced.matches
  )
    return;
  const destination = new URL(link.href);
  if (
    destination.origin !== location.origin ||
    !destination.pathname.endsWith(".html") ||
    destination.pathname === location.pathname ||
    (location.pathname.endsWith("/") &&
      destination.pathname === location.pathname + "index.html")
  )
    return;
  event.preventDefault();
  document.body.classList.add("leaving");
  setTimeout(() => location.assign(destination.href), 225);
});
window.addEventListener("pageshow", () =>
  document.body.classList.remove("leaving"),
);
all(".workbench").forEach((bench) => {
  const choices = all(".option", bench);
  const scenes = all(".bench-backdrop", bench);
  const copy = one(".sample-copy", bench);
  let requested = choices[0];
  const warmScenes = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    warmScenes.disconnect();
    scenes.forEach((image) => {
      image.loading = "eager";
      image.decode().catch(() => {});
    });
  }, { rootMargin: "480px" });
  warmScenes.observe(bench);
  choices.forEach((choice) =>
    choice.addEventListener("click", async () => {
      requested = choice;
      if (choice.getAttribute("aria-pressed") === "true") return;
      const next = scenes.find((scene) => scene.dataset.scene === choice.dataset.scene);
      if (!next.complete || !next.naturalWidth) {
        next.loading = "eager";
        try { await next.decode(); } catch { return; }
      }
      if (requested !== choice) return;
      scenes.forEach((scene) => {
        scene.classList.toggle("scene-current", scene.dataset.scene === choice.dataset.scene);
      });
      choices.forEach((item) =>
        item.setAttribute("aria-pressed", String(item === choice)),
      );
      one("h3", copy).textContent = choice.dataset.title;
      one("p", copy).textContent = choice.dataset.copy;
      if (!reduced.matches)
        copy.animate(
          [
            { opacity: 0, transform: "translateY(6px)" },
            { opacity: 1, transform: "none" },
          ],
          { duration: 240 },
        );
    }),
  );
});
function runWhenVisible(element, delay, step) {
  let timer;
  let visible = false;
  function schedule() {
    clearInterval(timer);
    if (visible && !document.hidden && !reduced.matches)
      timer = setInterval(step, delay);
  }
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    schedule();
  }).observe(element);
  reduced.addEventListener("change", schedule);
  document.addEventListener("visibilitychange", schedule);
  return schedule;
}
const gallery = one(".gallery");
if (gallery) {
  const pairs = all(".tile", gallery).map((tile) => all("img", tile));
  Promise.all(pairs.flat().map((image) => image.decode()))
    .then(() => {
      runWhenVisible(gallery, 3000, () => {
        const alternate = gallery.classList.toggle("show-alternates");
        pairs.forEach(([first, second]) => {
          first.setAttribute("aria-hidden", String(alternate));
          second.setAttribute("aria-hidden", String(!alternate));
        });
      });
    })
    .catch(() => {
      gallery.classList.remove("show-alternates");
    });
}
const cube = one(".cube");
if (cube) {
  const sizeCube = () => {
    cube.style.setProperty("--depth", cube.offsetWidth / 2 + "px");
    cube.style.setProperty("--half-height", cube.offsetHeight / 2 + "px");
  };
  new ResizeObserver(sizeCube).observe(cube);
  sizeCube();
  const prepareCube = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    prepareCube.disconnect();
    const faces = all("img", cube);
    Promise.all(faces.map((face) => {
      face.loading = "eager";
      return face.decode();
    })).then(() => {
      let turn = 0;
      runWhenVisible(cube, 3700, () => {
        turn -= 90;
        cube.style.setProperty("--turn", turn + "deg");
      });
    }).catch(() => {});
  }, { rootMargin: "480px" });
  prepareCube.observe(cube);
}
function paintHeading(heading) {
  if (reduced.matches) return;
  const ink = document.createElement("span");
  ink.className = "heading-ink";
  ink.append(...heading.childNodes);
  const brush = document.createElement("i");
  brush.className = "drawing-brush";
  brush.setAttribute("aria-hidden", "true");
  heading.append(ink, brush);
  const width = ink.offsetWidth;
  const height = ink.offsetHeight;
  const lines = Math.max(
    1,
    Math.round(
      height / (parseFloat(getComputedStyle(heading).lineHeight) || height),
    ),
  );
  const line = height / lines;
  const duration = lines * 1750;
  let start;
  function draw(now) {
    start ??= now;
    const progress = (now - start) / duration;
    if (progress >= 1 || reduced.matches || document.hidden) {
      ink.replaceWith(...ink.childNodes);
      brush.remove();
      return;
    }
    const phase = progress * lines;
    const row = Math.floor(phase);
    const t = phase - row;
    const x = -9 + (width + 26) * t;
    const top = row === 0 ? -4 : row * line;
    const bottom = (row + 1) * line + 3;
    const edge = [0, 3, -2, 4, -4, 2, -3, 3, 0].map(
      (ridge, i) => x + ridge + "px " + (top + ((bottom - top) * i) / 8) + "px",
    );
    ink.style.clipPath =
      "polygon(-6px -6px,calc(100% + 6px) -6px,calc(100% + 6px) " +
      top +
      "px," +
      edge.join(",") +
      ",-6px " +
      bottom +
      "px)";
    brush.style.transform =
      "translate(" +
      x +
      "px," +
      (row * line + line * 0.68 + Math.sin(t * 20) * line * 0.09) +
      "px) rotate(" +
      (-9 + Math.sin(t * 15) * 8) +
      "deg)";
    requestAnimationFrame(draw);
  }
  ink.style.clipPath = "inset(0 100% 0 0)";
  requestAnimationFrame(draw);
}
const brushObserver = new IntersectionObserver(
  (entries) => {
    entries.forEach(({ target, isIntersecting }) => {
      if (!isIntersecting) return;
      brushObserver.unobserve(target);
      paintHeading(target);
      target.classList.remove("brush-queued");
    });
  },
  { threshold: 0.25 },
);
all("main h1, main h2").forEach((heading) => {
  heading.classList.add("brush", "brush-queued");
  brushObserver.observe(heading);
});
all(".accordion details").forEach((details) => {
  const summary = one("summary", details);
  const content = document.createElement("div");
  content.className = "accordion-content";
  content.append(...Array.from(details.childNodes).filter((node) => node !== summary));
  details.append(content);
  let motion;
  let contentMotion;
  let expanding = details.open;
  content.inert = !expanding;
  function finish() {
    details.open = expanding;
    motion?.cancel();
    contentMotion?.cancel();
    motion = contentMotion = undefined;
    details.classList.remove("is-closing");
    content.inert = !expanding;
  }
  summary.addEventListener("click", (event) => {
    if (reduced.matches || typeof details.animate !== "function") {
      if (motion) finish();
      return;
    }
    event.preventDefault();
    expanding = !(motion ? expanding : details.open);
    details.classList.toggle("is-closing", !expanding);
    content.inert = !expanding;
    if (motion) {
      motion.reverse();
      contentMotion.reverse();
      return;
    }
    details.open = true;
    const borderHeight = details.offsetHeight - details.clientHeight;
    const closedHeight = summary.getBoundingClientRect().height + borderHeight;
    const openHeight = details.getBoundingClientRect().height;
    const timing = {
      duration: 460,
      easing: "cubic-bezier(.4,0,.2,1)",
      fill: "both",
    };
    motion = details.animate(
      [{ height: closedHeight + "px" }, { height: openHeight + "px" }],
      timing,
    );
    contentMotion = content.animate(
      [{ opacity: 0, transform: "translateY(-5px)" }, { opacity: 1, transform: "translateY(0)" }],
      timing,
    );
    if (!expanding) {
      for (const animation of [motion, contentMotion]) {
        animation.pause();
        animation.currentTime = timing.duration;
        animation.reverse();
      }
    }
    const heightAnimation = motion;
    heightAnimation.onfinish = () => {
      if (motion === heightAnimation) finish();
    };
  });
  details.addEventListener("toggle", () => {
    if (motion) return;
    expanding = details.open;
    content.inert = !expanding;
  });
  reduced.addEventListener("change", () => {
    if (reduced.matches && motion) finish();
  });
});
const compareControl = one(".review-stage input");
compareControl?.addEventListener("input", () => {
  compareControl.parentElement.style.setProperty(
    "--value",
    compareControl.value + "%",
  );
});
const topics = all(".policy-topics section[id]");
if (topics.length) {
  const toc = all(".policy-nav a");
  const observer = new IntersectionObserver(
    (entries) => {
      const current = entries.find((entry) => entry.isIntersecting);
      if (!current) return;
      toc.forEach((link) => {
        if (link.hash === "#" + current.target.id)
          link.setAttribute("aria-current", "location");
        else link.removeAttribute("aria-current");
      });
    },
    { rootMargin: "-15% 0px -55%" },
  );
  topics.forEach((topic) => observer.observe(topic));
}
const collaborationText = one("[data-collab-text]");
if (collaborationText && collaborationText.textContent.length > 230) {
  const more = document.createElement("button");
  more.type = "button";
  more.className = "more-brief";
  collaborationText.id = "partnership-details";
  collaborationText.classList.add("is-short");
  more.setAttribute("aria-controls", collaborationText.id);
  more.setAttribute("aria-expanded", "false");
  more.textContent = "Read full invitation";
  more.addEventListener("click", () => {
    const shortened = collaborationText.classList.toggle("is-short");
    more.setAttribute("aria-expanded", String(!shortened));
    more.textContent = shortened ? "Read full invitation" : "Show less";
  });
  collaborationText.after(more);
}

const deck = one(".note-deck");
if (deck) {
  const notes = all(".brief-note", deck);
  let current = 0;
  let startX, startY;
  function showNote(step) {
    current = (current + step + notes.length) % notes.length;
    notes.forEach((note, i) => {
      const slot = (i - current + notes.length) % notes.length;
      note.dataset.slot = slot;
      note.setAttribute("aria-hidden", String(slot !== 0));
    });
    one(".note-status").textContent = notes[current].innerText;
  }
  all("[data-note-step]").forEach(button => {
    button.addEventListener("click", () => showNote(Number(button.dataset.noteStep)));
  });
  deck.addEventListener("pointerdown", event => {
    if (!event.isPrimary || event.button !== 0) return;
    startX = event.clientX;
    startY = event.clientY;
    deck.setPointerCapture(event.pointerId);
  });
  deck.addEventListener("pointercancel", () => { startX = undefined; });
  deck.addEventListener("pointerup", event => {
    if (startX === undefined) return;
    const dx = event.clientX - startX;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(event.clientY - startY)) showNote(dx < 0 ? 1 : -1);
    startX = undefined;
  });
  showNote(0);
}

const audienceProfiles = all(".audience-person");
audienceProfiles.forEach((profile) => {
  profile.addEventListener("click", () => {
    audienceProfiles.forEach((item) => item.setAttribute("aria-pressed", String(item === profile)));
  });
});
