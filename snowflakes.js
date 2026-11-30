// Schneefall mit Boden: Auf Höhe des Bodens im Baumbild liegt ein Boden im selben Stil,
// darauf eine dünne Schneeschicht. Die Flocken bleiben darauf liegen und die Schicht wächst.
// Maus (PC) und Finger (Handy) wirbeln Flocken und liegenden Schnee auf.

// --- Schneeflocken ---
const NUMBER_OF_SNOWFLAKES = 500;
const MAX_SNOWFLAKE_SIZE = 3;
const MAX_SNOWFLAKE_SPEED = 0.2;
const SNOWFLAKE_COLOUR = '#ddd';
const RESTING_SECONDS = 15;     // so lange bleibt eine gelandete Flocke sichtbar liegen, dann gehört sie zur Schneeschicht
const RESTING_PER_PIXEL = 0.6;  // höchstens so viele liegende Flocken je px Bildschirmbreite

// --- Boden ---
// Höhen als Anteil der Baumhöhe, damit es auf PC und Handy gleich aussieht.
const GROUND_LEVEL = 0.983;     // Höhe des Bodens im Baumbild
const GROUND_TOP = '#b7d9cf';   // Farben wie der Boden unter dem Baum
const GROUND_COLOUR = '#9bc6b8';
const GROUND_BOTTOM = '#86b1a4';
const TREE_IMAGE_WIDTH = 665;   // Breite von img/tree.webp in Pixeln
const TUFT_SOURCES = [          // Grasbüschel aus dem Baumbild (Pixel im Bild)
    { x: 116, y: 790, w: 112, h: 54 },
    { x: 404, y: 790, w: 102, h: 54 },
];

// --- Schneeschicht ---
const SNOW_START_DEPTH = 0.015; // so viel liegt schon beim Öffnen der Seite
const SNOW_MAX_DEPTH = 0.04;    // höher wird die Schicht durch Schneefall nicht
const SNOW_FILL_SECONDS = 120;  // so lange dauert es von der Start- bis zur Maximalhöhe
const SNOW_LIGHT = '#f4fbf8';   // wie die Schneetupfer am Baum
const SNOW_SHADE = '#d4eae3';   // unten leicht schattiert, wie der Schneehügel am Stamm
const SNOW_OUTLINE = '#0a3530'; // Kontur wie beim Baum
const COLUMN_WIDTH = 3;         // px, so fein wird die Schneeschicht berechnet
const MAX_SLOPE = 1.4;          // px Höhenunterschied je Spalte, steilere Hänge rutschen ab
const SMOOTHING = 0.03;         // glättet kleine Unebenheiten, Spuren verschwinden nur langsam

// --- Aufwirbeln mit Maus oder Finger ---
const STIR_FORCE = 0.5;         // wie heftig Flocken und Schnee wegfliegen (1 = doppelt so stark wie jetzt)
const STIR_RADIUS = 0.1;        // Wirkungsbereich, Anteil der Baumbreite
const DIG_DEPTH = 0.0012;       // so viel Schnee trägt eine Bewegung höchstens ab, Anteil der Baumhöhe
const KICKED_SIZE = 0.0027;     // Größe der aufgewirbelten Schneekrümel, Anteil der Baumhöhe
const MAX_KICKED = 1200;        // höchstens so viele Schneekrümel gleichzeitig in der Luft
const GRAVITY = 0.12;           // px pro Bild², zieht aufgewirbelten Schnee zurück
const MAX_SPEED = 12 * STIR_FORCE; // px pro Bild

const AVERAGE_SPEED = 0.5 + MAX_SNOWFLAKE_SPEED / 2;
const MEAN_RADIUS_SQUARED = 14 / 3; // Mittelwert von r² bei Radius 1, 2 oder 3
const TAU = Math.PI * 2;

const tree = document.getElementById('responsiveDiv');
const canvas = document.createElement('canvas');
canvas.style.position = 'fixed';
canvas.style.pointerEvents = 'none';
canvas.style.top = '0px';
canvas.style.left = '0px';
document.body.appendChild(canvas);
const ctx = canvas.getContext('2d');

// Baumbild für die Grasbüschel (kommt aus dem Cache, wird schon als Hintergrund geladen)
const treeImage = new Image();
treeImage.src = 'img/tree.webp';

let width = 0;
let height = 0;
let groundY = 0;          // Oberkante des Bodens
let treeHeight = 0;
let treeWidth = 0;
let treeCenterX = 0;
let stirRadius = 50;
let flakeVolume = 1;      // Schnee, den eine Flocke im Mittel mitbringt (px²)
let kickedVolume = 1;     // Schnee pro aufgewirbeltem Krümel (px²)
let kickedCarry = 0;      // Rest, der noch keinen ganzen Krümel ergibt
let snowDepth = new Float32Array(0); // Höhe der Schneeschicht je Spalte (px)
let settleForward = true;

const snowflakes = [];
const resting = [];       // gelandete Flocken, liegen eine Weile sichtbar auf der Schneeschicht
const kicked = [];        // aufgewirbelter Schnee vom Boden
const pointers = new Map(); // letzte Position von Maus und Fingern
const tufts = createTufts();

// --- Größe ---

function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2); // scharf auf dem Handy, aber nicht zu langsam
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const box = tree.getBoundingClientRect();
    const oldTreeHeight = treeHeight;
    treeHeight = box.height || height * 0.8;
    treeWidth = box.width || width * 0.6;
    treeCenterX = box.width ? box.left + box.width / 2 : width / 2;
    groundY = Math.min(box.height ? box.top + box.height * GROUND_LEVEL : height * 0.9, height);
    stirRadius = Math.max(40, Math.min(80, treeWidth * STIR_RADIUS));

    resizeSnowCover(Math.ceil(width / COLUMN_WIDTH), oldTreeHeight ? treeHeight / oldTreeHeight : 1);

    // Pro Flocke so viel Schnee, dass die Schicht in SNOW_FILL_SECONDS voll ist, egal wie groß der Bildschirm ist
    const landingsPerSecondAndPixel = NUMBER_OF_SNOWFLAKES * AVERAGE_SPEED * 60 / Math.max(groundY, 1) / Math.max(width, 1);
    const growthPerSecond = (SNOW_MAX_DEPTH - SNOW_START_DEPTH) * treeHeight / SNOW_FILL_SECONDS;
    flakeVolume = growthPerSecond / landingsPerSecondAndPixel;
    kickedVolume = (treeHeight * KICKED_SIZE) ** 2;
}

function resizeSnowCover(columns, scale) {
    if (snowDepth.length === 0) {
        snowDepth = startingSnowCover(columns);
        return;
    }
    if (columns === snowDepth.length && scale === 1) return;
    const old = snowDepth;
    snowDepth = new Float32Array(columns);
    for (let i = 0; i < columns; i++) {
        snowDepth[i] = old[Math.min(old.length - 1, Math.floor(i * old.length / columns))] * scale;
    }
}

/** Dünne, leicht wellige Schneeschicht für den Start */
function startingSnowCover(columns) {
    const depth = new Float32Array(columns);
    const base = SNOW_START_DEPTH * treeHeight;
    const phase1 = Math.random() * TAU;
    const phase2 = Math.random() * TAU;
    for (let i = 0; i < columns; i++) {
        const x = i * COLUMN_WIDTH;
        depth[i] = base * (1 + 0.25 * Math.sin(x / 90 + phase1) + 0.15 * Math.sin(x / 37 + phase2));
    }
    return depth;
}

/** Grasbüschel links und rechts vom Baum, Abstand vom Baum in Baumbreiten */
function createTufts() {
    const list = [];
    for (const side of [-1, 1]) {
        let offset = 0.6 + Math.random() * 0.15; // erst neben dem Boden im Baumbild
        while (offset < 5) {
            list.push({
                offset: side * offset,
                source: TUFT_SOURCES[Math.floor(Math.random() * TUFT_SOURCES.length)],
                scale: 0.7 + Math.random() * 0.35,
                mirror: Math.random() < 0.5,
            });
            offset += 0.35 + Math.random() * 0.45;
        }
    }
    return list;
}

// --- Flocken ---

function createSnowflake(snowflake = {}) {
    snowflake.radius = Math.floor(Math.random() * MAX_SNOWFLAKE_SIZE) + 1;
    snowflake.speed = Math.random() * MAX_SNOWFLAKE_SPEED + 0.5;
    snowflake.sway = Math.random() - 0.5;
    snowflake.volume = flakeVolume * snowflake.radius ** 2 / MEAN_RADIUS_SQUARED;
    snowflake.x = Math.random() * width;
    snowflake.y = -snowflake.radius - Math.random() * 20; // oben, knapp außerhalb des Bildschirms
    snowflake.vx = snowflake.sway;
    snowflake.vy = snowflake.speed;
    return snowflake;
}

/** Oberkante der Schneeschicht an Position x */
function surfaceAt(x) {
    const depth = snowDepth[Math.floor(x / COLUMN_WIDTH)];
    return groundY - (depth || 0);
}

/** Legt Schnee an Position x ab, verteilt auf fünf Spalten. Über limit wächst nichts mehr. */
function deposit(x, volume, limit) {
    const column = Math.floor(x / COLUMN_WIDTH);
    const amount = volume / COLUMN_WIDTH / 9;
    addSnow(column - 2, amount, limit);
    addSnow(column - 1, amount * 2, limit);
    addSnow(column, amount * 3, limit);
    addSnow(column + 1, amount * 2, limit);
    addSnow(column + 2, amount, limit);
}

function addSnow(column, amount, limit) {
    if (column >= 0 && column < snowDepth.length && snowDepth[column] < limit) {
        snowDepth[column] += amount;
    }
}

/** Gelandete Flocke bleibt sichtbar liegen */
function rest(x, radius) {
    if (resting.length < width * RESTING_PER_PIXEL) resting.push({ x, radius, age: 0 });
}

function updateSnowflakes(dt) {
    const maxDepth = SNOW_MAX_DEPTH * treeHeight;
    const calm = 1 - Math.pow(0.96, dt); // aufgewirbelte Flocken beruhigen sich wieder
    for (const snowflake of snowflakes) {
        snowflake.vx += (snowflake.sway - snowflake.vx) * calm;
        snowflake.vy += (snowflake.speed - snowflake.vy) * calm;
        snowflake.x += snowflake.vx * dt;
        snowflake.y += snowflake.vy * dt;

        if (snowflake.x < -20) snowflake.x += width + 40;
        else if (snowflake.x > width + 20) snowflake.x -= width + 40;

        if (snowflake.vy > 0 && snowflake.y + snowflake.radius * 0.5 >= surfaceAt(snowflake.x)) {
            deposit(snowflake.x, snowflake.volume, maxDepth);
            rest(snowflake.x, snowflake.radius);
            createSnowflake(snowflake);
        }
    }
}

function updateResting(dt) {
    const seconds = dt / 60;
    for (let i = resting.length - 1; i >= 0; i--) {
        resting[i].age += seconds;
        if (resting[i].age >= RESTING_SECONDS) {
            resting[i] = resting[resting.length - 1];
            resting.pop();
        }
    }
}

function updateKicked(dt) {
    const pileLimit = SNOW_MAX_DEPTH * treeHeight * 3; // zusammengeschobene Haufen dürfen höher werden
    const drag = Math.pow(0.97, dt);
    for (let i = kicked.length - 1; i >= 0; i--) {
        const crumb = kicked[i];
        crumb.vy = Math.min(crumb.vy + GRAVITY * dt, crumb.fall);
        crumb.vx *= drag;
        crumb.x += crumb.vx * dt;
        crumb.y += crumb.vy * dt;

        const landed = crumb.vy > 0 && crumb.y >= surfaceAt(crumb.x);
        if (landed) {
            deposit(crumb.x, crumb.volume, pileLimit);
            rest(crumb.x, crumb.radius);
        }
        if (landed || crumb.x < -20 || crumb.x > width + 20) {
            kicked[i] = kicked[kicked.length - 1];
            kicked.pop();
        }
    }
}

/** Zu steile Hänge rutschen ab, kleine Unebenheiten glätten sich, zu hohe Haufen sacken zusammen. */
function settleSnow(dt) {
    const last = snowDepth.length - 1;
    settleForward = !settleForward; // abwechselnd von links und rechts, damit nichts in eine Richtung wandert
    for (let j = 0; j < last; j++) {
        const i = settleForward ? j : last - 1 - j;
        const difference = snowDepth[i] - snowDepth[i + 1];
        if (Math.abs(difference) > MAX_SLOPE) {
            const move = (difference - Math.sign(difference) * MAX_SLOPE) * 0.25;
            snowDepth[i] -= move;
            snowDepth[i + 1] += move;
        }
    }
    const smoothing = Math.min(SMOOTHING * dt, 0.25);
    for (let i = 1; i < last; i++) {
        snowDepth[i] += (snowDepth[i - 1] + snowDepth[i + 1] - 2 * snowDepth[i]) * smoothing;
    }
    const maxDepth = SNOW_MAX_DEPTH * treeHeight;
    const sink = 0.02 * dt;
    for (let i = 0; i <= last; i++) {
        if (snowDepth[i] > maxDepth) snowDepth[i] = Math.max(maxDepth, snowDepth[i] - sink);
    }
}

// --- Aufwirbeln ---

function stir(id, x, y) {
    const previous = pointers.get(id);
    pointers.set(id, { x, y });
    if (!previous) return;
    const dx = x - previous.x;
    const dy = y - previous.y;
    const distance = Math.hypot(dx, dy);
    if (distance < 1 || distance > 250) return; // Sprung, z. B. Maus kommt von außerhalb des Fensters
    stirAir(previous.x, previous.y, dx, dy, distance);
    stirGround(previous.x, previous.y, dx, dy, distance);
}

/** Flocken in der Nähe der Bewegung werden mitgerissen und verwirbelt. */
function stirAir(x0, y0, dx, dy, distance) {
    const lengthSquared = distance * distance;
    const push = (particle) => {
        // Abstand zur Strecke, die Maus oder Finger seit dem letzten Mal zurückgelegt haben
        const t = Math.max(0, Math.min(1, ((particle.x - x0) * dx + (particle.y - y0) * dy) / lengthSquared));
        const gap = Math.hypot(particle.x - (x0 + t * dx), particle.y - (y0 + t * dy));
        if (gap >= stirRadius) return;
        const strength = (1 - gap / stirRadius) ** 2 * 0.35 * STIR_FORCE;
        const swirl = distance * strength * 0.6;
        particle.vx += dx * strength + (Math.random() - 0.5) * swirl;
        particle.vy += dy * strength + (Math.random() - 0.5) * swirl;
        const speed = Math.hypot(particle.vx, particle.vy);
        if (speed > MAX_SPEED) {
            particle.vx *= MAX_SPEED / speed;
            particle.vy *= MAX_SPEED / speed;
        }
    };
    snowflakes.forEach(push);
    kicked.forEach(push);
}

/** Liegender Schnee in der Nähe der Bewegung wird abgetragen und fliegt hoch. */
function stirGround(x0, y0, dx, dy, distance) {
    const reachX = stirRadius;
    const left = Math.min(x0, x0 + dx) - reachX;
    const right = Math.max(x0, x0 + dx) + reachX;
    const first = Math.max(0, Math.floor(left / COLUMN_WIDTH));
    const last = Math.min(snowDepth.length - 1, Math.floor(right / COLUMN_WIDTH));
    const force = Math.min(0.3 + distance / 10, 2); // auch langsames Schieben bewegt etwas Schnee
    const dig = DIG_DEPTH * treeHeight * force;
    let touched = false;

    for (let i = first; i <= last && kicked.length < MAX_KICKED; i++) {
        const x = (i + 0.5) * COLUMN_WIDTH;
        const t = dx === 0 ? 0.5 : Math.max(0, Math.min(1, (x - x0) / dx));
        const pointerX = x0 + t * dx;
        const pointerY = y0 + t * dy;
        const reach = 1 - Math.abs(x - pointerX) / reachX;
        const surface = groundY - snowDepth[i];
        if (reach <= 0 || pointerY < surface - stirRadius * 0.5) continue; // knapp darüber oder im Schnee
        touched = true;

        const removed = Math.min(snowDepth[i], dig * reach);
        if (removed <= 0) continue;
        snowDepth[i] -= removed;

        kickedCarry += removed * COLUMN_WIDTH;
        while (kickedCarry >= kickedVolume && kicked.length < MAX_KICKED) {
            kickedCarry -= kickedVolume;
            kicked.push({
                x: x + (Math.random() - 0.5) * COLUMN_WIDTH,
                y: surface + Math.random() * removed,
                vx: (dx * (0.15 + Math.random() * 0.35) + (Math.random() - 0.5) * 1.5) * STIR_FORCE,
                vy: (-(0.8 + Math.random() * 1.6) * (0.6 + force * 0.6) + Math.min(dy, 0) * 0.25) * STIR_FORCE,
                fall: 0.9 + Math.random() * 0.6,
                radius: 0.8 + Math.random() * 1.2,
                volume: kickedVolume,
            });
        }
    }

    // Liegende Flocken im Weg werden mit aufgewirbelt
    if (touched) {
        for (let i = resting.length - 1; i >= 0; i--) {
            if (resting[i].x > left + reachX * 0.4 && resting[i].x < right - reachX * 0.4) {
                resting[i] = resting[resting.length - 1];
                resting.pop();
            }
        }
    }
}

/** Schnee aus der Rakete des Weihnachtsmanns, wird von script.js aufgerufen */
window.blowSnow = (x, y, vx, vy) => {
    if (kicked.length >= MAX_KICKED || x < -20 || x > width + 20) return;
    kicked.push({
        x, y, vx, vy,
        fall: 0.7 + Math.random() * 0.8,
        radius: 1 + Math.random() * 1.8,
        volume: kickedVolume * 0.4,
    });
};

// --- Zeichnen ---

function drawGround() {
    const ground = ctx.createLinearGradient(0, groundY, 0, Math.max(height, groundY + 1));
    ground.addColorStop(0, GROUND_TOP);
    ground.addColorStop(Math.min(0.25, treeHeight * 0.02 / Math.max(height - groundY, 1)), GROUND_COLOUR);
    ground.addColorStop(1, GROUND_BOTTOM);
    ctx.fillStyle = ground;
    ctx.fillRect(0, groundY, width, height - groundY);
}

function drawTufts() {
    if (!treeImage.complete || !treeImage.naturalWidth) return;
    const unit = treeWidth / TREE_IMAGE_WIDTH;
    for (const tuft of tufts) {
        const { source } = tuft;
        const w = source.w * unit * tuft.scale;
        const h = source.h * unit * tuft.scale;
        const x = treeCenterX + tuft.offset * treeWidth;
        if (x + w < 0 || x - w > width) continue;
        ctx.save();
        ctx.translate(x, groundY);
        if (tuft.mirror) ctx.scale(-1, 1);
        ctx.drawImage(treeImage, source.x, source.y, source.w, source.h, -w / 2, -h, w, h);
        ctx.restore();
    }
}

/**
 * Fährt die Oberfläche der Schneeschicht als weiche Kurve nach. inset verschiebt die
 * Linie nach unten, aber nie unter den Boden.
 */
function traceSurface(inset, reverse) {
    const last = snowDepth.length - 1;
    const px = (i) => Math.min((i + 0.5) * COLUMN_WIDTH, width);
    const py = (i) => groundY - snowDepth[i] + Math.min(inset, snowDepth[i]);
    const step = reverse ? -1 : 1;
    let i = reverse ? last : 0;
    ctx.lineTo(reverse ? width : 0, py(i));
    for (; reverse ? i > 0 : i < last; i += step) {
        ctx.quadraticCurveTo(px(i), py(i), (px(i) + px(i + step)) / 2, (py(i) + py(i + step)) / 2);
    }
    ctx.lineTo(reverse ? 0 : width, py(i));
}

function drawSnowCover() {
    const maxDepth = SNOW_MAX_DEPTH * treeHeight;

    // Schneeschicht auf dem Boden, unten leicht schattiert
    ctx.beginPath();
    traceSurface(0, false);
    ctx.lineTo(width, groundY);
    ctx.lineTo(0, groundY);
    ctx.closePath();
    const shade = ctx.createLinearGradient(0, groundY - maxDepth, 0, groundY);
    shade.addColorStop(0, SNOW_LIGHT);
    shade.addColorStop(1, SNOW_SHADE);
    ctx.fillStyle = shade;
    ctx.fill();

    // Helle Oberkante, folgt der Form der Oberfläche
    ctx.beginPath();
    traceSurface(0, false);
    traceSurface(Math.max(2, maxDepth * 0.3), true);
    ctx.closePath();
    ctx.fillStyle = SNOW_LIGHT;
    ctx.fill();

    // Kontur oben
    ctx.beginPath();
    traceSurface(0, false);
    ctx.lineWidth = Math.max(1.5, treeHeight * 0.004);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = SNOW_OUTLINE;
    ctx.stroke();
}

/** Gelandete Flocken liegen auf der Kante und werden langsam Teil der Schneeschicht */
function drawResting() {
    ctx.beginPath();
    for (const flake of resting) {
        const radius = flake.radius * Math.sqrt(1 - flake.age / RESTING_SECONDS);
        const y = surfaceAt(flake.x) - radius * 0.3;
        ctx.moveTo(flake.x + radius, y);
        ctx.arc(flake.x, y, radius, 0, TAU);
    }
    ctx.fillStyle = SNOW_LIGHT;
    ctx.fill();
}

function drawParticles() {
    // Alle Flocken in einem Pfad sammeln und einmal füllen (schneller als einzelne Füllungen)
    ctx.beginPath();
    for (const particle of snowflakes) {
        ctx.moveTo(particle.x + particle.radius, particle.y);
        ctx.arc(particle.x, particle.y, particle.radius, 0, TAU);
    }
    for (const particle of kicked) {
        ctx.moveTo(particle.x + particle.radius, particle.y);
        ctx.arc(particle.x, particle.y, particle.radius, 0, TAU);
    }
    ctx.fillStyle = SNOWFLAKE_COLOUR;
    ctx.fill();
}

let lastFrame = performance.now();

const animate = (now) => {
    // Zeit statt Bildanzahl: gleich schnell auf 60-Hz- und 120-Hz-Bildschirmen
    const dt = Math.max(0, Math.min((now - lastFrame) / (1000 / 60), 3));
    lastFrame = now;

    updateSnowflakes(dt);
    updateResting(dt);
    updateKicked(dt);
    settleSnow(dt);

    ctx.clearRect(0, 0, width, height);
    drawGround();
    drawTufts();
    drawSnowCover();
    drawResting();
    drawParticles();

    requestAnimationFrame(animate);
};

// --- Start ---

resize();
for (let i = 0; i < NUMBER_OF_SNOWFLAKES; i++) {
    const snowflake = createSnowflake();
    snowflake.y = Math.random() * groundY; // beim Start schon über den ganzen Himmel verteilt
    snowflakes.push(snowflake);
}

window.addEventListener('resize', resize);
new ResizeObserver(resize).observe(tree); // Baum ändert die Größe, z. B. wenn die Adressleiste verschwindet

// Maus (und Stift): einfach darüberfahren, ohne Klicken
window.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'touch') stir('mouse', event.clientX, event.clientY);
}, { passive: true });
document.addEventListener('mouseleave', () => pointers.delete('mouse'));
window.addEventListener('blur', () => pointers.clear());

// Finger: Touch-Events, die laufen auf dem Handy auch während einer Wischgeste weiter
const trackTouches = (event) => {
    for (const touch of event.changedTouches) stir(touch.identifier, touch.clientX, touch.clientY);
};
const endTouches = (event) => {
    for (const touch of event.changedTouches) pointers.delete(touch.identifier);
};
window.addEventListener('touchstart', trackTouches, { passive: true });
window.addEventListener('touchmove', trackTouches, { passive: true });
window.addEventListener('touchend', endTouches, { passive: true });
window.addEventListener('touchcancel', endTouches, { passive: true });

requestAnimationFrame(animate);
