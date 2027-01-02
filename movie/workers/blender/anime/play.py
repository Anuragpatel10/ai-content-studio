"""One shot of an anime film: build(shot) makes the stage and returns draw(t), which moves everything to the second t of the scene."""
from sets import *
from figure import figure
from garden import nut, carrot
from sets import Actor, at_rim, on_ground, high, table, glass_set, dry_pond, dry_drain, tipping_pot, up, PEEK, REACH, DRINK, BEAK, FLY

MOOD = dict(neutral=dict(brow=-.1, mouth=.1), happy=dict(brow=-.6, mouth=.45), sad=dict(brow=1.1, lids=.35, head=6), tired=dict(brow=.9, lids=.5, head=8, mouth=.3), thinking=dict(brow=.2, tilt=-10, eyes=(-8, 12), head=-4),
            surprised=dict(brow=.6, mouth=.6, lean=-5), proud=dict(brow=-.8, head=-6, mouth=.25), worried=dict(brow=.9, lids=.12))
SIZE = dict(wide=1.12, medium=1.0, close=.80)


def acting(s, a, b, base):
    """Keys for a character, the place over time, flapping, head shaking and waving."""
    m = MOOD[s["mood"]]; do = s["action"]; base = {**base, **m}; x = lambda **k: {**base, **k}; keys = [(a, x()), (a + .5, x())]; at = lambda t: None; flap = lambda t: 0; turn = lambda t, r: r; shake, wave = [], []
    if do == "look_around": keys += [(a + .9, x(look=-44, eyes=(-10, 0))), (a + 1.9, x(look=44, eyes=(10, 0))), (a + 2.9, x())]
    elif do == "look_up": keys += [(a + .7, x(head=-20, eyes=(4, 14)))]
    elif do == "look_down": keys += [(a + .7, x(head=18, lean=10, eyes=(0, -12)))]
    elif do == "shake_head": shake = [(a + .4, min(b, a + 1.8))]
    elif do == "nod": keys += [(a + .5 + i * .38, x(head=(16 if i % 2 == 0 else -6))) for i in range(4)] + [(a + 2.2, x())]
    elif do == "wave": wave = [(a + .3, min(b + .2, a + 2.6))]
    elif do in ("hop", "cheer"): keys += [(a + .6, x(spread=.8, lift=24)), (a + 1.6, x(spread=.3, lift=14))]; at = lambda t: (0, 0, hop(t, a + .4, a + .9, .22) + hop(t, a + 1.0, a + 1.45, .14))
    elif do == "walk_in": keys = [(a, x(lean=10))]; at = lambda t: (K(t, (a, -1.3), (a + 1.6, 0)), 0, .16 * abs(math.sin(math.pi * 4 * (t - a) / 1.6)) if t < a + 1.6 else 0)
    elif do == "walk_away": g = max(a + .6, b - 1.9); keys += [(g, x(lean=10))]; at = lambda t: (K(t, (g, 0), (b + .5, -2.6)), 0, .16 * abs(math.sin(math.pi * 2.5 * (t - g))) if t > g else 0); turn = lambda t, r: K(t, (g - .3, r), (g + .1, -78))
    elif do == "fly_in": keys = [(a, x(spread=1, lift=18, tuck=.5)), (a + 1.5, x(lean=8)), (a + 2, x())]; at = lambda t: (K(t, (a, -1.0), (a + 1.4, 0)), 0, K(t, (a, 1.6), (a + 1.4, 0))); flap = lambda t: 1 - soft((t - a - 1.1) / .3)
    elif do == "fly_away": g = max(a + .6, b - 2.2); keys += [(g, x(spread=1, lift=18, tuck=.5, head=-10))]; at = lambda t: (K(t, (g, 0), (b, .9)), 0, K(t, (g, 0), (b, 1.7))); flap = lambda t: soft((t - g + .3) / .3)
    if do in ("stand", "wave", "shake_head", "hop", "cheer", "look_up", "look_down", "walk_in", "fly_in", "look_around", "nod"):   # small changes keep a long shot alive
        t, i = max(keys[-1][0], a + 2.6) + 1.2, 0
        while t < b - .5: q = keys[-1][1]; keys.append((t, {**q, "tilt": (8 if i % 2 else -8), "eyes": (6 if i % 2 else -6, 4)})); t += 2.3; i += 1
    return dict(keys=keys, at=at, flap=flap, shake=shake, wave=wave, turn=turn)


def build(s):
    Actor.kind = staticmethod(figure(s["design"], s["who"])); big = s["design"]["size"]; face = (.84 if s["design"]["kind"] == "bird" else .92) + .8 * (big - 1); far_ = max(1, big)   # who plays the leading part in the places below
    a, b, place, do = s["from"], s["to"], s["place"], s["action"]; talk = s["talk"]; hits = s["hits"]; k = SIZE[s["camera"]]; far = lambda t, d: d * k * K(t, (a, 1.05), (b, .95)); mood = MOOD[s["mood"]]
    def go(act, t, p, home=(0, 0, 0), **more):
        d = p["at"](t) or (0, 0, 0); act(t, p["keys"], at=tuple(h + q for h, q in zip(home, d)), flap=p["flap"](t), talk=talk, shake=p["shake"], wave=p["wave"], turn=p["turn"](t, act.turn) if "turn" in p else None, **more); return d

    if place == "sky":
        act, c = high((.34, .33) if s["id"] % 2 else (-.42, .36), s["mood"] in ("tired", "sad", "worried")); f = {**FLY, **mood, "lids": mood.get("lids", 0), "mouth": mood.get("mouth", 0) * (0 if talk else 1)}
        if s["mood"] == "tired": act.drip([(.335, -.10, .34), (-.33, -.14, .36)])
        keys = [(a, f)] + [(a + 1.8 + i * 1.9, {**f, "tilt": 8 * (-1) ** i, "head": -18}) for i in range(int((b - a - 1.8) / 1.9) + 1)]
        def draw(t):
            x = 1.0 * (t - a); act(t, keys, at=(x - .1, 0, 3.3), turn=20 if talk else 34, flap=.9, talk=talk); act.dripping(t, 1.4); d = far(t, 4.5); c((x + .15, 0, 3.78), d, 4, -6)
        return draw

    if place in ("pot", "pot_inside"):
        low = do in ("peek", "reach", "drink"); act, f, c = at_rim(s["water"], s["pebbles"], near=low); base = up()
        if place == "pot_inside": act.c.root.location = (0, 0, -50)
        if do == "peek": p = dict(keys=[(a, {**PEEK, "stretch": .2, "lids": 0, "brow": mood.get("brow", 0)}), (a + 1.2, {**PEEK, **{q: mood[q] for q in ("brow", "lids") if q in mood}}), (a + 3.4, {**PEEK, "tilt": 6, "brow": mood.get("brow", 0)})])
        elif do == "reach": p = dict(keys=[(a, PEEK), (a + .9, REACH), (a + 1.8, {**REACH, "stretch": .85, "lean": 67}), (a + 2.6, REACH)])
        elif do == "drink": p = dict(keys=[(a, {**PEEK, "lids": 0, "brow": -.5}), (a + 1.0, DRINK)])
        elif do == "drop":
            keys = [(a, {**BEAK, "lean": 8, "mouth": .12})]
            for h in hits: keys += [(h - .55, {**BEAK, "mouth": .12}), (h - .25, {**BEAK, "mouth": .9}), (h + .5, {**BEAK, "lean": 28, "mouth": .2, **mood})]
            p = dict(keys=sorted(keys, key=lambda q: q[0]))
        else: p = acting(s, a, b, base)
        p = {**dict(at=lambda t: (0, 0, 0), flap=lambda t: 0, shake=[], wave=[]), **p}; home = act.at; rnd = random.Random(s["id"]); before = None
        for h in hits:
            if place == "pot_inside" or (before and h - before < 1.0): f.drop(h, (.35 + rnd.uniform(-.12, .12), -.05, 2.15), s["rise"])
            else: f.drop(h, None, s["rise"], act, lambda t: go(act, t, p, home), before and before + .5)
            before = h
        facing = not (low or do == "drop")
        def draw(t):
            if place == "pot": go(act, t, p, home)
            f(t)
            if do == "drink": f.water.set(f.zero + f.span * (s["water"] - .05 * soft((t - a - 1) / 2)), t, .010 if t > a + 1 else .002, .16)
            if place == "pot_inside": c((.35, 0, K(t, (a, .72), (b, .80))), far(t, 3.7), 0, 3)
            elif facing and s["camera"] == "close": c((-.02, 0, 1.52), far(t, 4.5), 0, 2)
            else: c((.14, 0, 1.12), far(t, 4.9) if s["camera"] != "close" else far(t, 5.2), 0, 3)
        return draw

    if place == "pot_tips":
        act, c, move = tipping_pot(a + .6)
        keys = [(a, dict(brow=.3, eyes=(10, -4))), (a + 1.1, dict(brow=.6, spread=.35, lean=-8, mouth=.7, eyes=(10, -4))), (a + 2.2, dict(brow=1.1, spread=.5, mouth=1, eyes=(12, -10))), (a + 3.5, dict(brow=1.2, lids=.5, head=12, eyes=(10, -12)))]
        def draw(t): move(t); act(t, keys); c((.45, 0, .72), K(t, (a, 5.0), (b, 5.5)), 0, 9)
        return draw

    if place == "glass":
        act, f, c, m = glass_set(s["water"], s["pebbles"], turn=22); p = acting(s, a, b, dict(look=14 if hits else 0, eyes=(8, -2))); rnd = random.Random(s["id"]); m.hide_render = not s["mark"]; home = act.at
        for h in hits: f.drop(h, (.72 + rnd.uniform(-.1, .1), -.05, 3.3), s["rise"])
        def draw(t): go(act, t, p, home); f(t); c((.18, 0, 1.62), far(t, 4.7), 0, 6)
        return draw

    if place == "dry_pond": act, c = dry_pond(); p = acting(s, a, b, dict(lean=6, eyes=(10, -8)))
    elif place == "dry_drain": act, c = dry_drain(); p = acting(s, a, b, dict(lean=4, eyes=(6, -6)))
    else:   # garden
        act, c = on_ground(-.55 if s["pot"] else -.1, 24 if do in ("look_down", "walk_in") else 8, None if not s["pot"] else (2.2, 1.3, 0) if s.get("mate") else (.95, .1, 0), True); p = acting(s, a, b, {})
    home = act.at; mate, q = None, None
    give = lambda who, thing: who.c.hold({"nut": nut, "carrot": carrot}[thing]()) if thing in ("nut", "carrot") else None; give(act, s.get("holds"))
    if s.get("mate"):   # two characters turn to each other
        side = .82; home = (home[0] if place != "garden" else -side, home[1], home[2]); act.at, act.turn = home, 34; other = s["mate"]; x = home[0] + 2 * side
        mate = Actor((x, home[1], home[2]), -34, 1.0, 1, figure(other["design"], other["who"])); tall = max(big, other["design"]["size"]); give(mate, other.get("holds")); q = acting({**s, **other, "id": s["id"] + 1}, a, b, {});
    if s["mood"] == "tired": act.drip([(.335, -.10, .34)])
    def draw(t):
        d = go(act, t, p, home); act.dripping(t, 1.4); up_ = .6 * d[2]
        if mate:
            e = q["at"](t) or (0, 0, 0); mate(t, q["keys"], at=(mate.at[0] - e[0], mate.at[1] + e[1], mate.at[2] + e[2]), talk=other["talk"], shake=q["shake"], wave=q["wave"], turn=-q["turn"](t, -mate.turn))
            c(((home[0] + mate.at[0]) / 2, 0, .88 + .5 * max(0, tall - 1) + up_), far(t, (4.9 if s["camera"] != "close" else 5.1) * max(1, tall)), K(t, (a, -5), (b, 4)), 5); return
        if place == "dry_pond": near_ = s["camera"] == "close"; c((-.62 if near_ else -.1, 0, 1.0 + .5 * max(0, big - 1) + up_), far(t, 5.3 * far_), 0, 8.5)
        elif place == "dry_drain": c((.45, .3, .74 + up_), far(t, 4.7), K(t, (a, -19), (b, -14)), 11)
        elif s["camera"] == "close": c((home[0] + .12 + d[0] * .5, 0, face + up_), far(t, (4.0 if s["design"]["kind"] == "bird" else 4.4) * far_), 0, 4)
        else: c((.15 if s["pot"] else .05, 0, .84 + .5 * max(0, big - 1) + up_), far(t, 4.7 * far_), K(t, (a, -4), (b, 3)), 5)
    return draw
