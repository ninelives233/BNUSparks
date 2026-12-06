#!/usr/bin/env python3
"""Playwright UX-mechanics collector for the isolated BNU Sparks audit server.

Prerequisite: seed_audit.py has been run and the audit server is listening on
127.0.0.1:8765. Run from the repository root:

  python3 docs/frontend-audit/scripts/collect.py
  python3 docs/frontend-audit/scripts/collect.py --shots

Outputs raw JSON under scripts/out/raw/, summary.md under scripts/out/, and
(optionally) screenshots/contact sheets in the adjacent audit directories.
"""

import argparse
import json
import re
import sys
import time
import traceback
from concurrent.futures import ProcessPoolExecutor
from collections import Counter, defaultdict
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent
AUDIT_ROOT = ROOT.parent
OUT = ROOT / "out"
RAW = OUT / "raw"
SHOTS = AUDIT_ROOT / "screenshots"
SHEETS = AUDIT_ROOT / "contact-sheets"
for directory in (RAW, SHOTS, SHEETS):
    directory.mkdir(parents=True, exist_ok=True)

VIEWPORTS = [
    {"name": "390", "width": 390, "height": 844, "mobile": True},
    {"name": "768", "width": 768, "height": 1024, "mobile": False},
    {"name": "1280", "width": 1280, "height": 800, "mobile": False},
]
THEMES = ["warm", "dark"]
SHOT_COMBOS = [("1280", "warm"), ("390", "warm"), ("390", "dark")]
SHOT_ROUTE_NAMES = {
    "guest-home", "guest-plaza", "guest-course", "guest-file-pdf", "guest-search",
    "guest-qa", "guest-qa-answers", "user-profile", "user-upload", "admin-manage",
    "guest-login-modal", "user-appearance", "user-notification-drawer",
    "admin-custom-confirm", "mobile-nav-bottom", "mobile-nav-burger",
}


def slug(text):
    return re.sub(r"[^A-Za-z0-9_.-]+", "_", text)[:150]


def load_routes():
    path = ROOT / "routes.json"
    if not path.exists():
        raise SystemExit("routes.json missing; run seed_audit.py first")
    data = json.loads(path.read_text(encoding="utf-8"))
    if not data.get("routes"):
        raise SystemExit("routes.json contains no routes; run seed_audit.py first")
    return data


INPAGE_JS = r"""
() => {
  const VW = window.innerWidth;
  const VH = window.innerHeight;
  const maxItems = 80;

  function visible(el) {
    if (!el || !el.isConnected) return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.bottom >= 0 && r.right >= 0 && r.top <= VH && r.left <= VW;
  }
  function cssPath(el) {
    const parts = [];
    let cur = el;
    while (cur && cur.nodeType === 1 && parts.length < 5) {
      let part = cur.tagName.toLowerCase();
      if (cur.id) part += '#' + cur.id;
      const cls = Array.from(cur.classList || []).slice(0, 3);
      if (cls.length) part += '.' + cls.join('.');
      parts.unshift(part);
      cur = cur.parentElement;
    }
    return parts.join(' > ');
  }
  function label(el) {
    return (el.getAttribute('aria-label') || el.innerText || el.value || el.getAttribute('placeholder') || el.getAttribute('title') || '').replace(/\s+/g, ' ').trim().slice(0, 90);
  }
  function classList(el) { return Array.from(el.classList || []).slice(0, 8); }
  function rgba(input) {
    if (!input) return null;
    input = input.trim().toLowerCase();
    if (input === 'transparent') return [0, 0, 0, 0];
    function alphaValue(part) {
      if (part == null || part === '') return 1;
      const v = parseFloat(part);
      return /%/.test(part) ? v / 100 : v;
    }
    function splitColorBody(body) {
      let alpha = 1;
      const slash = body.split('/');
      if (slash.length > 1) alpha = alphaValue(slash[1]);
      const main = slash[0].trim();
      const parts = main.includes(',') ? main.split(',').map(x => x.trim()) : main.split(/\s+/);
      return { parts, alpha };
    }
    let m = input.match(/^rgba?\((.*)\)$/);
    if (m) {
      const parsed = splitColorBody(m[1]);
      const p = parsed.parts.map(x => parseFloat(x));
      return [p[0] || 0, p[1] || 0, p[2] || 0, parsed.parts.length > 3 ? alphaValue(parsed.parts[3]) : parsed.alpha];
    }
    m = input.match(/^oklch\((.*)\)$/);
    if (m) {
      const parsed = splitColorBody(m[1]);
      if (parsed.parts.length < 3) return null;
      const lp = parsed.parts[0];
      const cp = parsed.parts[1];
      const hp = parsed.parts[2];
      const L = /%/.test(lp) ? parseFloat(lp) / 100 : parseFloat(lp);
      const C = /%/.test(cp) ? parseFloat(cp) * 0.004 : parseFloat(cp);
      const hue = parseFloat(hp) * Math.PI / 180;
      const a = C * Math.cos(hue), b = C * Math.sin(hue);
      const l2 = L + 0.3963377774 * a + 0.2158037573 * b;
      const m2 = L - 0.1055613458 * a - 0.0638541729 * b;
      const s2 = L - 0.0894841775 * a - 1.2914855480 * b;
      const l = l2 * l2 * l2, mm = m2 * m2 * m2, ss = s2 * s2 * s2;
      function encode(v) {
        v = v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
        return Math.max(0, Math.min(255, Math.round(v * 255)));
      }
      return [
        encode(4.0767416621 * l - 3.3077115913 * mm + 0.2309699292 * ss),
        encode(-1.2684380046 * l + 2.6097574011 * mm - 0.3413193965 * ss),
        encode(-0.0041960863 * l - 0.7034186147 * mm + 1.7076147010 * ss),
        parsed.alpha,
      ];
    }
    return null;
  }
  function over(fg, bg) {
    const a = fg[3] + bg[3] * (1 - fg[3]);
    if (!a) return [0, 0, 0, 0];
    return [
      (fg[0] * fg[3] + bg[0] * bg[3] * (1 - fg[3])) / a,
      (fg[1] * fg[3] + bg[1] * bg[3] * (1 - fg[3])) / a,
      (fg[2] * fg[3] + bg[2] * bg[3] * (1 - fg[3])) / a,
      a,
    ];
  }
  function lum(c) {
    const vals = [c[0] / 255, c[1] / 255, c[2] / 255].map(v => v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
    return 0.2126 * vals[0] + 0.7152 * vals[1] + 0.0722 * vals[2];
  }
  function contrast(a, b) {
    const la = lum(a), lb = lum(b);
    const hi = Math.max(la, lb), lo = Math.min(la, lb);
    return (hi + 0.05) / (lo + 0.05);
  }
  function effectiveBackground(el) {
    let layers = [];
    let unknown = false;
    let cur = el;
    while (cur && cur.nodeType === 1) {
      const cs = getComputedStyle(cur);
      if (cs.backgroundImage && cs.backgroundImage !== 'none') unknown = true;
      if ((cs.backdropFilter && cs.backdropFilter !== 'none') || (cs.webkitBackdropFilter && cs.webkitBackdropFilter !== 'none')) unknown = true;
      const c = rgba(cs.backgroundColor);
      if (c && c[3] > 0) layers.push(c);
      cur = cur.parentElement;
    }
    layers.push([255, 255, 255, 1]);
    // layers are innermost → outermost; composite outward-in so the nearest
    // opaque ancestor wins over page/body/html backgrounds beneath it.
    let bg = layers[layers.length - 1];
    for (let i = layers.length - 2; i >= 0; i--) bg = over(layers[i], bg);
    return { color: bg, unknown };
  }
  function directText(el) {
    let out = '';
    for (const node of el.childNodes) {
      if (node.nodeType === 3) out += node.nodeValue;
    }
    return out.replace(/\s+/g, ' ').trim();
  }

  // 1. Horizontal overflow. Report outermost offenders only.
  const offenders = [];
  const all = Array.from(document.querySelectorAll('body *'));
  for (const el of all) {
    if (!visible(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.right > VW + 1 || r.left < -1) {
      offenders.push({ el, path: cssPath(el), classes: classList(el), left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width), text: label(el) });
    }
    if (offenders.length > 500) break;
  }
  const outer = offenders.filter(item => {
    let p = item.el.parentElement;
    while (p) {
      if (offenders.some(other => other.el === p)) return false;
      p = p.parentElement;
    }
    return true;
  }).slice(0, maxItems).map(item => {
    const copy = Object.assign({}, item);
    delete copy.el;
    return copy;
  });

  // 2. Touch targets.
  const interactiveSelector = 'a,button,input,select,textarea,[onclick],[role="button"],[tabindex]';
  const touch = [];
  for (const el of Array.from(document.querySelectorAll(interactiveSelector))) {
    if (!visible(el)) continue;
    if (el.disabled || el.getAttribute('aria-hidden') === 'true' || el.tabIndex < 0) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 40 || r.height < 40) {
      touch.push({ path: cssPath(el), classes: classList(el), width: Math.round(r.width * 10) / 10, height: Math.round(r.height * 10) / 10, text: label(el) });
    }
    if (touch.length >= maxItems) break;
  }

  // 3. Text contrast.
  const contrastRows = [];
  const unknownContrast = [];
  let scannedText = 0;
  for (const el of all) {
    if (contrastRows.length >= maxItems || scannedText > 1800) break;
    if (!visible(el)) continue;
    const text = directText(el);
    if (!text) continue;
    scannedText++;
    const cs = getComputedStyle(el);
    const fg0 = rgba(cs.color);
    if (!fg0) continue;
    const bgInfo = effectiveBackground(el);
    const fontSize = parseFloat(cs.fontSize) || 0;
    const weight = parseInt(cs.fontWeight, 10) || (/bold/.test(cs.fontWeight) ? 700 : 400);
    const large = fontSize >= 24 || (fontSize >= 18.66 && weight >= 700);
    const threshold = large ? 3 : 4.5;
    const row = {
      path: cssPath(el), classes: classList(el), fg: cs.color,
      bg: bgInfo.color.slice(0, 3).map(Math.round).join(','), font_size: fontSize,
      font_weight: weight, large, text: text.slice(0, 80), threshold,
    };
    if (bgInfo.unknown) {
      row.ratio = null;
      row.status = 'unknown-background';
      unknownContrast.push(row);
    } else {
      let fg = fg0;
      if (fg[3] < 1) fg = over(fg, bgInfo.color);
      const ratio = contrast(fg, bgInfo.color);
      row.ratio = Math.round(ratio * 100) / 100;
      if (ratio < threshold) contrastRows.push(row);
    }
  }

  // 5. Component signatures.
  function styleSig(el) {
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return {
      font_size: cs.fontSize, font_weight: cs.fontWeight, line_height: cs.lineHeight,
      height: Math.round(r.height * 10) / 10, padding: cs.padding, border_radius: cs.borderRadius,
      background_color: cs.backgroundColor, color: cs.color, border: cs.border,
      box_shadow: cs.boxShadow, transition_duration: cs.transitionDuration,
    };
  }
  function pick(selector, kind, limit) {
    const rows = [];
    for (const el of Array.from(document.querySelectorAll(selector))) {
      if (!visible(el)) continue;
      rows.push(Object.assign({ kind, path: cssPath(el), classes: classList(el), text: label(el) }, styleSig(el)));
      if (rows.length >= limit) break;
    }
    return rows;
  }
  const components = [];
  components.push(...pick('button,[class*=btn],a[role="button"]', 'button', 100));
  components.push(...pick('dialog,[class*=modal],[class*=dialog],[class*=overlay],[class*=drawer]', 'dialog-overlay', 80));
  components.push(...pick('[class*=empty]', 'empty-state', 50));
  components.push(...pick('li[class*=item],[class*=row],[class*=item]', 'list-row-item', 100));
  components.push(...pick('h1,h2,[class*=header],[class*=title]', 'title-header', 80));

  // 7. Icons in visible text / DOM.
  const visibleText = document.body ? document.body.innerText : '';
  const emoji = Array.from(visibleText.matchAll(/\p{Extended_Pictographic}/gu)).map(m => m[0]);
  const glyphs = Array.from(visibleText.matchAll(/[←→↑↓↗↘↺↻×✕✖✓✔▸▾▴◂▶◀▼▲★☆♥♡]/gu)).map(m => m[0]);
  const smallImages = Array.from(document.images).filter(img => {
    if (!visible(img)) return false;
    const r = img.getBoundingClientRect();
    return r.width < 48 && r.height < 48;
  }).length;
  const inlineSvg = Array.from(document.querySelectorAll('svg')).filter(svg => visible(svg) && !svg.classList.contains('icon-sprite')).length;

  return {
    url: location.pathname + location.search + location.hash,
    title: document.title,
    viewport: { width: VW, height: VH, document_scroll_width: document.documentElement.scrollWidth, document_scroll_height: document.documentElement.scrollHeight },
    horizontal_overflow: {
      page_overflow: document.documentElement.scrollWidth > VW,
      scroll_width: document.documentElement.scrollWidth,
      offenders: outer,
    },
    touch_targets: touch,
    contrast: { failures: contrastRows, unknown: unknownContrast.slice(0, 30), scanned_text_elements: scannedText },
    components,
    icons: {
      inline_svg: inlineSvg,
      small_img_icons: smallImages,
      emoji_count: emoji.length,
      emoji_examples: Array.from(new Set(emoji)).slice(0, 20),
      symbolic_glyph_count: glyphs.length,
      symbolic_glyph_examples: Array.from(new Set(glyphs)).slice(0, 30),
    },
  };
}
"""

FOCUS_PREP_JS = r"""
() => {
  const selector = 'a[href],button,input:not([type="hidden"]),select,textarea,[tabindex],[onclick],[role="button"],[contenteditable="true"]';
  function visible(el) {
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0;
  }
  function cssPath(el) {
    const parts = [];
    let cur = el;
    while (cur && cur.nodeType === 1 && parts.length < 5) {
      let part = cur.tagName.toLowerCase();
      if (cur.id) part += '#' + cur.id;
      const cls = Array.from(cur.classList || []).slice(0, 3);
      if (cls.length) part += '.' + cls.join('.');
      parts.unshift(part);
      cur = cur.parentElement;
    }
    return parts.join(' > ');
  }
  function text(el) {
    return (el.getAttribute('aria-label') || el.innerText || el.value || el.getAttribute('placeholder') || '').replace(/\s+/g, ' ').trim().slice(0, 90);
  }
  function state(el) {
    const cs = getComputedStyle(el);
    return {
      outline: cs.outline, outline_color: cs.outlineColor, outline_style: cs.outlineStyle,
      outline_width: cs.outlineWidth, box_shadow: cs.boxShadow, border_color: cs.borderColor,
      background_color: cs.backgroundColor, text_decoration: cs.textDecoration,
    };
  }
  document.querySelectorAll('[data-audit-focus]').forEach(el => el.removeAttribute('data-audit-focus'));
  const rows = [];
  let index = 0;
  for (const el of Array.from(document.querySelectorAll(selector))) {
    if (!visible(el) || el.disabled || el.tabIndex < 0) continue;
    el.setAttribute('data-audit-focus', String(index));
    rows.push({ index, path: cssPath(el), classes: Array.from(el.classList || []).slice(0, 8), text: text(el), before: state(el) });
    index++;
    if (index >= 120) break;
  }
  window.__auditFocusRows = rows;
  return rows.length;
}
"""

FOCUS_ACTIVE_JS = r"""
() => {
  const el = document.activeElement;
  if (!el || !el.getAttribute) return null;
  const key = el.getAttribute('data-audit-focus');
  if (key === null || key === undefined) return { outside: true, tag: el.tagName || '' };
  const cs = getComputedStyle(el);
  return {
    index: Number(key),
    after: {
      outline: cs.outline, outline_color: cs.outlineColor, outline_style: cs.outlineStyle,
      outline_width: cs.outlineWidth, box_shadow: cs.boxShadow, border_color: cs.borderColor,
      background_color: cs.backgroundColor, text_decoration: cs.textDecoration,
    },
  };
}
"""

FOCUS_ROWS_JS = "() => window.__auditFocusRows || []"


def wait_ready(page):
    page.wait_for_function('window._bnusparksReady === true', timeout=30000)
    try:
        page.wait_for_load_state('networkidle', timeout=8000)
    except Exception:
        pass
    page.wait_for_timeout(350)


def perform_action(page, route):
    action = route.get('action')
    if route.get('click'):
        try:
            page.click(route['click'], timeout=5000)
            try:
                page.wait_for_load_state('networkidle', timeout=5000)
            except Exception:
                pass
            page.wait_for_timeout(550)
        except Exception as exc:
            return f"click failed: {exc}"
    if route.get('script'):
        try:
            page.evaluate(route['script'])
            try:
                page.wait_for_load_state('networkidle', timeout=5000)
            except Exception:
                pass
            page.wait_for_timeout(550)
        except Exception as exc:
            return f"script failed: {exc}"
    if not action:
        return None
    scripts = {
        'login_modal': "() => window.showLoginModal && window.showLoginModal()",
        'register_modal': "() => window.showRegister && window.showRegister()",
        'appearance_drawer': "() => { if (window.toggleNotifDrawer) toggleNotifDrawer(); if (window.showDrawerAppearance) showDrawerAppearance(); }",
        'notification_drawer': "() => { if (window.toggleNotifDrawer) toggleNotifDrawer(); if (window.showDrawerNotif) showDrawerNotif(); }",
        'custom_confirm': "() => { if (window.adminPlaceholderConfirm) adminPlaceholderConfirm('合成确认操作：用于本地前端审计截图', document.body); }",
        'mobile_nav_bottom': "() => { if (window.setAppearance) setAppearance('mobile_nav','bottom'); }",
        'mobile_nav_burger': "() => { if (window.setAppearance) setAppearance('mobile_nav','burger'); if (window.openNavDrawer) openNavDrawer(); }",
    }
    script = scripts.get(action)
    if not script:
        return f"unknown action {action}"
    try:
        page.evaluate(script)
        page.wait_for_timeout(700)
        try:
            page.wait_for_load_state('networkidle', timeout=4000)
        except Exception:
            pass
        return None
    except Exception as exc:
        return f"action {action} failed: {exc}"


def collect_focus(page):
    try:
        count = page.evaluate(FOCUS_PREP_JS)
    except Exception as exc:
        return {'error': str(exc), 'pressed': [], 'no_visible_change': []}
    seen = set()
    pressed = []
    repeats = 0
    for step in range(50):
        if len(seen) >= min(40, count):
            break
        try:
            page.keyboard.press('Tab')
            page.wait_for_timeout(5)
            active = page.evaluate(FOCUS_ACTIVE_JS)
        except Exception as exc:
            return {'error': str(exc), 'pressed': pressed, 'no_visible_change': []}
        if not active or active.get('outside'):
            repeats += 1
            if repeats >= 4:
                break
            continue
        idx = active.get('index')
        if idx in seen:
            repeats += 1
            if repeats >= 4:
                break
            continue
        repeats = 0
        seen.add(idx)
        pressed.append({'index': idx, 'after': active.get('after')})
    try:
        rows = page.evaluate(FOCUS_ROWS_JS)
    except Exception:
        rows = []
    by_index = {row['index']: row for row in rows}
    no_change = []
    ordered = []
    props = ['outline', 'outline_color', 'outline_style', 'outline_width', 'box_shadow', 'border_color', 'background_color', 'text_decoration']
    for item in pressed:
        row = by_index.get(item['index'])
        if not row:
            continue
        changed = [prop for prop in props if row['before'].get(prop) != item['after'].get(prop)]
        out = dict(row)
        out['changed_properties'] = changed
        ordered.append(out)
        if not changed:
            no_change.append({k: row[k] for k in ('index', 'path', 'classes', 'text')})
    return {'focusable_count': count, 'pressed_count': len(pressed), 'pressed': ordered, 'no_visible_change': no_change}


def login(page, base_url, username, password):
    page.goto(base_url + '/', wait_until='domcontentloaded')
    wait_ready(page)
    result = page.evaluate(
        """async ({username, password}) => {
            const r = await fetch('/api/auth/login/', {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({username, password})});
            const d = await r.json().catch(() => ({}));
            if (d.ok) {
                localStorage.setItem('token', d.data.token);
                sessionStorage.setItem('token', d.data.token);
                localStorage.setItem('bnusparks_user_id', String(d.data.user.id));
            }
            return {ok: !!d.ok, status: r.status, error: d.error || null, user: d.data && d.data.user || null};
        }""",
        {"username": username, "password": password},
    )
    if not result.get('ok'):
        raise RuntimeError(f"login failed for {username}: {result}")
    try:
        page.evaluate("() => window.api && api('/api/auth/tutorial/', {method:'POST', body:{action:'dismiss_offer'}}).catch(()=>null)")
    except Exception:
        pass
    return result['user']


def inject_auth(page, base_url, account, dismiss_tutorial=True):
    """Authenticate with the seed-issued JWT, avoiding repeated login-rate-limit hits."""
    if not account.get('token'):
        raise RuntimeError(f"account {account.get('username')} has no seed-issued token")
    page.goto(base_url + '/', wait_until='domcontentloaded')
    wait_ready(page)
    page.evaluate(
        """({token, userId}) => {
            localStorage.setItem('token', token);
            sessionStorage.setItem('token', token);
            localStorage.setItem('bnusparks_user_id', String(userId));
        }""",
        {"token": account['token'], "userId": account['id']},
    )
    page.reload(wait_until='domcontentloaded')
    wait_ready(page)
    page.wait_for_function('typeof currentUser !== "undefined" && !!currentUser', timeout=30000)
    if dismiss_tutorial:
        try:
            page.evaluate("() => window.api && api('/api/auth/tutorial/', {method:'POST', body:{action:'dismiss_offer'}}).catch(()=>null)")
            page.wait_for_timeout(150)
        except Exception:
            pass


def theme_init_script(theme, nav='burger'):
    value = {
        'home_layout': 'compact', 'color_theme': theme, 'mobile_nav': nav,
        'default_view': 'home', 'material_browse_mode': 'directory', 'timetable_text_align': 'left',
    }
    encoded = json.dumps(json.dumps(value))
    return f"""
    (() => {{
      try {{
        const value = {encoded};
        localStorage.setItem('bnusparks_appearance_guest', value);
        const uid = localStorage.getItem('bnusparks_user_id') || sessionStorage.getItem('bnusparks_user_id');
        if (uid) localStorage.setItem('bnusparks_appearance_user_' + uid, value);
      }} catch (e) {{}}
    }})();
    """


def install_theme_response_overrides(context, theme):
    """Make account identity responses use this worker's theme.

    All viewport/theme workers share the same seed accounts. Without this,
    concurrent warm/dark runs overwrite each other's server-side appearance
    preference and the account API then overrides the per-context local cache.
    """
    desired = {
        'home_layout': 'compact', 'color_theme': theme, 'mobile_nav': 'burger',
        'default_view': 'home', 'material_browse_mode': 'directory', 'timetable_text_align': 'left',
    }

    def mutate(obj, values):
        if isinstance(obj, dict):
            if 'color_theme' in obj:
                obj.update(values)
            data = obj.get('data')
            if isinstance(data, dict) and 'color_theme' in data:
                data.update(values)

    def handler(route):
        url = route.request.url
        if '/api/auth/me/' not in url and '/api/auth/profile/' not in url:
            route.continue_()
            return
        try:
            values = dict(desired)
            if route.request.method == 'PATCH':
                try:
                    posted = route.request.post_data_json or {}
                    for key in desired:
                        if key in posted:
                            values[key] = posted[key]
                except Exception:
                    pass
            response = route.fetch()
            body = response.json()
            mutate(body, values)
            route.fulfill(response=response, json=body)
        except Exception:
            try:
                route.continue_()
            except Exception:
                pass

    context.route('**/*', handler)


def apply_theme(page, theme):
    # Use the app's own setter after the app has loaded; this also persists the
    # account preference through the normal profile API for authenticated users.
    try:
        page.evaluate(
            """theme => {
                if (window.setAppearance) {
                    setAppearance('color_theme', theme);
                    setAppearance('home_layout', 'compact');
                    if (!window.currentUser) setAppearance('mobile_nav', 'burger');
                }
            }""",
            theme,
        )
        page.wait_for_timeout(250)
    except Exception:
        pass


def route_filename(row, viewport, theme):
    return slug(f"{row['role']}__{row['name']}__{viewport['name']}__{theme}.json")


def screenshot_path(viewport_name, theme, route_name, scrolled=False):
    group = f"{viewport_name}-{theme}"
    suffix = "-scrolled" if scrolled else ""
    return SHOTS / group / f"{slug(route_name)}{suffix}.png"


def maybe_screenshot(page, route, viewport, theme):
    combo = (viewport['name'], theme)
    if combo not in SHOT_COMBOS:
        return
    if route['name'] not in SHOT_ROUTE_NAMES:
        return
    group_dir = SHOTS / f"{viewport['name']}-{theme}"
    group_dir.mkdir(parents=True, exist_ok=True)
    path = screenshot_path(viewport['name'], theme, route['name'])
    page.screenshot(path=str(path), full_page=False)
    height = page.evaluate('document.documentElement.scrollHeight')
    if height > viewport['height'] * 1.8:
        page.evaluate('window.scrollTo(0, Math.round(window.innerHeight * 1.5))')
        page.wait_for_timeout(650)
        page.screenshot(path=str(screenshot_path(viewport['name'], theme, route['name'], True)), full_page=False)
        page.evaluate('window.scrollTo(0, 0)')


def aggregate_and_write_summary(raw_rows, env_notes):
    lines = []
    lines.append('# Frontend audit collector summary')
    lines.append('')
    lines.append(f'Generated: {time.strftime("%Y-%m-%d %H:%M:%S")}')
    lines.append('')
    lines.append(f'Raw combinations collected: {len(raw_rows)}')

    def row_key(item):
        return item.get('path') or '(no path)'

    def combos(item_rows):
        vals = sorted({f"{r['_route']}|{r['_viewport']}|{r['_theme']}" for r in item_rows})
        if len(vals) > 5:
            return f"{len(vals)} combos; first: " + '; '.join(vals[:3])
        return '; '.join(vals)

    def section_overflow():
        groups = defaultdict(list)
        pages = 0
        for row in raw_rows:
            overflow = row.get('horizontal_overflow') or {}
            if overflow.get('page_overflow'):
                pages += 1
            for item in overflow.get('offenders') or []:
                groups[row_key(item)].append((row, item))
        lines.append('\n## Horizontal overflow')
        lines.append(f'\nPages with document horizontal overflow: **{pages}**\n')
        lines.append('| count | selector path | examples | combos |')
        lines.append('|---|---|---|---|')
        for key, entries in sorted(groups.items(), key=lambda kv: len(kv[1]), reverse=True)[:30]:
            sample = entries[0][1]
            lines.append(f"| {len(entries)} | `{key}` | {sample.get('text','')[:45]} | {combos([e[0] for e in entries])} |")

    def section_touch():
        groups = defaultdict(list)
        for row in raw_rows:
            for item in row.get('touch_targets') or []:
                groups[row_key(item)].append((row, item))
        lines.append('\n## Touch targets below 40px')
        lines.append('\n| count | size | selector path | label | combos |')
        lines.append('|---|---|---|---|---|')
        for key, entries in sorted(groups.items(), key=lambda kv: len(kv[1]), reverse=True)[:30]:
            sample = entries[0][1]
            lines.append(f"| {len(entries)} | {sample.get('width')}×{sample.get('height')} | `{key}` | {sample.get('text','')[:45]} | {combos([e[0] for e in entries])} |")

    def section_contrast():
        groups = defaultdict(list)
        unknown = defaultdict(list)
        for row in raw_rows:
            data = row.get('contrast') or {}
            for item in data.get('failures') or []:
                groups[row_key(item)].append((row, item))
            for item in data.get('unknown') or []:
                unknown[row_key(item)].append((row, item))
        lines.append('\n## Text contrast below threshold')
        lines.append('\n| count | ratio | fg / rgb bg | size | selector path | sample |')
        lines.append('|---|---|---|---|---|---|')
        for key, entries in sorted(groups.items(), key=lambda kv: (min((x[1].get('ratio') or 99) for x in kv[1]), -len(kv[1])))[:30]:
            sample = min((x[1] for x in entries), key=lambda x: x.get('ratio') or 99)
            lines.append(f"| {len(entries)} | {sample.get('ratio')} | `{sample.get('fg')}` / `{sample.get('bg')}` | {sample.get('font_size')} | `{key}` | {sample.get('text','')[:45]} |")
        lines.append(f"\nContrast unknown because background image/gradient/backdrop filter was present: {sum(len(v) for v in unknown.values())} element observations; distinct paths: {len(unknown)}.")

    def section_focus():
        groups = defaultdict(list)
        totals = Counter()
        for row in raw_rows:
            focus = row.get('focus') or {}
            totals['pressed'] += focus.get('pressed_count') or 0
            totals['focusable'] += focus.get('focusable_count') or 0
            for item in focus.get('no_visible_change') or []:
                groups[row_key(item)].append((row, item))
        lines.append('\n## Focus visibility: no measured change')
        lines.append(f"\nFocused elements pressed: {totals['pressed']} observations across pages.\n")
        lines.append('| count | selector path | label | combos |')
        lines.append('|---|---|---|---|')
        for key, entries in sorted(groups.items(), key=lambda kv: len(kv[1]), reverse=True)[:30]:
            sample = entries[0][1]
            lines.append(f"| {len(entries)} | `{key}` | {sample.get('text','')[:45]} | {combos([e[0] for e in entries])} |")

    def section_components():
        lines.append('\n## Component signatures')
        lines.append('\nDistinct computed-style signatures observed per component class. Counts are element observations.\n')
        grouped = defaultdict(Counter)
        examples = {}
        for row in raw_rows:
            for item in row.get('components') or []:
                kind = item.get('kind') or 'unknown'
                sig = tuple((k, item.get(k)) for k in ['font_size', 'font_weight', 'line_height', 'height', 'padding', 'border_radius', 'background_color', 'color', 'border', 'box_shadow', 'transition_duration'])
                grouped[kind][sig] += 1
                examples.setdefault((kind, sig), (item, f"{row['_route']}|{row['_viewport']}|{row['_theme']}"))
        for kind in sorted(grouped):
            lines.append(f'\n### {kind}\n')
            lines.append('| count | class examples | font | height | padding | radius | transition | example route |')
            lines.append('|---|---|---|---|---|---|---|---|')
            for sig, count in grouped[kind].most_common(30):
                item, combo = examples[(kind, sig)]
                classes = '.'.join(item.get('classes') or []) or item.get('path', '')
                vals = dict(sig)
                lines.append(
                    f"| {count} | `{classes[:50]}` | {vals.get('font_size')} / {vals.get('font_weight')} | {vals.get('height')} | `{str(vals.get('padding'))[:28]}` | `{str(vals.get('border_radius'))[:24]}` | `{str(vals.get('transition_duration'))[:24]}` | {combo} |"
                )

    def section_errors():
        console = defaultdict(list)
        failures = defaultdict(list)
        for row in raw_rows:
            for item in row.get('console_errors') or []:
                console[item].append(row)
            for item in row.get('page_errors') or []:
                console['pageerror: ' + item].append(row)
            for item in row.get('failed_requests') or []:
                failures[item].append(row)
        lines.append('\n## Console and page errors')
        lines.append('\n| count | message | combos |')
        lines.append('|---|---|---|')
        for key, rows in sorted(console.items(), key=lambda kv: len(kv[1]), reverse=True)[:30]:
            lines.append(f"| {len(rows)} | `{key[:160]}` | {combos(rows)} |")
        lines.append('\n## Failed same-origin requests (non-2xx or request failure)')
        lines.append('\n| count | request | combos |')
        lines.append('|---|---|---|')
        for key, rows in sorted(failures.items(), key=lambda kv: len(kv[1]), reverse=True)[:30]:
            lines.append(f"| {len(rows)} | `{key[:180]}` | {combos(rows)} |")

    def section_icons():
        lines.append('\n## Icon usage per route (warm/1280 representative values; max across combos)')
        lines.append('\n| route | inline svg | small img | emoji | symbolic glyphs | examples |')
        lines.append('|---|---|---|---|---|---|')
        byroute = defaultdict(list)
        for row in raw_rows:
            byroute[row['_route']].append(row)
        for route_name, rows in sorted(byroute.items(), key=lambda kv: max((r.get('icons') or {}).get('symbolic_glyph_count', 0) for r in kv[1]), reverse=True)[:30]:
            icons = max((r.get('icons') or {} for r in rows), key=lambda x: x.get('symbolic_glyph_count', 0))
            examples = ' '.join((icons.get('emoji_examples') or [])[:5] + (icons.get('symbolic_glyph_examples') or [])[:8])
            lines.append(f"| {route_name} | {icons.get('inline_svg')} | {icons.get('small_img_icons')} | {icons.get('emoji_count')} | {icons.get('symbolic_glyph_count')} | {examples} |")

    fallback_groups = defaultdict(list)
    for row in raw_rows:
        expected = (row.get('route_path') or '').split('?')[0].split('#')[0]
        actual = (row.get('url') or '').split('?')[0].split('#')[0]
        if expected and expected != '/' and actual == '/':
            fallback_groups[(row.get('_role'), row.get('_route'), row.get('route_path'))].append(row)
    derived_notes = []
    for (role, route_name, path), rows in sorted(fallback_groups.items()):
        combos_text = ', '.join(sorted({f"{r.get('_viewport')}/{r.get('_theme')}" for r in rows}))
        derived_notes.append(f'deep-link fallback: {role} {route_name} {path} rendered final path / in {len(rows)} observation(s) ({combos_text})')

    login_modal_groups = defaultdict(list)
    for row in raw_rows:
        if row.get('_route') == 'guest-login-modal':
            continue
        if any('loginModal' in (item.get('path') or '') for item in row.get('components') or []):
            login_modal_groups[(row.get('_role'), row.get('_route'), row.get('route_path'))].append(row)
    for (role, route_name, path), rows in sorted(login_modal_groups.items()):
        combos_text = ', '.join(sorted({f"{r.get('_viewport')}/{r.get('_theme')}" for r in rows}))
        derived_notes.append(f'login modal visible: {role} {route_name} {path} included a visible login modal in {len(rows)} observation(s) ({combos_text})')

    monitoring_aborts = sum(
        1 for row in raw_rows for item in row.get('failed_requests') or []
        if '/api/monitoring/events/' in item and 'ERR_ABORTED' in item
    )
    if monitoring_aborts:
        derived_notes.append(f'{monitoring_aborts} failed-request entries were POST /api/monitoring/events/ net::ERR_ABORTED during rapid route-to-route navigation')
    env_notes = list(env_notes) + derived_notes

    section_overflow()
    section_touch()
    section_contrast()
    section_focus()
    section_components()
    section_errors()
    section_icons()
    lines.append('\n## Env notes\n')
    for note in env_notes:
        lines.append(f'- {note}')
    if not env_notes:
        lines.append('- None recorded by collector.')
    text = '\n'.join(lines) + '\n'
    # Hard cap requested by the audit brief.
    split = text.splitlines()
    if len(split) > 590:
        split = split[:585] + ['', '_Truncated to stay within the 600-line cap; inspect raw JSON for complete rows._']
    (OUT / 'summary.md').write_text('\n'.join(split) + '\n', encoding='utf-8')


def build_contact_sheets():
    try:
        from PIL import Image, ImageDraw, ImageFont
    except Exception:
        return build_contact_sheets_html_fallback()

    made = []
    for group in sorted(p for p in SHOTS.iterdir() if p.is_dir()):
        images = sorted(group.glob('*.png'))
        if not images:
            continue
        thumb_w = 360
        label_h = 30
        gap = 14
        cols = 3 if group.name.startswith('1280') else 4
        thumbs = []
        for path in images:
            im = Image.open(path).convert('RGB')
            ratio = thumb_w / im.width
            im = im.resize((thumb_w, int(im.height * ratio)))
            thumbs.append((path, im))
        rows = (len(thumbs) + cols - 1) // cols
        cell_h = max(im.height for _, im in thumbs) + label_h
        sheet = Image.new('RGB', (cols * thumb_w + (cols + 1) * gap, rows * cell_h + (rows + 1) * gap), '#eeeeee')
        draw = ImageDraw.Draw(sheet)
        try:
            font = ImageFont.truetype('Arial Unicode.ttf', 14)
        except Exception:
            font = ImageFont.load_default()
        for idx, (path, im) in enumerate(thumbs):
            col, row = idx % cols, idx // cols
            x = gap + col * (thumb_w + gap)
            y = gap + row * (cell_h + gap)
            sheet.paste(im, (x, y + label_h))
            draw.text((x, y), path.stem, fill='#111111', font=font)
        out = SHEETS / f'{group.name}.png'
        sheet.save(out)
        made.append(out)
    return made


def build_contact_sheets_html_fallback():
    # PIL is optional in some local Python installations. Render simple grids in
    # the already-installed Chromium instead.
    made = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        for group in sorted(p for p in SHOTS.iterdir() if p.is_dir()):
            images = sorted(group.glob('*.png'))
            if not images:
                continue
            cards = ''.join(
                f'<figure><figcaption>{p.stem}</figcaption><img src="{p.as_uri()}"></figure>' for p in images
            )
            html = f'''<!doctype html><meta charset="utf-8"><style>
            body{{font-family:sans-serif;background:#eee}}main{{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}}
            figure{{margin:0;background:white;padding:8px}}img{{width:100%;display:block}}figcaption{{font-size:13px;padding:4px 0}}
            </style><main>{cards}</main>'''
            page = browser.new_page(viewport={'width': 1280, 'height': 1000})
            page.set_content(html)
            page.wait_for_timeout(250)
            out = SHEETS / f'{group.name}.png'
            page.screenshot(path=str(out), full_page=True)
            page.close()
            made.append(out)
        browser.close()
    return made



def collect_combo(job):
    """Collect one viewport/theme combination in an isolated worker process."""
    viewport = job['viewport']
    theme = job['theme']
    routes = job['routes']
    config = job['config']
    shots = job['shots']
    base_url = config['base_url'].rstrip('/')
    raw_count = 0
    env_notes = []

    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            try:
                roles = []
                for row in routes:
                    if row['role'] not in roles:
                        roles.append(row['role'])
                for role in roles:
                    context = browser.new_context(
                        viewport={'width': viewport['width'], 'height': viewport['height']},
                        is_mobile=viewport['mobile'], has_touch=viewport['mobile'],
                        device_scale_factor=1,
                    )
                    context.add_init_script(theme_init_script(theme))
                    install_theme_response_overrides(context, theme)
                    page = context.new_page()
                    page.set_default_timeout(10000)
                    console_errors, page_errors, failed_requests = [], [], []

                    def on_console(msg):
                        if msg.type == 'error':
                            console_errors.append(msg.text[:1000])

                    def on_pageerror(err):
                        page_errors.append(str(err)[:1000])

                    def on_response(response):
                        try:
                            if response.url.startswith(base_url) and not (200 <= response.status < 300):
                                failed_requests.append(f"{response.status} {response.request.method} {response.url[:300]}")
                        except Exception:
                            pass

                    def on_requestfailed(request):
                        if request.url.startswith(base_url):
                            failed_requests.append(f"FAILED {request.method} {request.url[:300]} {request.failure}")

                    page.on('console', on_console)
                    page.on('pageerror', on_pageerror)
                    page.on('response', on_response)
                    page.on('requestfailed', on_requestfailed)

                    try:
                        if role != 'guest':
                            account = config['accounts'].get(role)
                            if not account:
                                env_notes.append(f'role {role}: no account in routes.json; skipped')
                                context.close()
                                continue
                            try:
                                inject_auth(page, base_url, account, dismiss_tutorial=(role != 'newbie'))
                                page.goto(base_url + '/', wait_until='domcontentloaded')
                                wait_ready(page)
                            except Exception as exc:
                                env_notes.append(f'role {role} {viewport["name"]}/{theme}: login/setup failed: {exc}')
                                context.close()
                                continue
                        else:
                            try:
                                page.goto(base_url + '/', wait_until='domcontentloaded')
                                wait_ready(page)
                                apply_theme(page, theme)
                            except Exception as exc:
                                env_notes.append(f'guest setup {viewport["name"]}/{theme}: {exc}')

                        role_routes = [r for r in routes if r['role'] == role]
                        for route in role_routes:
                            c0, p0, f0 = len(console_errors), len(page_errors), len(failed_requests)
                            row = {
                                '_route': route['name'], '_role': role, '_viewport': viewport['name'], '_theme': theme,
                                'route_path': route['path'], 'started_at': time.strftime('%Y-%m-%d %H:%M:%S'),
                            }
                            try:
                                page.goto(base_url + route['path'], wait_until='domcontentloaded')
                                wait_ready(page)
                                action_error = perform_action(page, route)
                                if action_error:
                                    row['action_error'] = action_error
                                    env_notes.append(f"{route['name']} {role} {viewport['name']}/{theme}: {action_error}")
                                row.update(page.evaluate(INPAGE_JS))
                                row['focus'] = collect_focus(page)
                                if shots:
                                    maybe_screenshot(page, route, viewport, theme)
                            except Exception as exc:
                                row['collection_error'] = str(exc)
                                row['traceback_tail'] = traceback.format_exc()[-1200:]
                                env_notes.append(f"{route['name']} {role} {viewport['name']}/{theme}: collection error: {exc}")
                            row['console_errors'] = console_errors[c0:]
                            row['page_errors'] = page_errors[p0:]
                            row['failed_requests'] = list(dict.fromkeys(failed_requests[f0:]))
                            raw_count += 1
                            (RAW / route_filename(route, viewport, theme)).write_text(
                                json.dumps(row, ensure_ascii=False, indent=2), encoding='utf-8'
                            )
                    finally:
                        context.close()
            finally:
                browser.close()
    except Exception as exc:
        env_notes.append(f"{viewport['name']}/{theme}: worker failed after {raw_count} rows: {exc}")
        return {'count': raw_count, 'notes': env_notes, 'combo': f"{viewport['name']}/{theme}", 'ok': False}
    return {'count': raw_count, 'notes': env_notes, 'combo': f"{viewport['name']}/{theme}", 'ok': True}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--shots', action='store_true', help='capture viewport screenshots and build contact sheets')
    parser.add_argument('--only', help='substring filter for route names (debugging)')
    parser.add_argument('--summary-only', action='store_true', help='rebuild summary from raw JSON without browsing')
    parser.add_argument('--shots-only', action='store_true', help='refresh only the selected screenshot matrix without clearing raw JSON')
    parser.add_argument('--workers', type=int, default=4, help='parallel viewport/theme workers')
    args = parser.parse_args()

    config = load_routes()
    routes = config['routes']
    if args.only:
        routes = [r for r in routes if args.only in r['name']]

    if args.shots_only:
        args.shots = True
        routes = [r for r in routes if r['name'] in SHOT_ROUTE_NAMES]

    if args.summary_only:
        rows = [json.loads(p.read_text(encoding='utf-8')) for p in sorted(RAW.glob('*.json'))]
        aggregate_and_write_summary(rows, ['summary-only rebuild; no new browser collection performed'])
        return

    # Raw filenames are deterministic per route/viewport/theme. Remove stale rows
    # so a filtered or interrupted run cannot contaminate the final aggregate.
    if not args.shots_only:
        for old in RAW.glob('*.json'):
            old.unlink()

    started = time.time()
    jobs = [
        {'viewport': viewport, 'theme': theme, 'routes': routes, 'config': config, 'shots': args.shots}
        for viewport in VIEWPORTS for theme in THEMES
        if not args.shots_only or (viewport['name'], theme) in SHOT_COMBOS
    ]
    results = []
    if args.workers <= 1 or len(jobs) == 1:
        results = [collect_combo(job) for job in jobs]
    else:
        with ProcessPoolExecutor(max_workers=min(args.workers, len(jobs))) as pool:
            for result in pool.map(collect_combo, jobs):
                results.append(result)

    env_notes = []
    for result in results:
        env_notes.extend(result.get('notes') or [])
        if not result.get('ok'):
            env_notes.append(f"worker {result.get('combo')} incomplete: {result.get('count')} rows")

    raw_rows = [json.loads(p.read_text(encoding='utf-8')) for p in sorted(RAW.glob('*.json'))]

    if args.shots:
        try:
            made = build_contact_sheets()
            env_notes.append(f'contact sheets written: {len(made)}')
        except Exception as exc:
            env_notes.append(f'contact sheet generation failed: {exc}')

    aggregate_and_write_summary(raw_rows, env_notes)
    print(f'collected {len(raw_rows)} combinations in {time.time() - started:.1f}s')
    print(f'raw: {RAW}')
    print(f'summary: {OUT / "summary.md"}')
    if args.shots:
        print(f'screenshots: {SHOTS}')
        print(f'contact sheets: {SHEETS}')
    for note in env_notes:
        print('NOTE:', note)


if __name__ == '__main__':
    sys.exit(main())
