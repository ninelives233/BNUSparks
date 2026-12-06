#!/usr/bin/env python3
"""Design-review screenshot batch against the isolated audit server."""
import json
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
import collect

AUDIT = ROOT.parent
BASE = 'http://127.0.0.1:8765'
OUT = AUDIT / 'screenshots' / 'review'
SHEETS = AUDIT / 'contact-sheets'
META = ROOT / 'out' / 'review-shots.json'
DATA = collect.load_routes()
ACC = DATA['accounts']
ROUTES = {r['name']: r for r in DATA['routes']}

VPS = {
    '1280': {'width': 1280, 'height': 800, 'mobile': False},
    '390': {'width': 390, 'height': 844, 'mobile': True},
}

# The isolated database has been reseeded; the current synthetic txt/pdf ids are
# 259/260 rather than the original 1/2.
SHOTS = [
    {'id': 'file-pdf', 'path': '/file/260', 'requested': '/file/2'},
    {'id': 'file-txt', 'path': '/file/259', 'requested': '/file/1'},
    {'id': 'plaza', 'path': '/plaza?category_id=4'},
    {'id': 'course-many', 'path': ROUTES['user-many-course']['path']},
    {'id': 'course-long', 'path': ROUTES['user-long-course']['path']},
    {'id': 'search-all', 'path': '/search?q=%E5%AE%A1%E8%AE%A1'},
    {'id': 'search-material', 'path': '/search?q=%E5%AE%A1%E8%AE%A1&type=material'},
    {'id': 'qa-list', 'path': '/qa'},
    {'id': 'qa-detail', 'path': '/qa/questions/1'},
    {'id': 'qa-compose', 'path': ROUTES['user-qa-compose']['path']},
    {'id': 'notif', 'path': '/notifications'},
    {'id': 'uploads', 'path': '/uploads', 'action': 'uploads-rejected'},
    {'id': 'favorites', 'path': '/favorites'},
    {'id': 'timetable', 'path': '/timetable'},
    {'id': 'rankings', 'path': '/rankings'},
    {'id': 'leaderboard', 'path': '/leaderboard'},
    {'id': 'recent', 'path': '/recent'},
    {'id': 'user-public', 'path': '/user/1'},
    {'id': 'about', 'path': '/about'},
    {'id': 'tutorial', 'path': '/tutorial', 'role': 'newbie', 'keep_tutorial_offer': True},
    {'id': 'login-modal', 'path': '/', 'role': 'guest', 'action': 'login-modal'},
    {'id': 'register', 'path': '/', 'role': 'guest', 'action': 'register'},
    {'id': 'user-drawer', 'path': '/', 'action': 'user-drawer'},
    {'id': 'upload-modal', 'path': ROUTES['guest-course-direct']['path'], 'action': 'upload-modal'},
    {'id': 'home-loose', 'path': '/', 'layout': 'loose'},
]
NAV_DRAWER = {'id': 'nav-drawer', 'path': '/', 'role': 'guest', 'action': 'nav-drawer', 'mobile_only': True}


def appearance_init_script(theme='warm', layout='compact', nav='burger'):
    value = {
        'home_layout': layout,
        'color_theme': theme,
        'mobile_nav': nav,
        'default_view': 'home',
        'material_browse_mode': 'directory',
        'timetable_text_align': 'left',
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


def install_appearance_response_overrides(context, theme='warm', layout='compact'):
    desired = {
        'home_layout': layout,
        'color_theme': theme,
        'mobile_nav': 'burger',
        'default_view': 'home',
        'material_browse_mode': 'directory',
        'timetable_text_align': 'left',
    }

    def mutate(obj):
        if isinstance(obj, dict):
            if 'color_theme' in obj:
                obj.update(desired)
            data = obj.get('data')
            if isinstance(data, dict) and 'color_theme' in data:
                data.update(desired)

    def handler(route):
        url = route.request.url
        if '/api/auth/me/' not in url and '/api/auth/profile/' not in url:
            route.continue_()
            return
        try:
            response = route.fetch()
            body = response.json()
            mutate(body)
            route.fulfill(response=response, json=body)
        except Exception:
            try:
                route.continue_()
            except Exception:
                pass

    context.route('**/*', handler)


def visible_problem_state(page):
    return page.evaluate(
        """() => {
          const visible = el => {
            const cs = getComputedStyle(el);
            const r = el.getBoundingClientRect();
            return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0;
          };
          const skeletons = Array.from(document.querySelectorAll('[class*="skeleton"],[class*="spinner"],.compact-loading'))
            .filter(visible).map(el => el.className || el.tagName).slice(0, 8);
          const text = document.body ? document.body.innerText : '';
          const loadingText = /(加载中|正在读取|载入中)/.test(text);
          return {skeletons, loadingText, textSample: text.slice(0, 240)};
        }"""
    )


def wait_clean(page, timeout_ms=8000):
    deadline = time.time() + timeout_ms / 1000
    last = None
    while time.time() < deadline:
        last = visible_problem_state(page)
        if not last['skeletons'] and not last['loadingText']:
            return True, last
        page.wait_for_timeout(180)
    return False, last or visible_problem_state(page)


def pause_motion(page):
    page.evaluate(
        """() => {
          document.querySelectorAll('.h8-carousel-track,.h8-carousel,.h8-carousel-slide').forEach(el => {
            el.style.transition = 'none';
            el.style.animation = 'none';
          });
        }"""
    )
    page.wait_for_timeout(100)


def wait_idle(page):
    try:
        page.wait_for_load_state('networkidle', timeout=5000)
    except Exception:
        pass
    page.wait_for_timeout(450)


def open_base_page(browser, vp_name, spec):
    vp = VPS[vp_name]
    layout = spec.get('layout', 'compact')
    ctx = browser.new_context(
        viewport={'width': vp['width'], 'height': vp['height']},
        is_mobile=vp['mobile'],
        has_touch=vp['mobile'],
        device_scale_factor=1,
    )
    ctx.add_init_script(appearance_init_script('warm', layout, 'burger'))
    install_appearance_response_overrides(ctx, 'warm', layout)
    page = ctx.new_page()
    page.set_default_timeout(10000)
    errors = []
    page.on('pageerror', lambda err: errors.append(str(err)[:400]))
    page.on('console', lambda msg: errors.append(msg.text[:400]) if msg.type == 'error' else None)

    role = spec.get('role', 'user')
    if role == 'guest':
        page.goto(BASE + '/', wait_until='domcontentloaded')
        collect.wait_ready(page)
    else:
        collect.inject_auth(
            page,
            BASE,
            ACC[role],
            dismiss_tutorial=not spec.get('keep_tutorial_offer', False),
        )
    if spec['path'] != '/':
        page.goto(BASE + spec['path'], wait_until='domcontentloaded')
        collect.wait_ready(page)
    wait_idle(page)
    return ctx, page, errors


def perform_action(page, spec, vp_name):
    action = spec.get('action')
    if not action:
        return None
    if action == 'login-modal':
        page.click('#headerLogin a.login-btn', timeout=5000)
        page.wait_for_selector('#loginModal', state='visible', timeout=5000)
    elif action == 'register':
        page.click('#headerLogin a.login-btn', timeout=5000)
        page.wait_for_selector('#loginModal', state='visible', timeout=5000)
        page.click('#loginModal .mf-switch a', timeout=5000)
        page.wait_for_selector('#registerModal', state='visible', timeout=5000)
        wait_idle(page)
    elif action == 'nav-drawer':
        page.click('#hlBurger', timeout=5000)
        page.wait_for_selector('#navDrawer', state='visible', timeout=5000)
    elif action == 'user-drawer':
        page.click('#userAvatarTrigger', timeout=5000)
        page.wait_for_selector('#notifDrawer', state='visible', timeout=5000)
        wait_idle(page)
    elif action == 'uploads-rejected':
        page.click('.mu-tab[data-tab="rejected"]', timeout=5000)
        wait_idle(page)
    elif action == 'upload-modal':
        page.locator('.fa-upload-btn:visible, .mf-upload-btn:visible').first.click(timeout=8000)
        page.wait_for_selector('#uploadModal', state='visible', timeout=5000)
        wait_idle(page)
    page.wait_for_timeout(450)
    return action


def capture_spec(browser, vp_name, spec):
    result = {'id': spec['id'], 'vp': vp_name, 'path': spec['path'], 'ok': False, 'notes': []}
    if spec.get('requested') and spec['requested'] != spec['path']:
        result['notes'].append(f"requested {spec['requested']} but current seeded object is {spec['path']}")
    ctx = None
    try:
        ctx, page, errors = open_base_page(browser, vp_name, spec)
        clean, state = wait_clean(page)
        action = perform_action(page, spec, vp_name)
        if action:
            clean2, state2 = wait_clean(page, timeout_ms=3000)
            clean = clean and clean2
            state = state2
        pause_motion(page)
        out = OUT / vp_name / f"{spec['id']}.png"
        out.parent.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=str(out), full_page=False)
        result.update({
            'ok': True,
            'file': str(out.relative_to(AUDIT)),
            'url': page.url.replace(BASE, ''),
            'active_view': page.evaluate("() => (document.querySelector('.view-section.active')||{}).id || ''"),
            'layout': page.evaluate("() => document.documentElement.dataset.bnuLayout || document.body.dataset.homeLayout || ''"),
            'clean': clean,
            'errors': errors[:4],
        })
        if not clean:
            result['notes'].append('visible loading/skeleton remained after wait: ' + json.dumps(state, ensure_ascii=False)[:350])
    except Exception as exc:
        result['notes'].append('capture failed: ' + str(exc).split('\n')[0][:400])
    finally:
        if ctx:
            ctx.close()
    return result


def build_sheet(vp_name, rows):
    from PIL import Image, ImageDraw, ImageFont
    images = []
    for row in rows:
        path = AUDIT / row['file']
        if path.exists():
            im = Image.open(path).convert('RGB')
            images.append((row['id'], im))
    if not images:
        return None
    thumb_w = 420 if vp_name == '1280' else 260
    label_h = 28
    gap = 14
    cols = 2 if vp_name == '1280' else 3
    thumbs = []
    for label, im in images:
        ratio = thumb_w / im.width
        thumbs.append((label, im.resize((thumb_w, int(im.height * ratio)))))
    rows_n = (len(thumbs) + cols - 1) // cols
    cell_h = max(im.height for _, im in thumbs) + label_h
    sheet = Image.new('RGB', (cols * thumb_w + (cols + 1) * gap, rows_n * cell_h + (rows_n + 1) * gap), '#eeeeee')
    draw = ImageDraw.Draw(sheet)
    font = ImageFont.load_default()
    for fp in ['/System/Library/Fonts/PingFang.ttc', '/System/Library/Fonts/STHeiti Light.ttc']:
        try:
            if Path(fp).exists():
                font = ImageFont.truetype(fp, 14)
                break
        except Exception:
            pass
    for idx, (label, im) in enumerate(thumbs):
        col, row = idx % cols, idx // cols
        x = gap + col * (thumb_w + gap)
        y = gap + row * (cell_h + gap)
        draw.text((x, y + 5), label, fill='#111111', font=font)
        sheet.paste(im, (x, y + label_h))
    out = SHEETS / f'review-{vp_name}.png'
    out.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out)
    return out


def main():
    rows = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True)
        for vp_name in ['1280', '390']:
            specs = list(SHOTS)
            if vp_name == '390':
                specs.append(NAV_DRAWER)
            for spec in specs:
                print('SHOT', vp_name, spec['id'], flush=True)
                row = capture_spec(browser, vp_name, spec)
                rows.append(row)
                print(' ', 'OK' if row['ok'] else 'FAIL', '; '.join(row['notes'])[:180], flush=True)
        browser.close()
    META.parent.mkdir(parents=True, exist_ok=True)
    META.write_text(json.dumps(rows, ensure_ascii=False, indent=2), encoding='utf-8')
    for vp_name in ['1280', '390']:
        made = build_sheet(vp_name, [r for r in rows if r['vp'] == vp_name and r.get('file')])
        print('SHEET', vp_name, made, flush=True)
    print('REVIEW_DONE', len(rows), 'ok', sum(1 for r in rows if r['ok']), 'fail', sum(1 for r in rows if not r['ok']))


if __name__ == '__main__':
    main()
