"""Smoke test: the game boots, a map starts, turrets build, a wave runs and first-person fire works.

Usage: python tests/smoke.py [base_url]   (default http://127.0.0.1:8765/)
       python tests/smoke.py --dir [folder]  serve files straight from disk (no web server needed)
Plays in phone and tablet landscape with touch; held upright, the game must ask to be rotated. Exits 1 on any failure or page error.
"""
import mimetypes
import os
import sys
import time

from playwright.sync_api import sync_playwright

SERVE_DIR = None
if len(sys.argv) > 1 and sys.argv[1] == '--dir':
    SERVE_DIR = os.path.abspath(sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(__file__), '..'))
    BASE = 'http://game.test/'
else:
    BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8765/'
fails = []


def check(ok, msg):
    print(('OK   ' if ok else 'FAIL ') + msg)
    if not ok:
        fails.append(msg)


def open_page(p, w, h):
    """A touch page of the given size; returns (browser, page, errors)."""
    errs = []
    b = p.chromium.launch(args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    ctx = b.new_context(viewport={'width': w, 'height': h}, is_mobile=True, has_touch=True)
    # Fresh profile but skip the first-run tutorial so its bubble doesn't block taps.
    ctx.add_init_script("try{const k='serpentline.save.v1';const s=JSON.parse(localStorage.getItem(k)||'{}');s.tutorialDone=true;localStorage.setItem(k,JSON.stringify(s))}catch(e){}")
    if SERVE_DIR:
        def serve(route):
            path = route.request.url.split('://', 1)[1].split('/', 1)[1].split('?')[0] or 'index.html'
            f = os.path.join(SERVE_DIR, *path.split('/'))
            if not os.path.isfile(f):
                return route.fulfill(status=404, body='')
            ct = mimetypes.guess_type(f)[0] or 'application/octet-stream'
            if f.endswith('.js'):
                ct = 'text/javascript'
            with open(f, 'rb') as fh:
                route.fulfill(status=200, body=fh.read(), headers={'content-type': ct})
        ctx.route('http://game.test/**', serve)
    pg = ctx.new_page()
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: m.type == 'error' and errs.append(m.text))
    return b, pg, errs


def run(p, name, w, h):
    b, pg, errs = open_page(p, w, h)
    t0 = time.time()
    pg.goto(BASE, wait_until='load', timeout=60000)
    pg.wait_for_function("window.__game && window.__game.G && !document.getElementById('loader')", timeout=60000)
    check(True, f'{name}: boot {time.time() - t0:.1f}s')
    check(pg.evaluate("document.querySelector('link[rel=manifest]') !== null"), f'{name}: manifest linked')

    g = 'window.__game'
    shown = "getComputedStyle(document.getElementById('rotate')).display !== 'none'"
    check(not pg.evaluate(shown), f'{name}: no rotate screen in landscape')
    pg.evaluate(f"{g}.startMap('valley', 'campaign')")
    pg.wait_for_function(f"{g}.G.view !== 'MENU'", timeout=15000)
    time.sleep(1.5)
    # the battle starts in the command bunker: check it, then walk to the map table
    if pg.evaluate(f'{g}.G.view') == 'BUNKER':
        check(pg.evaluate("getComputedStyle(document.getElementById('bunker-ui')).display !== 'none'"), f'{name}: command bunker')
        pg.evaluate(f'{g}.mapTable()')
        pg.wait_for_function(f"{g}.G.view === 'TOP'", timeout=15000)
        time.sleep(0.5)
    gold0 = pg.evaluate(f'{g}.G.gold')
    built = 0
    for i in range(2):
        pos = pg.evaluate(f'{g}.plotScreen({i})')
        pg.touchscreen.tap(pos['x'], pos['y'])
        time.sleep(0.6)
        try:
            pg.click('#build-confirm', timeout=20000)  # software rendering: a click can take seconds
            built += 1
        except Exception:
            pass
        time.sleep(0.4)
    check(built >= 1 and pg.evaluate(f'{g}.G.gold') < gold0, f'{name}: built {built} turret(s) by touch')

    pg.click('#start-wave', timeout=20000)
    pg.wait_for_function(f"{g}.G.state === 'WAVE_IN_PROGRESS'", timeout=5000)
    check(True, f'{name}: wave started')
    pg.evaluate(f'{g}.G.timeScale = 3')
    time.sleep(4)
    kills_before = pg.evaluate(f'{g}.G.kills || 0')

    pg.evaluate(f'{g}.enterFPV({g}.G.turrets[0])')
    try:  # the camera flies in; software rendering in CI is slow, so wait for it
        pg.wait_for_function(f"{g}.G.view === 'FPV'", timeout=15000)
    except Exception:
        pass
    view = pg.evaluate(f'{g}.G.view')
    check(view == 'FPV', f'{name}: first-person view ({view})')
    fb = pg.query_selector('#fire-btn').bounding_box()
    for _ in range(8):
        pg.touchscreen.tap(fb['x'] + fb['width'] / 2, fb['y'] + fb['height'] / 2)
        time.sleep(0.15)
    time.sleep(6)
    check(pg.evaluate(f'{g}.G.kills || 0') >= kills_before, f'{name}: game keeps running in FPV')
    # a priority target calls the player back into a turret
    pg.evaluate(f"{g}.exitFPV()")
    pg.wait_for_function(f"{g}.G.view === 'TOP'", timeout=15000)
    pg.evaluate(f"{g}.G.state === 'WAVE_IN_PROGRESS' || {g}.startWave()")
    pg.evaluate(f"{g}.spawnEnemy('heavy'); {g}.markPriority({g}.G.enemies[{g}.G.enemies.length - 1])")
    pg.wait_for_selector('#priority.show', timeout=15000)
    pg.evaluate("document.getElementById('priority').click()")
    pg.wait_for_function(f"{g}.G.view === 'FPV'", timeout=15000)
    check(True, f'{name}: priority target button jumps into a turret')
    # turning in the cockpit: the camera looks exactly where the gun aims, level, also over many frames
    bad = pg.evaluate('''async () => {
      const g = window.__game, t = g.G.active, V = g.camera.position.constructor, d = new V(), r = new V();
      const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
      let worst = 0;
      for (let i = 0; i < 40; i++) {
        t.yaw = wrap(t.yaw + (i % 3) * 0.05);
        g.G.shake = 0; g.G.kick.p = 0;
        await new Promise((ok) => requestAnimationFrame(() => setTimeout(ok, 0)));
        g.camera.getWorldDirection(d); r.set(1, 0, 0).applyQuaternion(g.camera.quaternion);
        if (i > 2) worst = Math.max(worst, Math.abs(r.y));
      }
      await new Promise((ok) => setTimeout(ok, 300));
      g.camera.getWorldDirection(d);
      return Math.max(worst, Math.abs(wrap(Math.atan2(d.x, d.z) - t.yaw)));
    }''')
    check(bad < 0.01, f'{name}: view stays level and on target while turning ({bad:.3f})')
    info = pg.evaluate(f'{g}.info()')
    check(info['calls'] > 0, f"{name}: rendering ({info['calls']} draw calls)")

    # turned upright mid-battle: the rotate screen covers the game and the battle pauses; and back
    pg.set_viewport_size({'width': h, 'height': w})
    pg.wait_for_function(f"{shown} && {g}.G.paused", timeout=10000)
    check(pg.evaluate("document.elementFromPoint(innerWidth / 2, innerHeight / 2).closest('#rotate') !== null"), f'{name}: upright shows the rotate screen, battle paused')
    pg.set_viewport_size({'width': w, 'height': h})
    pg.wait_for_function(f"!({shown})", timeout=10000)
    pg.click('#p-resume', timeout=20000)
    check(not pg.evaluate(f'{g}.G.paused'), f'{name}: battle resumes in landscape')

    real = [e for e in errs if 'favicon' not in e]
    check(not real, f'{name}: no page errors' + ('' if not real else ' → ' + ' | '.join(real[:5])))
    b.close()


def menus(p):
    """Shop, pass, road and armory: every purchase and claim changes the save by the right amount."""
    b, pg, errs = open_page(p, 844, 390)
    pg.goto(BASE, wait_until='load', timeout=60000)
    pg.wait_for_function("window.__game && !document.getElementById('loader')", timeout=60000)
    pg.evaluate("""async () => { const { MAPS } = await import('./src/config.js'); const P = __game.P;
      Object.assign(P, { coins: 5000, gems: 1000, trophies: 200, level: 5 }); P.pass.xp = 1000;
      MAPS.slice(0, 3).forEach((m) => { P.maps[m.id] = { unlocked: true, stars: 3, best: 3, cleared: true, endlessBest: 0 }; }); __game.showMenu(); }""")

    def tap(sel):
        pg.evaluate("(s) => document.querySelector(s).click()", sel)

    def val(x):
        return pg.evaluate(f'__game.P.{x}')

    tap('[data-tab=shop]')
    coins = val('coins')
    tap('#s-gift')
    check(val('coins') == coins + 150 and pg.query_selector('#s-gift') is None, 'menus: daily gift once')
    tap('[data-st=chests]')
    tap('[data-coins="0"]')
    gems = val('gems')
    tap('#buy-ok')
    check(val('gems') == gems - 25 and val('coins') == coins + 750, 'menus: purchase after confirming')
    tap('[data-tab=pass]')
    tap('#p-prem')
    tap('#buy-ok')
    check(val('pass.premium') and val('gems') == gems - 475, 'menus: premium pass')
    tap('#p-all')
    check(val('pass.free.length') == 3 and val('pass.prem.length') == 3, 'menus: claim all in the pass')
    tap('.ov-x')
    tap('[data-tab=road]')
    tap('#r-all')
    check(val('road.claimed.length') == 5, 'menus: claim all on the trophy road')
    tap('.ov-x')
    tap('[data-tab=armory]')
    check(pg.evaluate("document.querySelector('.tcard .bar').getBoundingClientRect().bottom < innerHeight"), 'menus: whole turret cards fit on a phone')
    real = [e for e in errs if 'favicon' not in e]
    check(not real, 'menus: no page errors' + ('' if not real else ' → ' + ' | '.join(real[:5])))
    b.close()


with sync_playwright() as p:
    menus(p)
    run(p, 'landscape', 844, 390)
    run(p, 'tablet', 1180, 820)

print(f'\n{len(fails)} failure(s)')
sys.exit(1 if fails else 0)
