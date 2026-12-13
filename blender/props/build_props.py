"""
Build the scenery props of each world as one GLB per world (public/game/worlds/<world>/props.glb).

  Blender -b --factory-startup -P blender/props/build_props.py -- --out <dir> [--only sunset-mesa]

Each prop is one mesh object at the origin, base on z = 0 (Blender Z up; glTF Y up after export), named
<kind>_<n>. Colours are baked into COLOR_0 (linear RGB, flat-shaded low-poly facets); materials are named by
role and replaced at runtime by the world theme (graphics/themes): sandstone, chrome, dark, neon, foliage, ice, dust.
Billboards carry an empty named `screen` at the centre of the panel face; the runtime puts its neon sign there.
Deterministic: every random draw comes from random.Random(seed).
"""
import math
import os
import random
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib"))
import bmesh  # noqa: E402
import bpy  # noqa: E402

import common as C  # noqa: E402

PROP_ROLES = {
    "sandstone": ((0.6, 0.3, 0.15, 1.0), 0.0, 0.9, 0.0),
    "chrome": ((0.9, 0.9, 0.95, 1.0), 1.0, 0.12, 0.0),
    "dark": ((0.05, 0.05, 0.08, 1.0), 0.6, 0.5, 0.0),
    "neon": ((1.0, 0.2, 0.8, 1.0), 0.0, 0.5, 4.0),
    "foliage": ((0.1, 0.4, 0.15, 1.0), 0.0, 0.8, 0.0),
    "ice": ((0.75, 0.9, 1.0, 1.0), 0.0, 0.08, 0.0),
    # Translucent airborne dust (X7 dust devils): the theme draws it see-through.
    "dust": ((0.7, 0.45, 0.28, 1.0), 0.0, 1.0, 0.0),
}
C.ROLES.update(PROP_ROLES)


class PropBuilder(C.MeshBuilder):
    """MeshBuilder whose vertices carry a baked colour; flat-shaded."""

    def __init__(self, name):
        super().__init__(name)
        self.colors = {}
        self.kept = []

    def add(self, verts, faces, role, color, keep=False):
        """
        color: (r, g, b) or a function (x, y, z) -> (r, g, b). keep: these faces face the way they are wound
        (counter-clockwise seen from the front), whatever the normal recalculation decides: a lone panel has no
        inside for it to find (done_by_role restores them).
        """
        bm = self.bm
        vs = []
        for v in verts:
            bv = bm.verts.new(v)
            self.colors[bv] = color(*v) if callable(color) else color
            vs.append(bv)
        idx = self.slot(role)
        for f in faces:
            try:
                face = bm.faces.new([vs[i] for i in f])
            except ValueError:
                continue
            face.material_index = idx
            face.smooth = False
            if keep:
                face.normal_update()
                self.kept.append((face, face.normal.copy()))

    def done(self, collection=None):
        bm = self.bm
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.verts.index_update()
        colors = [self.colors.get(v, (1, 1, 1)) for v in bm.verts]
        mesh = bpy.data.meshes.new(self.name)
        bm.to_mesh(mesh)
        bm.free()
        for role in self.roles:
            mesh.materials.append(C.material(role))
        attr = mesh.color_attributes.new(name="COLOR_0", type="FLOAT_COLOR", domain="POINT")
        for i, c in enumerate(colors):
            attr.data[i].color = (c[0], c[1], c[2], 1.0)
        obj = bpy.data.objects.new(self.name, mesh)
        (collection or bpy.context.scene.collection).objects.link(obj)
        return obj


def done_by_role(pb, collection=None):
    """
    Finish a PropBuilder as an empty named after the prop with one child mesh per role. Blender 5.2's glTF exporter
    writes COLOR_0 only for a mesh's first material (the others come out white), so a prop whose baked colours matter
    on every role is split this way (Cinder Forge). The runtime instances the whole subtree either way.
    """
    bm = pb.bm
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f, n in pb.kept:
        if f.normal.dot(n) < 0:
            f.normal_flip()
    # Read the colours before adding the layer: adding it rebuilds the elements, so the dict's keys no longer match.
    colors = [pb.colors.get(v, (1, 1, 1)) for v in bm.verts]
    layer = bm.verts.layers.float_color.new("COLOR_0")
    for v, c in zip(bm.verts, colors):
        v[layer] = (c[0], c[1], c[2], 1.0)
    coll = collection or bpy.context.scene.collection
    root = bpy.data.objects.new(pb.name, None)
    coll.objects.link(root)
    for i, role in enumerate(pb.roles):
        part = bm.copy()
        bmesh.ops.delete(part, geom=[f for f in part.faces if f.material_index != i], context="FACES")
        for f in part.faces:
            f.material_index = 0
        mesh = bpy.data.meshes.new(f"{pb.name}_{role}")
        part.to_mesh(mesh)
        part.free()
        mesh.materials.append(C.material(role))
        k = mesh.color_attributes.find("COLOR_0")
        mesh.color_attributes.active_color_index = k
        mesh.color_attributes.render_color_index = k
        obj = bpy.data.objects.new(mesh.name, mesh)
        coll.objects.link(obj)
        obj.parent = root
    bm.free()
    return root


def frustum(pb, lower, upper, z0, z1, role, color, cap_bottom=False, cap_top=True, rows=1, rng=None, wobble=0.0):
    """
    Side wall between two outlines (same point count, counter-clockwise from above) at z0 and z1, split into
    `rows` bands (so baked colours can vary with height). `wobble` jitters each inner row in or out (erosion).
    """
    n = len(lower)
    verts = []
    for r in range(rows + 1):
        t = r / rows
        k = 1.0 + (rng.uniform(-wobble, wobble) if (rng and 0 < r < rows) else 0.0)
        cx = sum(p[0] for p in lower) / n * (1 - t) + sum(p[0] for p in upper) / n * t
        cy = sum(p[1] for p in lower) / n * (1 - t) + sum(p[1] for p in upper) / n * t
        for i in range(n):
            x = lower[i][0] + (upper[i][0] - lower[i][0]) * t
            y = lower[i][1] + (upper[i][1] - lower[i][1]) * t
            verts.append((cx + (x - cx) * k, cy + (y - cy) * k, z0 + (z1 - z0) * t))
    faces = []
    for r in range(rows):
        for i in range(n):
            j = (i + 1) % n
            a, b = r * n + i, r * n + j
            faces.append((a, b, n + b, n + a))
    if cap_top:
        faces.append(tuple(range(rows * n, (rows + 1) * n)))
    if cap_bottom:
        faces.append(tuple(range(n - 1, -1, -1)))
    pb.add(verts, faces, role, color)


def ring(cx, cy, r, n, rng=None, jitter=0.0, phase=0.0):
    pts = []
    for i in range(n):
        a = phase + i / n * math.tau
        rr = r * (1.0 + (rng.uniform(-jitter, jitter) if rng else 0.0))
        pts.append((cx + rr * math.cos(a), cy + rr * math.sin(a)))
    return pts


def scale_outline(pts, s, cx=0.0, cy=0.0):
    return [(cx + (x - cx) * s, cy + (y - cy) * s) for (x, y) in pts]


def box(pb, x0, x1, y0, y1, z0, z1, role, color):
    frustum(pb, [(x0, y0), (x1, y0), (x1, y1), (x0, y1)], [(x0, y0), (x1, y0), (x1, y1), (x0, y1)], z0, z1, role, color, cap_bottom=True)


def slab(pb, outline_xz, y0, y1, role, color):
    """A closed prism: an outline in the X-Z plane (counter-clockwise seen from -Y) extruded from y0 to y1."""
    n = len(outline_xz)
    verts = [(x, y0, z) for (x, z) in outline_xz] + [(x, y1, z) for (x, z) in outline_xz]
    faces = [tuple(range(n - 1, -1, -1)), tuple(range(n, 2 * n))]
    for i in range(n):
        j = (i + 1) % n
        faces.append((i, j, n + j, n + i))
    pb.add(verts, faces, role, color)


def lerp3(a, b, t):
    return tuple(a[k] + (b[k] - a[k]) * t for k in range(3))


# ---------------------------------------------------------------------------
# Sunset Mesa
# ---------------------------------------------------------------------------

def sandstone(seed):
    """Strata colour by height: rust bands with pale layers, darker at the foot."""
    rng = random.Random(seed)
    bands = [rng.uniform(0, 1) for _ in range(64)]
    rust = (0.42, 0.13, 0.05)
    clay = (0.62, 0.27, 0.11)
    pale = (0.78, 0.48, 0.26)

    def f(x, y, z):
        b = bands[int(z / 5.5) % 64]
        c = lerp3(rust, clay, b) if b < 0.75 else lerp3(clay, pale, (b - 0.75) * 4)
        foot = min(1.0, z / 25.0)
        return lerp3((0.22, 0.08, 0.04), c, 0.45 + 0.55 * foot)

    return f


def build_mesa(name, seed, radius, height, tiers):
    rng = random.Random(seed)
    pb = PropBuilder(name)
    n = rng.randint(13, 18)
    base = ring(0, 0, radius, n, rng, 0.18, rng.uniform(0, math.tau))
    col = sandstone(seed)
    z = 0.0
    cur = base
    for t in range(tiers):
        h = height * (0.55 if t == 0 else 0.45 / (tiers - 1)) if tiers > 1 else height
        top = scale_outline(cur, rng.uniform(0.86, 0.94))
        frustum(pb, cur, top, z, z + h, "sandstone", col, cap_bottom=(t == 0), cap_top=True, rows=max(1, round(h / 5.5)), rng=rng, wobble=0.035)
        z += h
        if t < tiers - 1:
            # Ledge: next tier starts inset on the cap.
            cur = scale_outline(top, rng.uniform(0.62, 0.78))
            cx = rng.uniform(-0.12, 0.12) * radius
            cy = rng.uniform(-0.12, 0.12) * radius
            cur = [(x + cx, y + cy) for (x, y) in cur]
            # A short vertical rise from the ledge so the tiers read as steps.
            frustum(pb, cur, cur, z, z + 0.01, "sandstone", col, cap_top=False)
    return pb.done()


def build_spire(name, seed, height):
    rng = random.Random(seed)
    pb = PropBuilder(name)
    col = sandstone(seed + 7)
    z = 0.0
    r = height * 0.16
    segs = 5
    cur = ring(0, 0, r, 8, rng, 0.15)
    for i in range(segs):
        h = height / segs
        s = rng.uniform(0.7, 0.95) if i < segs - 1 else 0.45
        nxt = scale_outline(cur, s)
        off = (rng.uniform(-0.1, 0.1) * r, rng.uniform(-0.1, 0.1) * r)
        nxt = [(x + off[0], y + off[1]) for (x, y) in nxt]
        frustum(pb, cur, nxt, z, z + h, "sandstone", col, cap_bottom=(i == 0), cap_top=(i == segs - 1), rows=max(1, round(h / 5.5)), rng=rng, wobble=0.05)
        cur, z = nxt, z + h
    # Balanced cap rock (hoodoo).
    cx = sum(p[0] for p in cur) / len(cur)
    cy = sum(p[1] for p in cur) / len(cur)
    capr = ring(cx, cy, r * 0.7, 8, rng, 0.1)
    frustum(pb, scale_outline(capr, 0.8, cx, cy), capr, z, z + height * 0.06, "sandstone", col, cap_bottom=True)
    return pb.done()


def build_pylon(name):
    """Chrome obelisk with a neon pyramidion and band."""
    pb = PropBuilder(name)
    sq = lambda s: [(-s, -s), (s, -s), (s, s), (-s, s)]  # noqa: E731
    frustum(pb, sq(2.2), sq(2.4), 0, 1.2, "dark", (1, 1, 1), cap_bottom=True)
    frustum(pb, sq(1.6), sq(0.9), 1.2, 34.0, "chrome", (1, 1, 1), cap_top=False)
    frustum(pb, sq(0.98), sq(0.98), 27.0, 28.0, "neon", (1, 1, 1), cap_top=False)
    pb.add([(0.9, 0.9, 34.0), (-0.9, 0.9, 34.0), (-0.9, -0.9, 34.0), (0.9, -0.9, 34.0), (0, 0, 37.0)], [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4)], "neon", (1, 1, 1))
    return pb.done()


def build_billboard(name):
    """Retro roadside billboard: two chrome legs, a dark frame; the sign panel (runtime) faces Blender -Y."""
    pb = PropBuilder(name)
    w, h, z0 = 26.0, 11.0, 9.0
    for x in (-w * 0.3, w * 0.3):
        box(pb, x - 0.5, x + 0.5, -0.5, 0.5, 0, z0, "chrome", (1, 1, 1))
    box(pb, -w / 2 - 0.8, w / 2 + 0.8, 0.0, 1.2, z0 - 0.8, z0 + h + 0.8, "dark", (1, 1, 1))
    # Neon trim along the top edge.
    box(pb, -w / 2 - 0.8, w / 2 + 0.8, -0.25, 0.05, z0 + h + 0.5, z0 + h + 0.8, "neon", (1, 1, 1))
    obj = pb.done()
    C.socket("screen", (0.0, -0.06, z0 + h / 2), parent=obj)
    return obj


def build_cactus(name, seed):
    rng = random.Random(seed)
    pb = PropBuilder(name)
    green = (0.05, 0.16, 0.06)
    hi = (0.12, 0.3, 0.1)

    def col(x, y, z):
        return lerp3(green, hi, 0.5 + 0.5 * math.sin(math.atan2(y, x) * 4))

    h = rng.uniform(7, 10)
    frustum(pb, ring(0, 0, 0.55, 8), ring(0, 0, 0.45, 8), 0, h, "foliage", col)
    for side in (-1, 1):
        if rng.random() < 0.85:
            a0 = rng.uniform(2.5, 4.5)
            ax = side * 1.6
            frustum(pb, ring(ax, 0, 0.35, 6), ring(ax, 0, 0.3, 6), a0, a0 + rng.uniform(2.5, 4), "foliage", col)
            # elbow: a short horizontal stub from the trunk to the arm
            box(pb, min(0, ax), max(0, ax), -0.3, 0.3, a0 - 0.3, a0 + 0.3, "foliage", green)
    return pb.done()


def build_dust_devil(name, seed, height=150.0):
    """A dust devil (X7 set piece): a leaning, twisted funnel of dust, narrow at the ground and wide at the top,
    open at both ends. Role "dust" (the theme draws it translucent); denser and warmer near the ground."""
    rng = random.Random(seed)
    pb = PropBuilder(name)
    n, rows = 10, 12
    low = (0.62, 0.38, 0.2)
    high = (0.85, 0.6, 0.42)
    lean = [rng.uniform(0.0, math.tau) for _ in range(2)]

    def centre(t):
        return (9.0 * math.sin(t * 2.4 + lean[0]) * t, 6.0 * math.sin(t * 1.5 + lean[1]) * t)

    outlines = []
    for r in range(rows + 1):
        t = r / rows
        cx, cy = centre(t)
        rad = 3.5 + 34.0 * t ** 1.6
        outlines.append(ring(cx, cy, rad, n, rng, 0.08, phase=t * 2.6))
    for r in range(rows):
        t0, t1 = r / rows, (r + 1) / rows
        frustum(pb, outlines[r], outlines[r + 1], height * t0, height * t1, "dust", lambda x, y, z: lerp3(low, high, z / height), cap_top=False)
    return pb.done()


def build_boulder(name, seed):
    """§S: a weathered sandstone boulder (near-track clusters on the desert floor)."""
    rng = random.Random(seed)
    pb = PropBuilder(name)
    col = sandstone(seed + 3)
    base = ring(0, 0, 4.0, 7, rng, 0.25, rng.uniform(0, math.tau))
    mid = scale_outline(base, rng.uniform(0.85, 1.0))
    top = scale_outline(base, rng.uniform(0.35, 0.55), rng.uniform(-0.6, 0.6), rng.uniform(-0.6, 0.6))
    frustum(pb, base, mid, 0, 2.6, "sandstone", col, cap_bottom=True, cap_top=False, rng=rng)
    frustum(pb, mid, top, 2.6, 5.0, "sandstone", col, cap_top=True, rng=rng)
    return pb.done()


def build_chevron(name):
    """§S: a corner board for the outside of a tight bend, on its own chrome pole: 37 m tall like the pylons (the
    theme stretches it so the board stands just above the deck; the board is modelled 1.6 m tall so the stretch
    makes it about 4 m). Two neon chevrons, slabs through the panel, point along +X from either face."""
    pb = PropBuilder(name)
    sq = lambda s: [(-s, -s), (s, -s), (s, s), (-s, s)]  # noqa: E731
    w, t, z0, h = 10.0, 0.3, 35.4, 1.6
    frustum(pb, sq(0.35), sq(0.25), 0, z0, "chrome", (1, 1, 1), cap_bottom=True, cap_top=False)
    box(pb, -w / 2, w / 2, -t, t, z0, z0 + h, "chrome", (1, 1, 1))
    e = t + 0.06
    lo, mid, hi = z0 + 0.15, z0 + h / 2, z0 + h - 0.15
    for cx in (-1.8, 1.4):
        slab(pb, [(cx - 1.2, hi), (cx, mid), (cx + 1.0, mid), (cx - 0.2, hi)][::-1], -e, e, "neon", (1, 1, 1))
        slab(pb, [(cx - 1.2, lo), (cx - 0.2, lo), (cx + 1.0, mid), (cx, mid)], -e, e, "neon", (1, 1, 1))
    return pb.done()


def build_sunset_mesa(out_dir):
    C.reset_scene()
    objs = []
    objs.append(build_mesa("mesa_0", 11, 70, 95, 2))
    objs.append(build_mesa("mesa_1", 23, 95, 70, 1))
    objs.append(build_mesa("mesa_2", 37, 55, 130, 3))
    objs.append(build_spire("spire_0", 41, 75))
    objs.append(build_spire("spire_1", 53, 48))
    objs.append(build_pylon("pylon_0"))
    objs.append(build_billboard("billboard_0"))
    objs.append(build_cactus("cactus_0", 61))
    objs.append(build_cactus("cactus_1", 67))
    objs.append(build_dust_devil("dustdevil_0", 71))
    objs.append(build_boulder("boulder_0", 79))
    objs.append(build_chevron("chevron_0"))
    export(out_dir, "sunset-mesa", objs)


# ---------------------------------------------------------------------------
# Neon Bay
# ---------------------------------------------------------------------------

def build_tower(name, seed, height, width):
    """Stepped synthwave skyscraper: setbacks with neon bands at each step and an antenna."""
    rng = random.Random(seed)
    pb = PropBuilder(name)
    steps = rng.randint(3, 4)
    w = width
    d = width * rng.uniform(0.7, 1.0)
    z = 0.0
    shade_lo = (0.025, 0.012, 0.05)
    shade_hi = (0.07, 0.03, 0.12)
    for i in range(steps):
        h = height * (0.5 if i == 0 else 0.5 / (steps - 1))
        col = lambda x, y, zz, z0=z, hh=h: lerp3(shade_lo, shade_hi, (zz - z0) / max(hh, 1))  # noqa: E731
        box(pb, -w / 2, w / 2, -d / 2, d / 2, z, z + h, "dark", col)
        # neon band hugging the setback edge
        frustum(
            pb,
            [(-w / 2 - 0.3, -d / 2 - 0.3), (w / 2 + 0.3, -d / 2 - 0.3), (w / 2 + 0.3, d / 2 + 0.3), (-w / 2 - 0.3, d / 2 + 0.3)],
            [(-w / 2 - 0.3, -d / 2 - 0.3), (w / 2 + 0.3, -d / 2 - 0.3), (w / 2 + 0.3, d / 2 + 0.3), (-w / 2 - 0.3, d / 2 + 0.3)],
            z + h - 1.6,
            z + h - 0.4,
            "neon",
            (1, 1, 1),
            cap_top=False,
        )
        z += h
        w *= rng.uniform(0.62, 0.78)
        d *= rng.uniform(0.62, 0.78)
    box(pb, -0.6, 0.6, -0.6, 0.6, z, z + height * 0.12, "chrome", (1, 1, 1))
    box(pb, -1.0, 1.0, -1.0, 1.0, z + height * 0.12, z + height * 0.12 + 2.0, "neon", (1, 1, 1))
    return pb.done()


def build_pyramid(name, base, height):
    pb = PropBuilder(name)
    b = base / 2
    dark = (0.03, 0.015, 0.06)
    pb.add([(-b, -b, 0), (b, -b, 0), (b, b, 0), (-b, b, 0), (0, 0, height)], [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4), (3, 2, 1, 0)], "dark", dark)
    # Neon edges: thin rails up the four corners.
    t = 0.9
    for (cx, cy) in ((-b, -b), (b, -b), (b, b), (-b, b)):
        pb.add(
            [(cx - t, cy, 0), (cx + t, cy, 0), (t * 0.3, 0, height), (-t * 0.3, 0, height)],
            [(0, 1, 2, 3), (3, 2, 1, 0)],
            "neon",
            (1, 1, 1),
        )
    return pb.done()


def build_palm(name, seed):
    """Synthwave palm: a leaning, curving trunk and drooping fronds (silhouettes against the sun)."""
    rng = random.Random(seed)
    pb = PropBuilder(name)
    h = rng.uniform(13, 18)
    lean = rng.uniform(1.5, 3.5)
    segs = 7
    trunk = (0.05, 0.025, 0.04)
    pts = []
    for i in range(segs + 1):
        t = i / segs
        pts.append((lean * t * t, 0.0, h * t, 0.42 - 0.18 * t))
    for i in range(segs):
        x0, y0, z0, r0 = pts[i]
        x1, y1, z1, r1 = pts[i + 1]
        frustum(pb, ring(x0, y0, r0, 6), ring(x1, y1, r1, 6), z0, z1, "dark", trunk, cap_top=(i == segs - 1))
    tx, ty, tz, _ = pts[-1]
    leaf = (0.03, 0.06, 0.05)
    fronds = rng.randint(7, 9)
    for k in range(fronds):
        a = k / fronds * math.tau + rng.uniform(-0.2, 0.2)
        L = rng.uniform(6, 8.5)
        ca, sa = math.cos(a), math.sin(a)
        # perpendicular for the leaf width
        px, py = -sa, ca
        verts = []
        faces = []
        n = 5
        for j in range(n + 1):
            t = j / n
            r = L * t
            drop = 3.2 * t * t
            wdt = 1.1 * math.sin(math.pi * min(1.0, t * 1.1)) + 0.05
            cx, cy, cz = tx + ca * r, ty + sa * r, tz + 0.6 - drop
            verts.append((cx - px * wdt, cy - py * wdt, cz))
            verts.append((cx + px * wdt, cy + py * wdt, cz))
        for j in range(n):
            a0 = 2 * j
            faces.append((a0, a0 + 1, a0 + 3, a0 + 2))
            faces.append((a0 + 2, a0 + 3, a0 + 1, a0))
        pb.add(verts, faces, "foliage", leaf)
    return pb.done()


def build_airship(name, length=64.0, radius=8.5):
    """A drifting advertising airship (IMPLEMENTATION X2 set piece): a faceted dark envelope with neon bands,
    a gondola and four tail fins. Nose along +Y (glTF -Z), so the runtime can point it along its path."""
    pb = PropBuilder(name)
    hull = (0.035, 0.02, 0.07)
    belly = (0.02, 0.012, 0.04)
    zc = radius + 4.0  # the gondola hangs below; the prop's base stays on z = 0
    n = 10
    stations = 9
    rings = []
    for i in range(stations + 1):
        t = i / stations
        y = (t - 0.5) * length
        # Fuller toward the nose (t = 1), tapering to the tail.
        r = radius * (math.sin(math.pi * (0.04 + 0.96 * t) ** 0.8) ** 0.75)
        r = max(r, 0.25)
        rings.append([(r * math.cos(2 * math.pi * k / n), y, zc + r * math.sin(2 * math.pi * k / n)) for k in range(n)])
    for i in range(stations):
        band = i in (3, 6)  # two glowing bands round the envelope
        for k in range(n):
            a0, a1 = rings[i][k], rings[i][(k + 1) % n]
            b0, b1 = rings[i + 1][k], rings[i + 1][(k + 1) % n]
            if band:
                # A thin neon strip in the middle of the panel, dark either side.
                m0 = tuple(a0[j] + (b0[j] - a0[j]) * 0.42 for j in range(3))
                m1 = tuple(a1[j] + (b1[j] - a1[j]) * 0.42 for j in range(3))
                n0 = tuple(a0[j] + (b0[j] - a0[j]) * 0.58 for j in range(3))
                n1 = tuple(a1[j] + (b1[j] - a1[j]) * 0.58 for j in range(3))
                pb.add([a0, a1, m1, m0], [(0, 1, 2, 3)], "dark", hull)
                pb.add([m0, m1, n1, n0], [(0, 1, 2, 3)], "neon", (1, 1, 1))
                pb.add([n0, n1, b1, b0], [(0, 1, 2, 3)], "dark", hull)
            else:
                lower = (a0[2] + a1[2]) * 0.5 < zc - radius * 0.3
                pb.add([a0, a1, b1, b0], [(0, 1, 2, 3)], "dark", belly if lower else hull)
    # End caps.
    pb.add(rings[0], [tuple(reversed(range(n)))], "dark", hull)
    pb.add(rings[-1], [tuple(range(n))], "dark", hull)
    # Gondola with a lit window strip.
    box(pb, -1.6, 1.6, -2.0, 9.0, 0.0, 2.6, "dark", belly)
    box(pb, -1.68, 1.68, -1.0, 8.0, 1.2, 1.8, "neon", (1, 1, 1))
    for (y0, y1) in ((0.0, 0.5), (6.5, 7.0)):
        box(pb, -0.25, 0.25, y0, y1, 2.6, zc - radius * 0.86, "dark", hull)
    # Tail fins: four flat plates in a cross.
    yt = -length * 0.5
    fin = 7.5
    for ang in (0.25, 0.75, 1.25, 1.75):
        c, s_ = math.cos(math.pi * ang), math.sin(math.pi * ang)
        r0 = radius * 0.35
        p = [
            (r0 * c, yt + 11.0, zc + r0 * s_),
            ((r0 + fin) * c, yt + 4.0, zc + (r0 + fin) * s_),
            ((r0 + fin) * c, yt + 0.5, zc + (r0 + fin) * s_),
            (r0 * 0.5 * c, yt + 1.5, zc + r0 * 0.5 * s_),
        ]
        pb.add(p, [(0, 1, 2, 3), (3, 2, 1, 0)], "dark", hull)
        e = [p[1], p[2], (p[2][0] * 1.0, p[2][1] + 0.01, p[2][2] + 0.35), (p[1][0], p[1][1], p[1][2] + 0.35)]
        pb.add(e, [(0, 1, 2, 3), (3, 2, 1, 0)], "neon", (1, 1, 1))
    return pb.done()


def build_lamp(name):
    """§S: a streetlight for lining the road: a tapered chrome pole 37 m tall (the theme stretches it to rise
    above the deck, as the pylons) with an arm along +X (toward the road) and a neon bar under it."""
    pb = PropBuilder(name)
    sq = lambda s: [(-s, -s), (s, -s), (s, s), (-s, s)]  # noqa: E731
    frustum(pb, sq(0.55), sq(0.3), 0, 35.0, "chrome", (1, 1, 1), cap_bottom=True, cap_top=False)
    box(pb, -0.4, 4.6, -0.3, 0.3, 35.0, 35.7, "chrome", (1, 1, 1))
    box(pb, 1.0, 4.4, -0.35, 0.35, 34.5, 35.0, "neon", (1, 1, 1))
    box(pb, -0.35, 0.35, -0.35, 0.35, 35.7, 37.0, "neon", (1, 1, 1))
    return pb.done()


def build_sign(name):
    """§S: a tall vertical neon sign on a pole: a dark panel (8 x 24 m, its centre 72 m up) framed in neon, with
    lit bars across both faces. Scaled so the panel stands beside the deck."""
    pb = PropBuilder(name)
    shade = (0.03, 0.015, 0.05)
    box(pb, -0.7, 0.7, -0.7, 0.7, 0, 60.0, "dark", shade)
    w, d, z0, z1 = 4.0, 0.6, 60.0, 84.0
    box(pb, -w, w, -d, d, z0, z1, "dark", shade)
    f = 0.35
    for (x0, x1, za, zb) in ((-w - f, w + f, z1, z1 + f), (-w - f, w + f, z0 - f, z0), (-w - f, -w, z0, z1), (w, w + f, z0, z1)):
        box(pb, x0, x1, -d - 0.05, d + 0.05, za, zb, "neon", (1, 1, 1))
    for k in range(5):
        zc = z0 + 3.0 + k * 4.4
        half = w * (0.75 if k % 2 else 0.55)
        box(pb, -half, half, -d - 0.06, d + 0.06, zc, zc + 1.6, "neon", (1, 1, 1))
    return pb.done()


def build_neon_bay(out_dir):
    C.reset_scene()
    objs = [
        build_tower("tower_0", 101, 210, 46),
        build_tower("tower_1", 113, 160, 38),
        build_tower("tower_2", 127, 260, 52),
        build_pyramid("pyramid_0", 90, 70),
        build_palm("palm_0", 131),
        build_palm("palm_1", 137),
        build_palm("palm_2", 149),
        build_airship("airship_0"),
        build_lamp("lamp_0"),
        build_sign("sign_0"),
    ]
    export(out_dir, "neon-bay", objs)



# ---------------------------------------------------------------------------
# Cryo Station
# ---------------------------------------------------------------------------

def glacial(seed):
    """Ice colour by height: deep blue at the foot, pale cyan bands, near-white snow on top."""
    rng = random.Random(seed)
    bands = [rng.uniform(0, 1) for _ in range(64)]
    deep = (0.05, 0.16, 0.32)
    mid = (0.32, 0.62, 0.86)
    snow = (0.86, 0.94, 1.0)

    def f(x, y, z):
        b = bands[int(z / 4.0) % 64]
        c = lerp3(deep, mid, 0.35 + 0.65 * b)
        return c

    def top(height):
        def g(x, y, z):
            return snow if z > height * 0.92 else f(x, y, z)
        return g

    return f, top


def build_ice_spire(name, seed, height, lean=0.12):
    """Jagged crystal: a few faceted shards from one base, the tallest in the middle."""
    rng = random.Random(seed)
    pb = PropBuilder(name)
    col, _ = glacial(seed)
    shards = rng.randint(3, 5)
    for k in range(shards):
        h = height * (1.0 if k == 0 else rng.uniform(0.35, 0.7))
        r = height * rng.uniform(0.07, 0.11) * (1.0 if k == 0 else 0.8)
        a = rng.uniform(0, math.tau)
        off = 0.0 if k == 0 else height * rng.uniform(0.08, 0.16)
        cx, cy = off * math.cos(a), off * math.sin(a)
        n = rng.choice((5, 6))
        base = ring(cx, cy, r, n, rng, 0.2, rng.uniform(0, math.tau))
        tilt = lean if k == 0 else rng.uniform(0.1, 0.35)
        tx, ty = cx + math.cos(a) * h * tilt, cy + math.sin(a) * h * tilt
        mid = scale_outline(base, 0.75, cx, cy)
        mid = [(x + (tx - cx) * 0.55, y + (ty - cy) * 0.55) for (x, y) in mid]
        frustum(pb, base, mid, 0, h * 0.55, "ice", col, cap_bottom=True, cap_top=False)
        top = [(tx + (x - cx) * 0.05, ty + (y - cy) * 0.05) for (x, y) in base]
        frustum(pb, mid, top, h * 0.55, h, "ice", lambda x, y, z: lerp3(col(x, y, z), (0.9, 0.97, 1.0), 0.6), cap_top=True)
    return pb.done()


def build_glacier(name, seed, radius, height):
    """Flat-topped ice shelf with a snow cap and crevassed sides."""
    rng = random.Random(seed)
    pb = PropBuilder(name)
    col, top = glacial(seed)
    n = rng.randint(14, 20)
    base = ring(0, 0, radius, n, rng, 0.2, rng.uniform(0, math.tau))
    upper = scale_outline(base, rng.uniform(0.8, 0.9))
    frustum(pb, base, upper, 0, height, "ice", top(height), cap_bottom=True, cap_top=True, rows=max(1, round(height / 4.0)), rng=rng, wobble=0.05)
    return pb.done()


def build_control_tower(name, seed, height):
    """CRT control tower: a chrome stalk, a dark cab with a band of glowing screens, a dish on the roof."""
    rng = random.Random(seed)
    pb = PropBuilder(name)
    frustum(pb, ring(0, 0, 3.2, 8), ring(0, 0, 2.2, 8), 0, height, "chrome", (1, 1, 1), cap_bottom=True, cap_top=False)
    cab_z = height
    frustum(pb, ring(0, 0, 4.0, 8, phase=math.pi / 8), ring(0, 0, 7.5, 8, phase=math.pi / 8), cab_z, cab_z + 3.0, "dark", (0.03, 0.04, 0.08), cap_bottom=True, cap_top=False)
    frustum(pb, ring(0, 0, 7.6, 8, phase=math.pi / 8), ring(0, 0, 7.6, 8, phase=math.pi / 8), cab_z + 3.0, cab_z + 5.5, "neon", (1, 1, 1), cap_top=False)
    frustum(pb, ring(0, 0, 7.5, 8, phase=math.pi / 8), ring(0, 0, 5.0, 8, phase=math.pi / 8), cab_z + 5.5, cab_z + 8.0, "dark", (0.03, 0.04, 0.08))
    # Roof mast and dish.
    box(pb, -0.3, 0.3, -0.3, 0.3, cab_z + 8.0, cab_z + 8.0 + rng.uniform(6, 10), "chrome", (1, 1, 1))
    frustum(pb, ring(0, 0, 0.4, 10), ring(0, 0, 3.0, 10), cab_z + 8.5, cab_z + 9.5, "chrome", (1, 1, 1), cap_top=False)
    return pb.done()


def build_dome(name, radius):
    """Research dome: stacked rings approximating a hemisphere, a neon ring at the foot and a skylight."""
    pb = PropBuilder(name)
    rows = 6
    prev = ring(0, 0, radius, 16)
    z = 0.0
    frustum(pb, ring(0, 0, radius + 0.6, 16), ring(0, 0, radius + 0.6, 16), 0, 1.0, "neon", (1, 1, 1), cap_top=False)
    for i in range(1, rows + 1):
        a = i / rows * math.pi / 2
        r = radius * math.cos(a) if i < rows else radius * 0.18
        nz = radius * 0.8 * math.sin(a)
        cur = ring(0, 0, r, 16)
        frustum(pb, prev, cur, z, nz, "chrome" if i % 2 else "dark", (1, 1, 1) if i % 2 else (0.05, 0.07, 0.12), cap_top=(i == rows))
        prev, z = cur, nz
    return pb.done()


def build_mast(name):
    """Lattice-ish radio mast (a tapered square stalk) with neon bands and a beacon."""
    pb = PropBuilder(name)
    sq = lambda s: [(-s, -s), (s, -s), (s, s), (-s, s)]  # noqa: E731
    frustum(pb, sq(1.8), sq(2.0), 0, 1.0, "dark", (0.04, 0.05, 0.08), cap_bottom=True)
    frustum(pb, sq(1.0), sq(0.35), 1.0, 36.0, "chrome", (1, 1, 1), cap_top=False)
    for z in (12.0, 24.0):
        w = 1.0 - (z / 36.0) * 0.65 + 0.06
        frustum(pb, sq(w), sq(w), z, z + 1.0, "neon", (1, 1, 1), cap_top=False)
    box(pb, -0.6, 0.6, -0.6, 0.6, 36.0, 37.4, "neon", (1, 1, 1))
    return pb.done()


def build_ice_rock(name, seed):
    """§S: a squat cluster of ice shards (near-track dressing on the ice floor), about 22 m tall."""
    rng = random.Random(seed)
    pb = PropBuilder(name)
    col, _ = glacial(seed)
    for k in range(4):
        h = 22.0 * (1.0 if k == 0 else rng.uniform(0.4, 0.7))
        r = h * rng.uniform(0.16, 0.22)
        a = rng.uniform(0, math.tau)
        off = 0.0 if k == 0 else rng.uniform(4.0, 7.0)
        cx, cy = off * math.cos(a), off * math.sin(a)
        base = ring(cx, cy, r, 5, rng, 0.2, rng.uniform(0, math.tau))
        tilt = rng.uniform(0.15, 0.4)
        tx, ty = cx + math.cos(a) * h * tilt, cy + math.sin(a) * h * tilt
        mid = [(x + (tx - cx) * 0.5, y + (ty - cy) * 0.5) for (x, y) in scale_outline(base, 0.7, cx, cy)]
        frustum(pb, base, mid, 0, h * 0.5, "ice", col, cap_bottom=True, cap_top=False)
        tip = [(tx + (x - cx) * 0.05, ty + (y - cy) * 0.05) for (x, y) in base]
        frustum(pb, mid, tip, h * 0.5, h, "ice", lambda x, y, z: lerp3(col(x, y, z), (0.9, 0.97, 1.0), 0.6), cap_top=True)
    return pb.done()


def build_crate(name):
    """§S: a cargo container (12 x 5 x 5 m, long along X) with a neon stripe round it and snow on the roof."""
    pb = PropBuilder(name)
    shell = lambda x, y, z: lerp3((0.04, 0.05, 0.09), (0.1, 0.13, 0.2), z / 5.0)  # noqa: E731
    box(pb, -6.0, 6.0, -2.5, 2.5, 0, 5.0, "dark", shell)
    box(pb, -5.9, 5.9, -2.4, 2.4, 5.0, 5.35, "dark", (0.82, 0.9, 0.98))
    band = [(-6.05, -2.55), (6.05, -2.55), (6.05, 2.55), (-6.05, 2.55)]
    frustum(pb, band, band, 2.2, 2.8, "neon", (1, 1, 1), cap_top=False)
    return pb.done()


def build_cryo_station(out_dir):
    C.reset_scene()
    objs = [
        build_ice_spire("spire_0", 201, 90),
        build_ice_spire("spire_1", 211, 55, lean=0.25),
        build_ice_spire("spire_2", 223, 130, lean=0.05),
        build_glacier("glacier_0", 229, 90, 40),
        build_glacier("glacier_1", 233, 140, 26),
        build_control_tower("tower_0", 241, 42),
        build_dome("dome_0", 26),
        build_mast("mast_0"),
        build_ice_rock("icerock_0", 251),
        build_crate("crate_0"),
    ]
    export(out_dir, "cryo-station", objs)


# ---------------------------------------------------------------------------
# Jade Ruins
# ---------------------------------------------------------------------------

def mossy(seed):
    """Weathered temple stone: grey-green blocks with moss creeping up from the foot, varying by course."""
    rng = random.Random(seed)
    courses = [rng.uniform(0, 1) for _ in range(64)]
    stone = (0.2, 0.24, 0.2)
    pale = (0.36, 0.4, 0.33)
    moss = (0.06, 0.2, 0.08)

    def f(x, y, z):
        c = lerp3(stone, pale, courses[int(z / 2.5) % 64])
        return lerp3(moss, c, min(1.0, 0.35 + z / 18.0))

    return f


def build_temple(name, seed, base, height, steps):
    """Stepped pyramid with a stairway up the front, a shrine on top and a neon glyph band round the shrine."""
    rng = random.Random(seed)
    pb = PropBuilder(name)
    col = mossy(seed)
    sh = height / (steps + 1)
    top = base * 0.28
    for k in range(steps):
        b0 = base / 2 - (base / 2 - top / 2) * k / steps
        b1 = base / 2 - (base / 2 - top / 2) * (k + 1) / steps
        z0, z1 = k * sh, (k + 1) * sh
        # Each terrace: a slightly battered wall, then a ledge.
        frustum(pb, [(-b0, -b0), (b0, -b0), (b0, b0), (-b0, b0)], [(-b0 * 0.97, -b0 * 0.97), (b0 * 0.97, -b0 * 0.97), (b0 * 0.97, b0 * 0.97), (-b0 * 0.97, b0 * 0.97)], z0, z1, "sandstone", col, cap_bottom=(k == 0), cap_top=False)
        frustum(pb, [(-b0 * 0.97, -b0 * 0.97), (b0 * 0.97, -b0 * 0.97), (b0 * 0.97, b0 * 0.97), (-b0 * 0.97, b0 * 0.97)], [(-b1, -b1), (b1, -b1), (b1, b1), (-b1, b1)], z1, z1, "sandstone", col, cap_top=(k == steps - 1))
    # Stairway up the -Y face: a ramp of steps.
    sw = base * 0.09
    n = steps * 4
    for i in range(n):
        t0, t1 = i / n, (i + 1) / n
        y0 = -(base / 2 - (base / 2 - top / 2) * t0) - 1.5
        z0, z1 = t0 * steps * sh, t1 * steps * sh
        box(pb, -sw, sw, y0, y0 + (base / 2 - top / 2) / n + 1.5, z0, z1, "sandstone", lerp3(col(0, 0, z1), (0.5, 0.52, 0.45), 0.3))
    # Shrine: a block with a doorway band of neon glyphs, and a roof comb.
    zs = steps * sh
    hs = top * 0.36
    box(pb, -hs, hs, -hs, hs, zs, zs + sh * 0.9, "sandstone", col)
    frustum(pb, [(-hs - 0.3, -hs - 0.3), (hs + 0.3, -hs - 0.3), (hs + 0.3, hs + 0.3), (-hs - 0.3, hs + 0.3)], [(-hs - 0.3, -hs - 0.3), (hs + 0.3, -hs - 0.3), (hs + 0.3, hs + 0.3), (-hs - 0.3, hs + 0.3)], zs + sh * 0.45, zs + sh * 0.6, "neon", (1, 1, 1), cap_top=False)
    box(pb, -hs * 0.7, hs * 0.7, -0.8, 0.8, zs + sh * 0.9, zs + sh * 0.9 + rng.uniform(4, 7), "sandstone", col)
    return pb.done()


def build_column(name, seed, height, broken):
    """Ruined column: base plinth, a fluted shaft in drums (the top drums missing if broken), maybe a capital."""
    rng = random.Random(seed)
    pb = PropBuilder(name)
    col = mossy(seed)
    r = height * 0.075
    box(pb, -r * 1.6, r * 1.6, -r * 1.6, r * 1.6, 0, r * 0.9, "sandstone", col)
    drums = 6
    keep = rng.randint(2, 4) if broken else drums
    dz = (height - r * 2.2) / drums
    z = r * 0.9
    for i in range(keep):
        off = rng.uniform(-0.25, 0.25) * r if broken else 0.0
        frustum(pb, ring(off, 0, r, 10, phase=i * 0.3), ring(off, 0, r * 0.97, 10, phase=i * 0.3), z, z + dz * 0.97, "sandstone", col, cap_bottom=True, cap_top=True)
        z += dz
    if not broken:
        box(pb, -r * 1.5, r * 1.5, -r * 1.5, r * 1.5, z, z + r * 1.3, "sandstone", col)
        # A thin neon glyph ring under the capital.
        frustum(pb, ring(0, 0, r * 1.02, 10), ring(0, 0, r * 1.02, 10), z - dz * 0.25, z - dz * 0.15, "neon", (1, 1, 1), cap_top=False)
    else:
        # A fallen drum beside it.
        a = rng.uniform(0, math.tau)
        cx, cy = math.cos(a) * r * 3.2, math.sin(a) * r * 3.2
        box(pb, cx - r, cx + r, cy - dz / 2, cy + dz / 2, 0, r * 1.8, "sandstone", col)
    return pb.done()


def build_statue(name, seed, height):
    """Temple guardian: a squat idol of stacked blocks with a heavy head, slab ears and glowing eyes."""
    rng = random.Random(seed)
    pb = PropBuilder(name)
    col = mossy(seed)
    w = height * 0.22
    box(pb, -w * 1.3, w * 1.3, -w * 1.1, w * 1.1, 0, height * 0.12, "sandstone", col)
    box(pb, -w, w, -w * 0.8, w * 0.8, height * 0.12, height * 0.55, "sandstone", col)
    hw = w * rng.uniform(1.15, 1.35)
    hz0, hz1 = height * 0.55, height * 0.95
    box(pb, -hw, hw, -w * 0.95, w * 0.95, hz0, hz1, "sandstone", col)
    for side in (-1, 1):
        box(pb, side * hw, side * (hw + w * 0.35), -w * 0.3, w * 0.3, hz0 + (hz1 - hz0) * 0.2, hz1 - (hz1 - hz0) * 0.1, "sandstone", col)
        # Eyes on the -Y face.
        ex = side * hw * 0.42
        box(pb, ex - w * 0.16, ex + w * 0.16, -w * 0.95 - 0.25, -w * 0.95, hz0 + (hz1 - hz0) * 0.55, hz0 + (hz1 - hz0) * 0.68, "neon", (1, 1, 1))
    box(pb, -hw * 0.8, hw * 0.8, -w * 0.6, w * 0.6, hz1, height, "sandstone", col)
    return pb.done()


def build_fern(name, seed, size):
    """Giant fern: arching fronds from a short stump, each a tapered strip with leaflet zig-zags."""
    rng = random.Random(seed)
    pb = PropBuilder(name)
    frustum(pb, ring(0, 0, size * 0.06, 6), ring(0, 0, size * 0.04, 6), 0, size * 0.18, "dark", (0.06, 0.05, 0.03), cap_bottom=True)
    fronds = rng.randint(9, 13)
    for k in range(fronds):
        a = k / fronds * math.tau + rng.uniform(-0.15, 0.15)
        L = size * rng.uniform(0.75, 1.0)
        rise = size * rng.uniform(0.35, 0.55)
        ca, sa = math.cos(a), math.sin(a)
        px, py = -sa, ca
        green = lerp3((0.04, 0.22, 0.06), (0.16, 0.42, 0.1), rng.uniform(0, 1))
        verts = []
        faces = []
        n = 8
        for j in range(n + 1):
            t = j / n
            r = L * t
            z = size * 0.16 + rise * math.sin(math.pi * 0.8 * t) - size * 0.25 * t * t
            wdt = size * 0.13 * math.sin(math.pi * min(1.0, t * 1.05)) + 0.05
            zig = wdt * (0.25 if j % 2 else 0.0)
            cx, cy = ca * r, sa * r
            verts.append((cx - px * (wdt + zig), cy - py * (wdt + zig), z))
            verts.append((cx + px * (wdt + zig), cy + py * (wdt + zig), z))
        for j in range(n):
            a0 = 2 * j
            faces.append((a0, a0 + 1, a0 + 3, a0 + 2))
            faces.append((a0 + 2, a0 + 3, a0 + 1, a0))
        pb.add(verts, faces, "foliage", green)
    return pb.done()


def build_lantern(name, seed):
    """§S: a stone lantern post (13 m) with a jade-glow lamp from 9.4 to 11.6 m under a pyramid roof; it stands on
    a karst pillar beside the road with the lamp at about deck height."""
    pb = PropBuilder(name)
    col = mossy(seed)
    sq = lambda s: [(-s, -s), (s, -s), (s, s), (-s, s)]  # noqa: E731
    frustum(pb, sq(1.3), sq(1.1), 0, 1.0, "sandstone", col, cap_bottom=True)
    frustum(pb, sq(0.6), sq(0.5), 1.0, 9.0, "sandstone", col, cap_top=False)
    frustum(pb, sq(1.1), sq(1.1), 9.0, 9.4, "sandstone", col, cap_bottom=True)
    box(pb, -0.8, 0.8, -0.8, 0.8, 9.4, 11.6, "neon", (1, 1, 1))
    frustum(pb, sq(1.4), sq(0.2), 11.6, 13.0, "sandstone", col, cap_bottom=True)
    return pb.done()


def build_jade_ruins(out_dir):
    C.reset_scene()
    objs = [
        build_temple("temple_0", 301, 120, 60, 6),
        build_temple("temple_1", 307, 80, 38, 4),
        build_column("column_0", 311, 22, broken=False),
        build_column("column_1", 313, 20, broken=True),
        build_column("column_2", 317, 24, broken=True),
        build_statue("statue_0", 331, 16),
        build_fern("fern_0", 337, 14),
        build_fern("fern_1", 347, 20),
        build_lantern("lantern_0", 353),
    ]
    export(out_dir, "jade-ruins", objs)


# ---------------------------------------------------------------------------
# Orbital Ring
# ---------------------------------------------------------------------------

def hoop(pb, radius, depth, thick, segments, role, color, y0=0.0):
    """A ring of rectangular section standing in the X-Z plane (axis along Y), centred on the origin."""
    verts = []
    faces = []
    for i in range(segments):
        a = i / segments * math.tau
        c, s_ = math.cos(a), math.sin(a)
        for (r, y) in ((radius, y0 - depth / 2), (radius + thick, y0 - depth / 2), (radius + thick, y0 + depth / 2), (radius, y0 + depth / 2)):
            verts.append((r * c, y, r * s_))
    for i in range(segments):
        j = (i + 1) % segments
        for k in range(4):
            k2 = (k + 1) % 4
            faces.append((i * 4 + k, j * 4 + k, j * 4 + k2, i * 4 + k2))
    pb.add(verts, faces, role, color)


def build_rib(name, radius):
    """Station rib: a chrome hoop the track runs through, a neon strip round its inner face, four clamp blocks."""
    pb = PropBuilder(name)
    hoop(pb, radius, 3.0, 2.4, 32, "chrome", (1, 1, 1))
    hoop(pb, radius - 0.15, 0.7, 0.15, 32, "neon", (1, 1, 1))
    for k in range(4):
        a = k / 4 * math.tau + math.tau / 8
        cx, cz = (radius + 1.2) * math.cos(a), (radius + 1.2) * math.sin(a)
        box(pb, cx - 2.0, cx + 2.0, -2.2, 2.2, cz - 2.0, cz + 2.0, "dark", (0.05, 0.06, 0.09))
    return pb.done()


def build_truss(name, length, width):
    """Lattice beam along X: four longerons, square frames every 10 m and a neon node light on each frame."""
    pb = PropBuilder(name)
    h = width / 2
    t = 0.35
    for (y, z) in ((-h, -h), (h, -h), (h, h), (-h, h)):
        box(pb, -length / 2, length / 2, y - t, y + t, z - t, z + t, "chrome", (1, 1, 1))
    n = int(length // 10)
    for i in range(n + 1):
        x = -length / 2 + i * length / n
        box(pb, x - t, x + t, -h, h, -h - t, -h + t, "chrome", (1, 1, 1))
        box(pb, x - t, x + t, -h, h, h - t, h + t, "chrome", (1, 1, 1))
        box(pb, x - t, x + t, -h - t, -h + t, -h, h, "chrome", (1, 1, 1))
        box(pb, x - t, x + t, h - t, h + t, -h, h, "chrome", (1, 1, 1))
        if i % 2 == 0:
            box(pb, x - 0.6, x + 0.6, -0.6, 0.6, h + t, h + t + 1.0, "neon", (1, 1, 1))
    return pb.done()


def build_solar(name, seed, span, chord):
    """Solar array: a boom with two wings of dark-blue cells in a chrome frame."""
    rng = random.Random(seed)
    pb = PropBuilder(name)
    box(pb, -span - 2, span + 2, -0.5, 0.5, -0.5, 0.5, "chrome", (1, 1, 1))
    box(pb, -2.5, 2.5, -2.5, 2.5, -2.5, 2.5, "dark", (0.05, 0.06, 0.09))
    cols, rows = 6, 3
    for side in (-1, 1):
        x0 = side * 3.0
        x1 = side * (3.0 + span)
        lo, hi = min(x0, x1), max(x0, x1)
        for c in range(cols):
            for r in range(rows):
                cx0 = lo + (hi - lo) * c / cols + 0.15
                cx1 = lo + (hi - lo) * (c + 1) / cols - 0.15
                cy0 = -chord / 2 + chord * r / rows + 0.15
                cy1 = -chord / 2 + chord * (r + 1) / rows - 0.15
                k = rng.uniform(0.85, 1.15)
                box(pb, cx0, cx1, cy0, cy1, -0.08, 0.08, "dark", (0.03 * k, 0.07 * k, 0.24 * k))
    return pb.done()


def build_module(name, radius, length):
    """Habitat module: a chrome drum with dark end caps, a neon window band and a docking collar (along Z)."""
    pb = PropBuilder(name)
    n = 12
    frustum(pb, ring(0, 0, radius * 0.55, n), ring(0, 0, radius, n), 0, 2.0, "dark", (0.05, 0.06, 0.09), cap_bottom=True, cap_top=False)
    frustum(pb, ring(0, 0, radius, n), ring(0, 0, radius, n), 2.0, length * 0.45, "chrome", (1, 1, 1), cap_top=False)
    frustum(pb, ring(0, 0, radius * 1.01, n), ring(0, 0, radius * 1.01, n), length * 0.45, length * 0.55, "neon", (1, 1, 1), cap_top=False)
    frustum(pb, ring(0, 0, radius, n), ring(0, 0, radius, n), length * 0.55, length - 2.0, "chrome", (1, 1, 1), cap_top=False)
    frustum(pb, ring(0, 0, radius, n), ring(0, 0, radius * 0.55, n), length - 2.0, length, "dark", (0.05, 0.06, 0.09))
    frustum(pb, ring(0, 0, radius * 0.4, 8), ring(0, 0, radius * 0.4, 8), length, length + 2.5, "chrome", (1, 1, 1))
    return pb.done()


def build_dish(name, radius):
    """Comms dish on a short mast, with a neon beacon at the feed."""
    pb = PropBuilder(name)
    box(pb, -0.6, 0.6, -0.6, 0.6, 0, 10, "chrome", (1, 1, 1))
    frustum(pb, ring(0, 0, 1.0, 14), ring(0, 0, radius, 14), 10, 10 + radius * 0.35, "chrome", (1, 1, 1), cap_bottom=True, cap_top=False)
    box(pb, -0.15, 0.15, -0.15, 0.15, 10, 10 + radius * 0.8, "dark", (0.05, 0.06, 0.09))
    box(pb, -0.5, 0.5, -0.5, 0.5, 10 + radius * 0.8, 10 + radius * 0.8 + 1.0, "neon", (1, 1, 1))
    return pb.done()


def build_shuttle(name, length=26.0):
    """A drifting shuttle (X7 set piece): a lofted fuselage, chrome above and dark below, delta wings, a tail fin,
    a lit window strip and glowing engines. Nose along +Y (glTF -Z), so the runtime can point it along its path."""
    pb = PropBuilder(name)
    hw, hh = 2.6, 2.3
    zc = hh + 0.4  # the prop's base stays on z = 0
    belly = (0.04, 0.045, 0.06)
    n = 8
    # Stations from the tail (t = 0) to the nose (t = 1): (t, scale, height offset of the centre).
    stations = [(0.0, 0.85, 0.0), (0.08, 1.0, 0.0), (0.7, 1.0, 0.0), (0.88, 0.72, -0.35), (1.0, 0.14, -0.9)]
    rings = []
    for t, k, dz in stations:
        y = t * length
        rings.append([(hw * k * math.cos(math.tau * i / n + math.pi / n), y, zc + dz + hh * k * math.sin(math.tau * i / n + math.pi / n)) for i in range(n)])
    for a, b in zip(rings, rings[1:]):
        for i in range(n):
            j = (i + 1) % n
            quad = [a[i], a[j], b[j], b[i]]
            upper = (a[i][2] + a[j][2]) * 0.5 > zc - 0.3
            pb.add(quad, [(0, 1, 2, 3)], "chrome" if upper else "dark", (1, 1, 1) if upper else belly)
    pb.add(rings[-1], [tuple(range(n))], "dark", belly)
    # The engines: the tail face glows.
    pb.add(rings[0], [tuple(reversed(range(n)))], "neon", (1, 1, 1))
    # A lit window strip across the cockpit roof.
    wy0, wy1 = length * 0.74, length * 0.82
    box(pb, -hw * 0.55, hw * 0.55, wy0, wy1, zc + hh * 0.86, zc + hh * 0.98, "neon", (1, 1, 1))
    # Delta wings, slightly below the centre line, both faces.
    zw = zc - hh * 0.35
    for side in (-1, 1):
        wing = [(side * hw * 0.9, length * 0.1, zw), (side * (hw + 9.0), length * 0.1, zw), (side * hw * 0.9, length * 0.62, zw)]
        pb.add(wing, [(0, 1, 2), (2, 1, 0)], "dark", belly)
        # A neon strip along the trailing edge.
        edge = [(side * hw * 0.9, length * 0.1, zw + 0.05), (side * (hw + 9.0), length * 0.1, zw + 0.05), (side * (hw + 9.0), length * 0.13, zw + 0.05), (side * hw * 0.9, length * 0.13, zw + 0.05)]
        pb.add(edge, [(0, 1, 2, 3), (3, 2, 1, 0)], "neon", (1, 1, 1))
    # Tail fin.
    fin = [(0, length * 0.02, zc + hh * 0.8), (0, length * 0.3, zc + hh * 0.8), (0, length * 0.12, zc + hh + 6.5), (0, length * 0.02, zc + hh + 6.5)]
    pb.add(fin, [(0, 1, 2, 3), (3, 2, 1, 0)], "chrome", (1, 1, 1))
    return pb.done()


def build_beacon(name):
    """§S: a nav beacon floating beside the road: a chrome double-cone spindle (6 m) with a neon ring round its
    waist and a neon tip. Axis along z (the theme squares it to the road's up)."""
    pb = PropBuilder(name)
    frustum(pb, ring(0, 0, 0.15, 6), ring(0, 0, 0.9, 6), 0, 3.0, "chrome", (1, 1, 1), cap_bottom=True, cap_top=False)
    frustum(pb, ring(0, 0, 0.9, 6), ring(0, 0, 0.15, 6), 3.0, 6.0, "chrome", (1, 1, 1), cap_top=True)
    frustum(pb, ring(0, 0, 1.8, 12), ring(0, 0, 1.8, 12), 2.8, 3.2, "neon", (1, 1, 1), cap_top=False)
    frustum(pb, ring(0, 0, 1.75, 12), ring(0, 0, 1.75, 12), 3.2, 2.8, "neon", (1, 1, 1), cap_top=False)
    box(pb, -0.25, 0.25, -0.25, 0.25, 6.0, 6.8, "neon", (1, 1, 1))
    return pb.done()


def build_cargo(name):
    """§S: a cargo pod drifting near the road: an octagonal capsule 10 m long (axis along z; the theme turns it
    at random), dark, with a neon band round its middle and lit end caps."""
    pb = PropBuilder(name)
    r, n = 2.0, 8
    belly = lambda x, y, z: lerp3((0.04, 0.05, 0.08), (0.1, 0.12, 0.17), 0.5 + 0.5 * math.sin(math.atan2(y, x) * 2))  # noqa: E731
    o = lambda rr: ring(0, 0, rr, n, phase=math.pi / n)  # noqa: E731
    frustum(pb, o(r * 0.55), o(r * 0.55), 0, 0.15, "neon", (1, 1, 1), cap_bottom=True)
    frustum(pb, o(r * 0.6), o(r), 0.15, 1.0, "dark", belly, cap_bottom=True, cap_top=False)
    frustum(pb, o(r), o(r), 1.0, 9.0, "dark", belly, cap_top=False)
    frustum(pb, o(r), o(r * 0.6), 9.0, 9.85, "dark", belly, cap_top=True)
    frustum(pb, o(r * 0.55), o(r * 0.55), 9.85, 10.0, "neon", (1, 1, 1))
    frustum(pb, o(r * 1.08), o(r * 1.08), 4.5, 5.5, "neon", (1, 1, 1), cap_top=False)
    return pb.done()


def build_orbital_ring(out_dir):
    C.reset_scene()
    objs = [
        build_rib("rib_0", 27),
        build_truss("truss_0", 120, 6),
        build_solar("solar_0", 401, 34, 12),
        build_module("module_0", 7, 34),
        build_dish("dish_0", 9),
        build_shuttle("shuttle_0"),
        build_beacon("beacon_0"),
        build_cargo("cargo_0"),
    ]
    export(out_dir, "orbital-ring", objs)

# ---------------------------------------------------------------------------
# Tempest Spire (IMPLEMENTATION §X4; assets/reference/worlds/tempest-spire/chosen.jpg)
# ---------------------------------------------------------------------------

def deco_stone(lo, hi):
    """Storm-lit deco stone: a violet slate, darker at the foot of each block."""
    return lambda x, y, z: lerp3((0.06, 0.05, 0.1), (0.15, 0.13, 0.22), min(1.0, max(0.0, (z - lo) / max(hi - lo, 1.0))))


def window_strips(pb, w, d, z0, z1, n, role, width=1.2, proud=0.25, spread=0.8):
    """`n` lit vertical window strips up each face of a w x d block (over `spread` of its width), `proud` m off the wall."""
    def strip(x0, x1, y0, y1):
        # An open tube: its end caps are too thin to see (8 triangles instead of a box's 12).
        q = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
        frustum(pb, q, q, z0, z1, role, (1, 1, 1), cap_top=False)

    for i in range(n):
        t = (i + 0.5) / n - 0.5
        x = t * w * spread
        y = t * d * spread
        strip(x - width / 2, x + width / 2, -d / 2 - proud, -d / 2)
        strip(x - width / 2, x + width / 2, d / 2, d / 2 + proud)
        strip(-w / 2 - proud, -w / 2, y - width / 2, y + width / 2)
        strip(w / 2, w / 2 + proud, y - width / 2, y + width / 2)


def corner_fins(pb, w, d, z0, z1, role, color, size=2.2):
    """Pilasters: a fin up each corner of a w x d block, a little taller than it."""
    for sx in (-1, 1):
        for sy in (-1, 1):
            cx, cy = sx * w / 2, sy * d / 2
            box(pb, cx - size / 2, cx + size / 2, cy - size / 2, cy + size / 2, z0, z1 + 3.0, role, color)


def build_deco_tower(name, seed, tiers, crown, spire, wings=None, fins=True):
    """
    Art-deco skyscraper rising out of the clouds: stepped setbacks (`tiers`: (width, depth, height) from the foot)
    with lit window strips up every face, chrome pilaster fins at the corners (if `fins`), optional low side wings
    ((width, depth, height)), a stepped glowing crown (`crown` steps tall) and a mast of `spire` m.
    """
    rng = random.Random(seed)
    pb = PropBuilder(name)
    z = 0.0
    if wings:
        ww, wd, wh = wings
        for sx in (-1, 1):
            x0, x1 = sorted((sx * tiers[0][0] / 2, sx * (tiers[0][0] / 2 + ww)))
            box(pb, x0, x1, -wd / 2, wd / 2, 0, wh, "dark", deco_stone(0, wh))
            frustum(pb, [(x0, -wd / 2 - 0.3), (x1, -wd / 2 - 0.3), (x1, wd / 2 + 0.3), (x0, wd / 2 + 0.3)], [(x0, -wd / 2 - 0.3), (x1, -wd / 2 - 0.3), (x1, wd / 2 + 0.3), (x0, wd / 2 + 0.3)], wh - 1.2, wh - 0.2, "neon", (1, 1, 1), cap_top=False)
    for i, (w, d, h) in enumerate(tiers):
        box(pb, -w / 2, w / 2, -d / 2, d / 2, z, z + h, "dark", deco_stone(z, z + h))
        n = max(2, int(w // 9))
        window_strips(pb, w, d, z + 3.0, z + h - 3.0, n, "neon", width=rng.uniform(0.9, 1.4))
        if fins:
            corner_fins(pb, w, d, z, z + h, "chrome", (1, 1, 1))
        # A gold cornice at each setback.
        frustum(pb, [(-w / 2 - 0.5, -d / 2 - 0.5), (w / 2 + 0.5, -d / 2 - 0.5), (w / 2 + 0.5, d / 2 + 0.5), (-w / 2 - 0.5, d / 2 + 0.5)], [(-w / 2 - 0.5, -d / 2 - 0.5), (w / 2 + 0.5, -d / 2 - 0.5), (w / 2 + 0.5, d / 2 + 0.5), (-w / 2 - 0.5, d / 2 + 0.5)], z + h - 1.0, z + h, "neon", (1, 1, 1), cap_top=False)
        z += h
    # Crown: glowing steps narrowing to the mast.
    w, d, _ = tiers[-1]
    for k in range(crown):
        w *= 0.78
        d *= 0.78
        box(pb, -w / 2, w / 2, -d / 2, d / 2, z, z + 4.0, "neon", (1, 1, 1))
        box(pb, -w / 2 + 0.6, w / 2 - 0.6, -d / 2 + 0.6, d / 2 - 0.6, z + 4.0, z + 6.0, "dark", (0.08, 0.07, 0.12))
        z += 6.0
    frustum(pb, ring(0, 0, 1.6, 6), ring(0, 0, 0.3, 6), z, z + spire, "chrome" if fins else "dark", (1, 1, 1) if fins else (0.1, 0.1, 0.14))
    box(pb, -0.9, 0.9, -0.9, 0.9, z + spire * 0.82, z + spire * 0.82 + 1.8, "neon", (1, 1, 1))
    return pb.done()


def strut(pb, a, b, t, role, color):
    """A square member of half-width t from point a to point b (b above a)."""
    sq = lambda c: [(c[0] - t, c[1] - t), (c[0] + t, c[1] - t), (c[0] + t, c[1] + t), (c[0] - t, c[1] + t)]  # noqa: E731
    frustum(pb, sq(a), sq(b), a[2], b[2], role, color, cap_top=False)


def build_lightning_rod(name):
    """
    Lightning-rod mast, 130 m tall: a splayed lattice tower (four legs, X-braces, crossbars) on a plinth, a gold
    collar, a stack of chrome insulator discs and a spike with a glowing tip (the strike point).
    """
    pb = PropBuilder(name)
    lat = (0.05, 0.05, 0.08)
    box(pb, -9, 9, -9, 9, 0, 3, "dark", (0.07, 0.06, 0.1))
    top, foot, h = 2.6, 8.0, 70.0
    half = lambda z: foot + (top - foot) * (z - 3.0) / (h - 3.0)  # noqa: E731
    corners = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
    for (sx, sy) in corners:
        strut(pb, (sx * foot, sy * foot, 3.0), (sx * top, sy * top, h), 0.55, "dark", lat)
    levels = [3.0, 14.0, 26.0, 37.0, 47.0, 56.0, 64.0, h]
    for i in range(len(levels) - 1):
        z0, z1 = levels[i], levels[i + 1]
        r0, r1 = half(z0), half(z1)
        for k in range(4):
            (ax, ay), (bx, by) = corners[k], corners[(k + 1) % 4]
            # One diagonal per face per bay, alternating, so the faces read as X-bracing up the tower.
            if (i + k) % 2:
                strut(pb, (ax * r0, ay * r0, z0), (bx * r1, by * r1, z1), 0.3, "dark", lat)
            else:
                strut(pb, (bx * r0, by * r0, z0), (ax * r1, ay * r1, z1), 0.3, "dark", lat)
        r = r1
        frustum(pb, [(-r, -r), (r, -r), (r, r), (-r, r)], [(-r, -r), (r, -r), (r, r), (-r, r)], z1 - 0.5, z1 + 0.5, "dark", lat, cap_top=False)
    # Gold collar, then the insulator stack.
    frustum(pb, ring(0, 0, 3.4, 8), ring(0, 0, 3.4, 8), h, h + 2.0, "neon", (1, 1, 1), cap_bottom=True)
    frustum(pb, ring(0, 0, 1.3, 8), ring(0, 0, 1.0, 8), h + 2.0, 114.0, "dark", (0.1, 0.1, 0.14), cap_top=False)
    z = h + 4.0
    while z < 112.0:
        frustum(pb, ring(0, 0, 4.2, 10), ring(0, 0, 2.0, 10), z, z + 1.4, "chrome", (1, 1, 1), cap_bottom=True)
        z += 3.4
    frustum(pb, ring(0, 0, 2.6, 8), ring(0, 0, 2.6, 8), 114.0, 115.5, "neon", (1, 1, 1), cap_bottom=True)
    frustum(pb, ring(0, 0, 0.9, 6), ring(0, 0, 0.25, 6), 115.5, 127.0, "chrome", (1, 1, 1), cap_top=False)
    frustum(pb, ring(0, 0, 0.9, 6), ring(0, 0, 0.05, 6), 126.5, 130.0, "neon", (1, 1, 1), cap_bottom=True)
    return pb.done()


# Searchlight lamp heads, in Blender coordinates (x, y, z): the theme aims its beams from them (graphics/themes/
# tempestSpire.ts SEARCHLIGHT_LAMPS, in glTF axes: x, z, -y).
SEARCHLIGHT_LAMPS = ((29.0, -6.5, 95.0), (29.0, 6.5, 95.0))


def build_searchlight(name):
    """
    Searchlight platform: a stepped deco pier rising from the clouds, its deck 90 m up cantilevered out on trussed
    brackets, gold railing trim, and two lamp heads at the end of the cantilever.
    """
    pb = PropBuilder(name)
    box(pb, -11, 11, -11, 11, 0, 40, "dark", deco_stone(0, 40))
    box(pb, -9, 9, -9, 9, 40, 72, "dark", deco_stone(40, 72))
    box(pb, -10, 10, -10, 10, 72, 88, "dark", deco_stone(72, 88))
    window_strips(pb, 18, 18, 44, 68, 3, "neon", width=1.0)
    window_strips(pb, 22, 22, 6, 36, 4, "neon", width=1.0)
    for z in (40.0, 72.0):
        frustum(pb, [(-11.5, -11.5), (11.5, -11.5), (11.5, 11.5), (-11.5, 11.5)], [(-11.5, -11.5), (11.5, -11.5), (11.5, 11.5), (-11.5, 11.5)], z - 0.8, z, "neon", (1, 1, 1), cap_top=False)
    # Deck and its gold edge.
    box(pb, -12, 36, -12, 12, 88, 90, "dark", (0.1, 0.09, 0.15))
    frustum(pb, [(-12.3, -12.3), (36.3, -12.3), (36.3, 12.3), (-12.3, 12.3)], [(-12.3, -12.3), (36.3, -12.3), (36.3, 12.3), (-12.3, 12.3)], 88.2, 89.0, "neon", (1, 1, 1), cap_top=False)
    # Railing: posts and a top rail round the cantilever.
    for x in range(-10, 37, 6):
        for y in (-11.6, 11.6):
            box(pb, x - 0.2, x + 0.2, y - 0.2, y + 0.2, 90, 92, "dark", (0.12, 0.11, 0.16))
    for y in (-11.6, 11.6):
        box(pb, -12, 36, y - 0.25, y + 0.25, 92, 92.5, "neon", (1, 1, 1))
    box(pb, 35.5, 36, -11.6, 11.6, 92, 92.5, "neon", (1, 1, 1))
    # Brackets under the cantilever: a diagonal and a vertical-ish strut each side.
    for y in (-8.0, 8.0):
        strut(pb, (10.5, y, 58.0), (34.0, y, 88.0), 0.9, "dark", (0.07, 0.06, 0.1))
        strut(pb, (10.5, y, 74.0), (22.0, y, 88.0), 0.7, "dark", (0.07, 0.06, 0.1))
    # Lamp heads: a big dark drum on a pedestal with a glowing lens, tilted up and out.
    for (lx, ly, lz) in SEARCHLIGHT_LAMPS:
        box(pb, lx - 2.2, lx + 2.2, ly - 2.2, ly + 2.2, 90, lz - 2.5, "dark", (0.1, 0.1, 0.14))
        frustum(pb, ring(lx - 1.0, ly, 3.2, 12), ring(lx + 1.2, ly, 3.6, 12), lz - 2.5, lz + 2.5, "dark", (0.08, 0.08, 0.12), cap_bottom=True, cap_top=False)
        frustum(pb, ring(lx + 1.2, ly, 3.3, 12), ring(lx + 1.2, ly, 3.3, 12), lz + 2.5, lz + 3.0, "neon", (1, 1, 1))
    return pb.done()


def build_tempest_spire(out_dir):
    C.reset_scene()
    objs = [
        build_deco_tower("deco_0", 503, [(56, 44, 110), (44, 36, 70), (32, 27, 55), (22, 19, 35)], 3, 30, wings=(8, 30, 60)),
        build_deco_tower("deco_1", 509, [(36, 36, 120), (28, 28, 80), (20, 20, 40)], 3, 26, fins=False),
        build_lightning_rod("rod_0"),
        build_searchlight("searchlight_0"),
    ]
    export(out_dir, "tempest-spire", objs)


# ---------------------------------------------------------------------------
# Cinder Forge (IMPLEMENTATION §X5; assets/reference/worlds/cinder-forge/chosen.jpg)
# ---------------------------------------------------------------------------

# Baked colours (linear RGB). The theme's neon material multiplies the baked colour, so one neon mesh carries both
# the molten orange and the smelters' cobalt bands.
MOLTEN = (1.0, 0.42, 0.06)
MOLTEN_HOT = (1.0, 0.78, 0.25)
COBALT = (0.12, 0.36, 1.0)
STEEL = (0.62, 0.62, 0.66)
STEEL_DARK = (0.32, 0.32, 0.36)


def basalt(seed, glow_to=10.0):
    """Basalt: near-black with a little warmth, faceted per vertex, lit red-orange at the foot by the lava."""
    rng = random.Random(seed)

    def f(x, y, z):
        k = rng.uniform(0.0, 1.0)
        rock = lerp3((0.035, 0.03, 0.03), (0.085, 0.07, 0.065), k)
        glow = max(0.0, 1.0 - z / glow_to) if glow_to > 0 else 0.0
        return lerp3(rock, (0.32, 0.08, 0.02), glow * 0.8)

    return f


def steel(lo, hi, base=STEEL):
    """Chrome steel, a little warmer and darker toward the foot (the lava's light, the soot)."""
    return lambda x, y, z: lerp3(lerp3(base, (0.5, 0.36, 0.3), 0.35), base, min(1.0, max(0.0, (z - lo) / max(hi - lo, 1.0))))


def tube(pb, a, b, r0, r1, n, role, color, cap0=False, cap1=False):
    """A tapered tube of n sides from point a (radius r0) to point b (radius r1), along any axis."""
    ax = [b[k] - a[k] for k in range(3)]
    ln = math.sqrt(sum(c * c for c in ax)) or 1.0
    ax = [c / ln for c in ax]
    h = (0.0, 0.0, 1.0) if abs(ax[2]) < 0.9 else (1.0, 0.0, 0.0)
    u = (ax[1] * h[2] - ax[2] * h[1], ax[2] * h[0] - ax[0] * h[2], ax[0] * h[1] - ax[1] * h[0])
    ul = math.sqrt(sum(c * c for c in u))
    u = [c / ul for c in u]
    v = (ax[1] * u[2] - ax[2] * u[1], ax[2] * u[0] - ax[0] * u[2], ax[0] * u[1] - ax[1] * u[0])
    verts = []
    for (p, r) in ((a, r0), (b, r1)):
        for i in range(n):
            t = i / n * math.tau
            c, s = math.cos(t) * r, math.sin(t) * r
            verts.append((p[0] + u[0] * c + v[0] * s, p[1] + u[1] * c + v[1] * s, p[2] + u[2] * c + v[2] * s))
    faces = [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    if cap0:
        faces.append(tuple(range(n - 1, -1, -1)))
    if cap1:
        faces.append(tuple(range(n, 2 * n)))
    pb.add(verts, faces, role, color)


def vein(pb, pts, r, role, color):
    """A glowing crack: a chain of thin four-sided tubes through `pts`."""
    for i in range(len(pts) - 1):
        tube(pb, pts[i], pts[i + 1], r, r * 0.85, 4, role, color)


def build_smelter(name):
    """
    Smelter tower (the concept sheet's left prop): a basalt-and-iron plinth standing in the lava, a chrome body
    with a cobalt band and a glowing grate, a narrower upper stage with its own band, a capped chimney, pipes
    climbing the sides and two more running down into the lava. 106 m tall.
    """
    pb = PropBuilder(name)
    plinth = ring(0, 0, 22, 8, phase=math.pi / 8)
    frustum(pb, plinth, scale_outline(plinth, 0.92), 0, 14, "dark", basalt(811, 12.0), rows=2, cap_bottom=False)
    frustum(pb, ring(0, 0, 16.5, 14), ring(0, 0, 14, 14), 14, 22, "chrome", steel(14, 22, STEEL_DARK), cap_top=False)
    frustum(pb, ring(0, 0, 13, 14), ring(0, 0, 13, 14), 22, 62, "chrome", steel(22, 62), rows=2, cap_top=False)
    frustum(pb, ring(0, 0, 13.7, 14), ring(0, 0, 13.7, 14), 55.5, 58.5, "neon", COBALT, cap_top=False)
    frustum(pb, ring(0, 0, 13, 14), ring(0, 0, 8, 14), 62, 70, "chrome", steel(60, 70), cap_top=False)
    frustum(pb, ring(0, 0, 8, 12), ring(0, 0, 8, 12), 70, 88, "chrome", steel(70, 88), cap_top=False)
    frustum(pb, ring(0, 0, 8.6, 12), ring(0, 0, 8.6, 12), 83.5, 85.5, "neon", COBALT, cap_top=False)
    frustum(pb, ring(0, 0, 9.6, 12), ring(0, 0, 9.6, 12), 88, 91, "chrome", steel(0, 1, STEEL_DARK), cap_bottom=True)
    frustum(pb, ring(0, 0, 4.8, 10), ring(0, 0, 4.4, 10), 91, 104, "chrome", steel(91, 104), cap_top=False)
    frustum(pb, ring(0, 0, 5.4, 10), ring(0, 0, 5.4, 10), 104, 106, "dark", (0.05, 0.045, 0.045), cap_bottom=True)
    # The glowing grate on the body's +x face, with dark bars across it.
    box(pb, 11.6, 13.4, -5.5, 5.5, 30, 45, "neon", MOLTEN)
    for y in (-3.6, -1.2, 1.2, 3.6):
        box(pb, 13.2, 14.2, y - 0.5, y + 0.5, 29.5, 45.5, "dark", (0.05, 0.045, 0.045))
    box(pb, 12.6, 14.4, -6.5, 6.5, 45.5, 47, "chrome", STEEL_DARK)
    # Pipes up the sides, elbowed into the body near the top and the foot.
    for k in range(4):
        a = math.pi / 4 + k * math.pi / 2
        c, s = math.cos(a), math.sin(a)
        tube(pb, (c * 17, s * 17, 14), (c * 17, s * 17, 68), 1.6, 1.6, 8, "chrome", steel(14, 68, STEEL_DARK), cap1=True)
        tube(pb, (c * 12.5, s * 12.5, 66.5), (c * 17, s * 17, 66.5), 1.4, 1.4, 8, "chrome", STEEL_DARK)
        tube(pb, (c * 13, s * 13, 19), (c * 17, s * 17, 19), 1.4, 1.4, 8, "chrome", STEEL_DARK)
    # Two pipes down into the lava (the concept's bent feet).
    for a in (math.pi * 0.5, math.pi * 1.5):
        c, s = math.cos(a), math.sin(a)
        tube(pb, (c * 13, s * 13, 27), (c * 19.5, s * 19.5, 27), 1.5, 1.5, 8, "chrome", STEEL_DARK)
        tube(pb, (c * 19.5, s * 19.5, 28.5), (c * 19.5, s * 19.5, 0), 1.5, 1.5, 8, "chrome", steel(0, 28, STEEL_DARK), cap0=True)
    return done_by_role(pb)


def build_gantry(name):
    """
    Crucible gantry (the concept sheet's middle prop): two trussed A-frames under a steel beam; a ladle hangs from
    the beam on trunnions, tipped toward +x, and pours a molten stream into a splash at its feet. A gear wheel on one
    frame, a pulley on the other. 64 m tall.
    """
    pb = PropBuilder(name)
    frame = steel(0, 64, STEEL_DARK)
    for y in (-18.0, 18.0):
        for sx in (-1, 1):
            strut(pb, (sx * 14.0, y, 0.0), (sx * 3.2, y, 58.0), 0.9, "chrome", frame)
        # Ties and X-braces between the two legs of the A.
        for (z0, z1) in ((6.0, 22.0), (22.0, 38.0), (38.0, 52.0)):
            w0 = 14.0 - 10.8 * z0 / 58.0
            w1 = 14.0 - 10.8 * z1 / 58.0
            tube(pb, (-w0, y, z0), (w1, y, z1), 0.45, 0.45, 4, "chrome", frame)
            tube(pb, (w0, y, z0), (-w1, y, z1), 0.45, 0.45, 4, "chrome", frame)
            tube(pb, (-w1, y, z1), (w1, y, z1), 0.5, 0.5, 4, "chrome", frame)
        box(pb, -15.5, 15.5, y - 2.5, y + 2.5, 0, 2.5, "chrome", STEEL_DARK)
    box(pb, -3.2, 3.2, -24, 24, 58, 64, "chrome", steel(58, 64, STEEL_DARK))
    # Gear (toothed) on the -y frame, pulley on the +y frame: discs across the beam's axis.
    gear = [(math.cos(i / 24 * math.tau) * (7.0 if i % 2 else 6.0), 44 + math.sin(i / 24 * math.tau) * (7.0 if i % 2 else 6.0)) for i in range(24)]
    slab(pb, [(x + 9.5, z) for (x, z) in gear], -21.5, -19.8, "chrome", STEEL)
    pulley = [(math.cos(i / 14 * math.tau) * 4.8 - 9.0, 50 + math.sin(i / 14 * math.tau) * 4.8) for i in range(14)]
    slab(pb, pulley, 19.8, 21.6, "chrome", STEEL)
    tube(pb, (-9.0, 18.0, 50.0), (-9.0, 22.0, 50.0), 1.3, 1.3, 6, "chrome", STEEL_DARK)
    # Hangers from the beam to the trunnions.
    for y in (-11.0, 11.0):
        strut(pb, (0.0, y, 30.0), (0.0, y, 58.0), 0.6, "chrome", frame)
        tube(pb, (0.0, y * 0.72, 30.0), (0.0, y, 30.0), 1.2, 1.2, 6, "chrome", STEEL_DARK)
    # The ladle, tipped 40° toward +x about the beam's axis, its molten surface glowing.
    th = math.radians(40.0)
    ax = (math.sin(th), 0.0, math.cos(th))
    c = (0.0, 0.0, 30.0)
    bot = tuple(c[k] - ax[k] * 6.5 for k in range(3))
    top = tuple(c[k] + ax[k] * 6.0 for k in range(3))
    tube(pb, bot, top, 6.6, 8.6, 14, "chrome", steel(18, 40), cap0=True)
    lip_in = tuple(c[k] + ax[k] * 5.2 for k in range(3))
    tube(pb, lip_in, top, 8.0, 8.4, 14, "neon", MOLTEN_HOT, cap0=True)
    tube(pb, top, tuple(top[k] + ax[k] * 1.2 for k in range(3)), 8.9, 8.9, 14, "chrome", STEEL)
    # The pour: from the low side of the lip down to a splash in the lava.
    perp = (math.cos(th), 0.0, -math.sin(th))
    lip = tuple(top[k] + perp[k] * 8.6 for k in range(3))
    mid = (lip[0] + 1.6, 0.0, lip[2] * 0.5)
    tube(pb, lip, mid, 1.8, 2.3, 8, "neon", MOLTEN_HOT)
    tube(pb, mid, (lip[0] + 2.0, 0.0, 1.0), 2.3, 2.8, 8, "neon", MOLTEN)
    frustum(pb, ring(lip[0] + 2.0, 0.0, 6.0, 10), ring(lip[0] + 2.0, 0.0, 2.6, 10), 0.0, 2.0, "neon", MOLTEN)
    return done_by_role(pb)


def build_crag(name, seed, height):
    """
    Lava rock spire (the concept sheet's right prop): a broad, jagged basalt spire with three smaller spikes round its
    foot and glowing lava cracks zig-zagging down two of its faces into pools.
    """
    rng = random.Random(seed)
    pb = PropBuilder(name)
    col = basalt(seed, 16.0)
    n = 7
    faces = (0, 3)
    cracks = [[] for _ in faces]
    z = 0.0
    r = height * 0.27
    cur = ring(0, 0, r, n, rng, 0.24)
    segs = 6
    for i in range(segs):
        h = height / segs
        s = rng.uniform(0.7, 0.86) if i < segs - 1 else 0.1
        nxt = scale_outline(cur, s)
        off = (rng.uniform(-0.12, 0.12) * r, rng.uniform(-0.12, 0.12) * r)
        nxt = [(x + off[0], y + off[1]) for (x, y) in nxt]
        frustum(pb, cur, nxt, z, z + h, "dark", col, cap_bottom=False, cap_top=(i == segs - 1))
        # Each crack follows its face, wandering across it from one level to the next, just proud of the rock.
        for crack, f0 in zip(cracks, faces):
            for (pts, zz) in ((cur, z), (nxt, z + h)) if i == 0 else ((nxt, z + h),):
                px, py = pts[f0]
                qx, qy = pts[(f0 + 1) % n]
                t = 0.3 if len(crack) % 2 else 0.7
                ex, ey = px + (qx - px) * t, py + (qy - py) * t
                cx, cy = sum(p[0] for p in pts) / n, sum(p[1] for p in pts) / n
                l = math.hypot(ex - cx, ey - cy) or 1.0
                crack.append((ex + (ex - cx) / l * 0.6, ey + (ey - cy) / l * 0.6, zz))
        cur, z = nxt, z + h
    for crack in cracks:
        vein(pb, crack[:-2], 1.3, "neon", MOLTEN)
    # Smaller spikes round the foot.
    a = rng.uniform(0, math.tau)
    for k in range(3):
        a += rng.uniform(1.6, 2.4)
        cx, cy = math.cos(a) * r * 0.95, math.sin(a) * r * 0.95
        hh = height * rng.uniform(0.22, 0.38)
        base = ring(cx, cy, r * rng.uniform(0.35, 0.5), 5, rng, 0.2)
        mid = scale_outline(base, 0.55, cx, cy)
        frustum(pb, base, mid, 0, hh * 0.6, "dark", col)
        frustum(pb, mid, scale_outline(mid, 0.1, cx, cy), hh * 0.6, hh, "dark", col)
    # The pools at the foot, where the cracks run out.
    for crack in cracks:
        fx, fy, _ = crack[0]
        frustum(pb, ring(fx * 1.06, fy * 1.06, 6.0, 8), ring(fx * 1.06, fy * 1.06, 4.0, 8), 0.0, 1.2, "neon", MOLTEN)
    return done_by_role(pb)


def build_cliff(name, seed, radius, height):
    """
    Basalt bluff of the crater rim (the concept's rock flanks beside the road): a broad columnar block with a ledge,
    flat-topped, its faces split by glowing lava veins. The theme stretches it so its top sits just under the deck.
    """
    rng = random.Random(seed)
    pb = PropBuilder(name)
    col = basalt(seed, 22.0)
    n = 11
    base = ring(0, 0, radius, n, rng, 0.16, rng.uniform(0, math.tau))
    h0 = height * 0.62
    mid = scale_outline(base, 0.9)
    frustum(pb, base, mid, 0, h0, "dark", col, rows=4, rng=rng, wobble=0.04)
    ledge = scale_outline(mid, 0.72)
    ledge = [(x + radius * 0.08, y) for (x, y) in ledge]
    frustum(pb, mid, ledge, h0, h0 + 0.01, "dark", col, cap_top=False)
    frustum(pb, ledge, scale_outline(ledge, 0.88, radius * 0.08, 0), h0, height, "dark", col, rows=2, rng=rng, wobble=0.05)
    # Broken columns on the top, so the rim's edge is ragged against the sky.
    for k in range(4):
        a = rng.uniform(0, math.tau)
        rr = rng.uniform(0.25, 0.5) * radius
        cx, cy = radius * 0.08 + math.cos(a) * rr, math.sin(a) * rr
        hh = rng.uniform(5.0, 12.0)
        blk = ring(cx, cy, rng.uniform(4.0, 7.0), 5, rng, 0.2)
        frustum(pb, blk, scale_outline(blk, 0.6, cx, cy), height - 1.0, height - 1.0 + hh, "dark", col)
    # Veins down two faces of the lower block, from the ledge to the foot.
    for k in (0, n // 2):
        (ax_, ay_), (bx_, by_) = base[k], base[(k + 1) % n]
        pts = []
        for j in range(6):
            t = j / 5
            f = 0.35 + 0.3 * (j % 2)
            s = 1.0 - 0.1 * (1.0 - t)  # the wall leans in as it rises
            x = (ax_ + (bx_ - ax_) * f) * (s + 0.02)
            y = (ay_ + (by_ - ay_) * f) * (s + 0.02)
            pts.append((x, y, h0 * (1.0 - t) * 0.95))
        vein(pb, pts, 1.1, "neon", MOLTEN)
    return done_by_role(pb)


def build_cinder_forge(out_dir):
    C.reset_scene()
    objs = [
        build_smelter("smelter_0"),
        build_gantry("gantry_0"),
        build_crag("crag_0", 709, 70.0),
        build_cliff("cliff_0", 719, 42.0, 150.0),
    ]
    export(out_dir, "cinder-forge", objs)


# ---------------------------------------------------------------------------
# Abyss Line (IMPLEMENTATION §X6; assets/reference/worlds/abyss-line/chosen.jpg)
# ---------------------------------------------------------------------------

# Baked colours (linear RGB). The theme's neon material multiplies the baked colour, so one neon mesh carries the
# domes' warm glass, the towers' aqua glass, the vents' red grilles and the kelp's pink bulbs.
BRASS = (0.62, 0.4, 0.13)
BRASS_DARK = (0.3, 0.19, 0.07)
WARM_GLASS = (1.0, 0.6, 0.24)
AQUA_GLASS = (0.1, 0.55, 0.55)
GRILLE = (1.0, 0.16, 0.05)
BULB = (1.0, 0.28, 0.62)
IRON = (0.035, 0.04, 0.045)
CORAL = (0.85, 0.25, 0.3)


def brass(lo, hi, base=BRASS):
    """Brass, tarnished darker and greener toward the foot (the sea's growth)."""
    foot = lerp3(BRASS_DARK, (0.08, 0.14, 0.1), 0.4)
    return lambda x, y, z: lerp3(foot, base, min(1.0, max(0.0, (z - lo) / max(hi - lo, 1.0))))


def seabed_rock(seed):
    """Dark rock with sand settled on the foot and the ledges."""
    rng = random.Random(seed)

    def f(x, y, z):
        k = rng.uniform(0.0, 1.0)
        rock = lerp3((0.03, 0.04, 0.045), (0.07, 0.08, 0.08), k)
        return lerp3((0.34, 0.3, 0.22), rock, min(1.0, z / 6.0))

    return f


def cross_dot(a, b, c, out):
    """(b − a) × (c − a) · out: positive when a, b, c wind counter-clockwise seen from the `out` side."""
    u = [b[k] - a[k] for k in range(3)]
    v = [c[k] - a[k] for k in range(3)]
    n = (u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0])
    return n[0] * out[0] + n[1] * out[1] + n[2] * out[2]


def octa(pb, c, r, role, color, stretch=1.0):
    """A small octahedron (a bulb, a glowing tip) centred on c, `stretch` times taller than wide."""
    x, y, z = c
    verts = [(x + r, y, z), (x, y + r, z), (x - r, y, z), (x, y - r, z), (x, y, z + r * stretch), (x, y, z - r * stretch)]
    faces = [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4), (1, 0, 5), (2, 1, 5), (3, 2, 5), (0, 3, 5)]
    pb.add(verts, faces, role, color)


def build_glass_dome(name, radius=29.0, legs_h=24.0):
    """
    Geodesic glass dome on brass legs (the concept sheet's centrepiece): six raked legs on iron pads carry a brass deck
    ring; above it a hemisphere of triangular glass panels, each framed in brass, glowing warm from inside (a few
    panels dark), and a brass cupola with a beacon on top. About 60 m tall.
    """
    pb = PropBuilder(name)
    rng = random.Random(613)
    deck = legs_h + 3.0
    for k in range(6):
        a = k / 6 * math.tau + math.pi / 6
        foot = (math.cos(a) * radius * 0.95, math.sin(a) * radius * 0.95, 0.0)
        top = (math.cos(a) * radius * 0.72, math.sin(a) * radius * 0.72, legs_h)
        tube(pb, foot, top, 1.5, 1.2, 6, "chrome", brass(0, legs_h))
        box(pb, foot[0] - 3.0, foot[0] + 3.0, foot[1] - 3.0, foot[1] + 3.0, 0.0, 1.6, "dark", IRON)
    # A central iron column under the deck, and the deck ring (iron underside, brass rim).
    frustum(pb, ring(0, 0, 5.5, 8), ring(0, 0, 4.5, 8), 0.0, legs_h, "dark", IRON, cap_top=False)
    frustum(pb, ring(0, 0, radius * 0.8, 18), ring(0, 0, radius + 1.2, 18), legs_h, deck - 1.2, "dark", IRON, cap_bottom=True, cap_top=False)
    frustum(pb, ring(0, 0, radius + 1.2, 18), ring(0, 0, radius + 1.2, 18), deck - 1.2, deck, "chrome", brass(0, 1, BRASS), cap_top=True)
    # The geodesic shell: latitude rows, alternate rows turned half a panel, triangulated between rows.
    n = 10
    lats = [0.0, 17.0, 34.0, 51.0, 68.0]
    rows = []
    for j, lat in enumerate(lats):
        el = math.radians(lat)
        rr = radius * math.cos(el)
        zz = deck + radius * math.sin(el)
        ph = (j % 2) * math.pi / n
        rows.append([(math.cos(ph + i / n * math.tau) * rr, math.sin(ph + i / n * math.tau) * rr, zz) for i in range(n)])
    tris = []
    for j in range(len(rows) - 1):
        lo, hi = rows[j], rows[j + 1]
        for i in range(n):
            i1 = (i + 1) % n
            if j % 2 == 0:
                tris.append((lo[i], lo[i1], hi[i]))
                tris.append((lo[i1], hi[i1], hi[i]))
            else:
                tris.append((lo[i], lo[i1], hi[i1]))
                tris.append((lo[i], hi[i1], hi[i]))
    cap_z = deck + radius * math.sin(math.radians(lats[-1]))
    top = rows[-1]
    for i in range(n):
        tris.append((top[i], top[(i + 1) % n], (0.0, 0.0, cap_z + 2.5)))
    frame = brass(deck, deck + radius)
    for (a, b, c) in tris:
        cx = [(a[k] + b[k] + c[k]) / 3 for k in range(3)]
        inset = [tuple(p[k] + (cx[k] - p[k]) * 0.16 for k in range(3)) for p in (a, b, c)]
        # The brass frame: three bands between the panel's edge and its inset glass.
        out = (cx[0], cx[1], cx[2] - deck)
        if cross_dot(a, b, c, out) < 0:
            a, c = c, a
            inset = [inset[2], inset[1], inset[0]]
        verts = [a, b, c] + inset
        pb.add(verts, [(0, 1, 4, 3), (1, 2, 5, 4), (2, 0, 3, 5)], "chrome", frame, keep=True)
        lit = rng.random()
        h = (cx[2] - deck) / radius
        glow = lerp3(WARM_GLASS, (1.0, 0.82, 0.5), h * 0.6) if lit > 0.12 else (0.1, 0.06, 0.03)
        # Push the glass a little inward so the frame stands proud.
        glass = [tuple(p[k] - (p[k] - (0.0 if k < 2 else deck)) * 0.015 for k in range(3)) for p in inset]
        pb.add(glass, [(0, 1, 2)], "neon", glow, keep=True)
    # Cupola and beacon.
    frustum(pb, ring(0, 0, 5.5, 8), ring(0, 0, 4.0, 8), cap_z + 1.5, cap_z + 5.5, "chrome", BRASS, cap_top=True)
    tube(pb, (0, 0, cap_z + 5.5), (0, 0, cap_z + 10.0), 0.6, 0.3, 5, "chrome", BRASS)
    octa(pb, (0, 0, cap_z + 10.5), 1.2, "neon", WARM_GLASS, 1.3)
    return done_by_role(pb)


def build_glass_tower(name):
    """
    Glass-and-brass tower (the concept's city skyline): a brass plinth, three stacked aqua glass drums narrowing as
    they rise, floors showing as darker bands, brass rings between them and brass ribs up each drum, and a brass spire
    with a glowing tip. 112 m tall.
    """
    pb = PropBuilder(name)
    frustum(pb, ring(0, 0, 14.0, 10), ring(0, 0, 12.0, 10), 0.0, 10.0, "chrome", brass(0, 10), cap_top=True)
    z = 10.0
    for (r, h, ribs) in ((10.5, 32.0, 8), (8.0, 26.0, 6), (6.0, 20.0, 6)):
        floors = int(h / 4)

        def glass(x, y, zz, z0=z, step=h / floors):
            # Floors: alternate rows lit and dim, so each floor shows as a glowing band fading into the next.
            lit = round((zz - z0) / step) % 2 == 0
            return lerp3(AQUA_GLASS, (0.3, 0.75, 0.72), (zz - 10.0) / 100.0) if lit else (0.03, 0.16, 0.18)

        frustum(pb, ring(0, 0, r, 12), ring(0, 0, r, 12), z, z + h, "neon", glass, rows=floors, cap_top=False)
        for i in range(ribs):
            a = i / ribs * math.tau
            tube(pb, (math.cos(a) * (r + 0.4), math.sin(a) * (r + 0.4), z), (math.cos(a) * (r + 0.4), math.sin(a) * (r + 0.4), z + h), 0.45, 0.45, 4, "chrome", BRASS)
        frustum(pb, ring(0, 0, r + 1.6, 12), ring(0, 0, r + 1.0, 12), z + h, z + h + 2.2, "chrome", BRASS, cap_bottom=True, cap_top=True)
        z += h + 2.2
    frustum(pb, ring(0, 0, 4.5, 8), ring(0, 0, 0.4, 8), z, z + 16.0, "chrome", brass(z, z + 16.0), cap_top=True)
    octa(pb, (0, 0, z + 16.8), 1.0, "neon", (0.6, 1.0, 0.95), 1.4)
    return done_by_role(pb)


def build_vent_tower(name):
    """
    Brass vent tower (the concept sheet's right prop): a rock mound with sand at its foot, a brass stack banded and
    riveted, red-hot grilles on four sides, two feed pipes from the mound, and a flared mouth glowing red inside (the
    theme's bubbles rise from it, VENT_MOUTH). 54 m tall.
    """
    pb = PropBuilder(name)
    rng = random.Random(631)
    mound = ring(0, 0, 17.0, 9, rng, 0.18)
    frustum(pb, mound, scale_outline(ring(0, 0, 10.0, 9, rng, 0.15), 1.0), 0.0, 13.0, "dark", seabed_rock(633), rows=2, rng=rng, wobble=0.06)
    frustum(pb, ring(0, 0, 7.4, 12), ring(0, 0, 6.2, 12), 12.0, 48.0, "chrome", brass(12, 48), rows=2, cap_top=False)
    for zb in (20.0, 36.0, 46.0):
        frustum(pb, ring(0, 0, 7.6 - (zb - 12) * 0.033, 12), ring(0, 0, 7.6 - (zb - 12) * 0.033, 12), zb, zb + 1.4, "chrome", BRASS_DARK, cap_bottom=True, cap_top=True)
    for k in range(4):
        a = k / 4 * math.tau
        c, s = math.cos(a), math.sin(a)
        r = 6.9 - (28 - 12) * 0.033
        # The grille (a glowing panel) and three bars across it.
        p = [(c * r - s * 2.4, s * r + c * 2.4), (c * r + s * 2.4, s * r - c * 2.4)]
        verts = [(p[0][0], p[0][1], 24.0), (p[1][0], p[1][1], 24.0), (p[1][0], p[1][1], 33.0), (p[0][0], p[0][1], 33.0)]
        verts = [(x + c * 0.35, y + s * 0.35, zz) for (x, y, zz) in verts]
        face = (0, 1, 2, 3) if cross_dot(verts[0], verts[1], verts[2], (c, s, 0.0)) > 0 else (3, 2, 1, 0)
        pb.add(verts, [face], "neon", GRILLE, keep=True)
        for zz in (26.2, 28.5, 30.8):
            tube(pb, (verts[0][0] + c * 0.3, verts[0][1] + s * 0.3, zz), (verts[1][0] + c * 0.3, verts[1][1] + s * 0.3, zz), 0.35, 0.35, 4, "chrome", BRASS_DARK)
    for k in (0.4, 3.6):
        c, s = math.cos(k), math.sin(k)
        tube(pb, (c * 13.0, s * 13.0, 4.0), (c * 13.0, s * 13.0, 14.0), 1.3, 1.3, 6, "chrome", brass(0, 20))
        tube(pb, (c * 13.0, s * 13.0, 14.0), (c * 7.0, s * 7.0, 18.0), 1.3, 1.3, 6, "chrome", brass(0, 20))
    frustum(pb, ring(0, 0, 6.2, 12), ring(0, 0, 8.8, 12), 48.0, 54.0, "chrome", BRASS, cap_top=False)
    frustum(pb, ring(0, 0, 5.6, 12), ring(0, 0, 5.6, 12), 47.0, 51.5, "neon", (1.0, 0.3, 0.08), cap_top=True)
    return done_by_role(pb)


def build_kelp_bed(name, seed):
    """
    A kelp bed (the concept's foreground): five tall strands swaying out of a rock with coral round it, blades along
    each stalk and glowing pink bulbs at the blades' roots, and three coral clusters of three branches with glowing tips. About 62 m tall.
    """
    pb = PropBuilder(name)
    rng = random.Random(seed)
    frustum(pb, ring(0, 0, 9.0, 7, rng, 0.25), ring(0, 0, 4.0, 7, rng, 0.2), 0.0, 5.0, "dark", seabed_rock(seed + 1), cap_top=True)

    def weed(lo, hi):
        return lambda x, y, z: lerp3((0.05, 0.07, 0.03), (0.2, 0.22, 0.06), min(1.0, max(0.0, (z - lo) / (hi - lo))))

    for k in range(5):
        a = k / 5 * math.tau + rng.uniform(-0.3, 0.3)
        r0 = rng.uniform(2.0, 5.0)
        height = rng.uniform(42.0, 62.0)
        lean = rng.uniform(4.0, 10.0)
        sway_phase = rng.uniform(0, math.tau)
        pts = []
        segs = 7
        for i in range(segs + 1):
            t = i / segs
            off = lean * t * t + math.sin(t * 5.0 + sway_phase) * 2.5 * t
            pts.append((math.cos(a) * (r0 + off), math.sin(a) * (r0 + off), 3.0 + t * height))
        col = weed(0, height)
        for i in range(segs):
            tube(pb, pts[i], pts[i + 1], 0.75 - 0.08 * i, 0.75 - 0.08 * (i + 1), 4, "dark", col)
        # Blades: long thin prisms leaning out from the stalk, a bulb at each root.
        for i in range(1, segs):
            p = pts[i]
            b = a + (1 if i % 2 else -1) * rng.uniform(0.8, 1.6)
            ln = rng.uniform(7.0, 11.0) * (1.0 - 0.06 * i)
            tip = (p[0] + math.cos(b) * ln * 0.7, p[1] + math.sin(b) * ln * 0.7, p[2] + ln * 0.7)
            tube(pb, p, tip, 1.2, 0.15, 3, "dark", col)
            octa(pb, p, rng.uniform(0.9, 1.3), "neon", BULB, 1.3)
        octa(pb, pts[-1], 1.4, "neon", BULB, 1.5)
    # Coral round the rock: branching, coral pink, glowing tips.
    for k in range(3):
        a = k / 3 * math.tau + 0.5
        base = (math.cos(a) * 6.5, math.sin(a) * 6.5, 1.0)
        for j in range(3):
            b = a + rng.uniform(-0.9, 0.9)
            mid = (base[0] + math.cos(b) * 2.0, base[1] + math.sin(b) * 2.0, base[2] + rng.uniform(3.0, 5.0))
            tip = (mid[0] + math.cos(b) * 2.5, mid[1] + math.sin(b) * 2.5, mid[2] + rng.uniform(2.5, 4.5))
            tube(pb, base, mid, 0.9, 0.6, 4, "dark", CORAL)
            tube(pb, mid, tip, 0.6, 0.3, 4, "dark", lerp3(CORAL, (1.0, 0.55, 0.45), 0.5))
            octa(pb, tip, 0.6, "neon", (1.0, 0.45, 0.35))
    return done_by_role(pb)


def build_fish_school(name, seed, count=42):
    """
    A school of fish (X6 set piece): silver-blue spindles with tail fins in a loose, flattened cloud about 34 m long,
    all heading +Y (glTF -Z) so the runtime can point the school along its path. Its base is on z = 0.
    """
    pb = PropBuilder(name)
    rng = random.Random(seed)
    for _ in range(count):
        while True:
            x, y, z = rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1)
            if x * x + y * y + z * z <= 1.0:
                break
        cx, cy, cz = x * 12.0, y * 17.0, 9.0 + z * 7.0
        L = rng.uniform(1.6, 2.6)
        w = L * 0.22
        h = L * 0.3
        nose = (cx, cy + L * 0.55, cz)
        tail = (cx, cy - L * 0.45, cz)
        mid = [(cx + w, cy, cz), (cx, cy, cz + h), (cx - w, cy, cz), (cx, cy, cz - h)]
        verts = [nose, tail] + mid
        faces = [(0, 3, 2), (0, 4, 3), (0, 5, 4), (0, 2, 5), (1, 2, 3), (1, 3, 4), (1, 4, 5), (1, 5, 2)]
        shade = rng.uniform(0.0, 1.0)

        def col(px, py, pz, cz=cz, shade=shade):
            back = lerp3((0.16, 0.3, 0.38), (0.25, 0.42, 0.5), shade)
            return back if pz > cz else (0.75, 0.8, 0.85)

        pb.add(verts, faces, "chrome", col)
        fin = [(cx, cy - L * 0.4, cz), (cx, cy - L * 0.75, cz + h * 1.1), (cx, cy - L * 0.75, cz - h * 1.1)]
        pb.add(fin + [(cx + 0.02, fin[0][1], cz)], [(0, 1, 2), (3, 2, 1)], "chrome", (0.55, 0.62, 0.7))
    return done_by_role(pb)


def build_abyss_line(out_dir):
    C.reset_scene()
    objs = [
        build_glass_dome("dome_0"),
        build_glass_tower("tower_0"),
        build_vent_tower("vent_0"),
        build_kelp_bed("kelp_0", 641),
        build_fish_school("fish_0", 653),
    ]
    export(out_dir, "abyss-line", objs)


# ---------------------------------------------------------------------------


def export(out_dir, world, objs):
    path = os.path.join(out_dir, world, "props.glb")
    tris = {o.name: sum(C.triangle_count(c) for c in (o, *o.children) if c.type == "MESH") for o in objs}
    export_objs = list(objs)
    for o in objs:
        export_objs.extend(o.children)
    C.export_glb(path, export_objs)
    print(f"[props] {world}: {sum(tris.values())} tris {tris} -> {path}")


WORLDS = {"sunset-mesa": build_sunset_mesa, "neon-bay": build_neon_bay, "cryo-station": build_cryo_station, "jade-ruins": build_jade_ruins, "orbital-ring": build_orbital_ring, "tempest-spire": build_tempest_spire, "cinder-forge": build_cinder_forge, "abyss-line": build_abyss_line}


def main():
    out_dir = os.path.abspath(C.arg_value("--out", "public/game/worlds"))
    only = C.arg_value("--only")
    for world, fn in WORLDS.items():
        if only and world != only:
            continue
        fn(out_dir)


main()
