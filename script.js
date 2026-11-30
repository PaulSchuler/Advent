import * as zip from './lib/zip.min.js';

// --- Einstellungen ---
const ZIP_URL = 'img/images.zip';
const PASSWORD_PROMPT = 'Bitte gib Liv`s zweiten Namen ein:';
const PASSWORD_STORAGE_KEY = 'advent-password';
const LEGACY_PASSWORD_STORAGE_KEY = 'password'; // Schlüssel bis 2025, wird einmalig übernommen
const MAX_PASSWORD_ATTEMPTS = 3;
const FLYING_ANIMATION_INTERVAL = 15000; // 15 Sekunden
const FLIGHT_DURATION = 30000; // normaler Flug über den Bildschirm
const ROCKET_DURATION = 3600; // Raketenflug über den ganzen Bildschirm, kürzere Reststrecke geht schneller
const ROCKET_SNOW_PER_SECOND = 90; // Schnee aus der Rakete
const ROCKET_SNOW_GAP = 10; // dazu eine Flocke je so viele px Flugstrecke, damit die Spur nicht abreißt
const DOOR_COLORS = ["#2f6fd6", "#f2b52e", "#cdd6e0", "#d8342c"]; // Blau, Gold, Silber, Rot
const DOOR_SIZE = 7; // Kugelgröße in % der Kalenderbreite
const IMAGE_FILE_PATTERN = /\.(png|jpe?g|gif|webp)$/i;
const LOAD_ERROR_MESSAGE = 'Die Bilder konnten nicht geladen werden. Bitte prüfe die Internetverbindung und lade die Seite neu.';

// Zum Testen: lokal (localhost) die Seite mit ?tag=24 öffnen, dann gilt der 24.12.
// Auf GitHub Pages wird der Parameter ignoriert.
const DEBUG_DAY = readDebugDay();

// Definition der Türen (Tag 1-23), Angaben in % der Kalenderbreite/-höhe
const doors = [
    { x: 55, y: 49, day: 1 }, { x: 72, y: 78, day: 2 }, { x: 63, y: 19, day: 3 },
    { x: 33, y: 48, day: 4 }, { x: 0, y: 78, day: 5 }, { x: 38, y: 62, day: 6 },
    { x: 24, y: 68, day: 7 }, { x: 70, y: 45, day: 8 }, { x: 16, y: 80, day: 9 },
    { x: 91, y: 78, day: 10 }, { x: 30, y: 20, day: 11 }, { x: 80, y: 48, day: 12 },
    { x: 53, y: 78, day: 13 }, { x: 62, y: 33, day: 14 }, { x: 14, y: 59, day: 15 },
    { x: 19, y: 35, day: 16 }, { x: 45, y: 21, day: 17 }, { x: 19, y: 45, day: 18 },
    { x: 58, y: 66, day: 19 }, { x: 30, y: 81, day: 20 }, { x: 46, y: 40, day: 21 },
    { x: 33, y: 31, day: 22 }, { x: 79, y: 60, day: 23 },
];
// Definition für Tag 24 (Stern)
const starData = { x: 42, y: -4, day: 24, size: 15 };


// --- Globale Variablen ---
let bilder = []; // bilder[tag] = Bild-URL, Tag aus dem Dateinamen (1.jpeg -> 1)

// --- DOM-Elemente ---
const clausContainer = document.getElementById('claus-container');
const responsiveDiv = document.getElementById('responsiveDiv');
const loadingImage = document.querySelector('.loading-image');
const flyingObject = document.getElementById('flying-object');

// --- Start ---
startFlight();
flyingObject.addEventListener('click', igniteRocket);

// Der Download startet sofort, also schon während die Passwortabfrage offen ist.
const zipDownload = downloadZip();
zipDownload.catch(() => {}); // Fehler wird in unlockCalendar() behandelt

unlockCalendar().then((unlocked) => {
    if (unlocked) initApp();
});

// --- Passwort & Bilder ---

/**
 * Entschlüsselt die Bilder mit dem gespeicherten Passwort. Fehlt es oder ist es falsch
 * (z. B. neues Jahr mit neuem Passwort), wird nachgefragt. Ein richtiges Passwort wird
 * gespeichert, damit die Abfrage nur einmal kommt.
 * @returns {Promise<boolean>} true, wenn die Bilder entschlüsselt wurden
 */
async function unlockCalendar() {
    let password = readStoredPassword();
    let isStoredPassword = password !== null;
    let attempts = 0;

    while (true) {
        if (!isStoredPassword) {
            if (attempts >= MAX_PASSWORD_ATTEMPTS) {
                alert('Maximale Anzahl von Versuchen erreicht.');
                return false;
            }
            const input = prompt(PASSWORD_PROMPT);
            if (input === null) {
                alert('Eingabe abgebrochen.');
                return false;
            }
            password = input.trim();
        }

        let result = 'wrong-password'; // leere Eingabe zählt als Fehlversuch
        if (password) {
            let zipBlob;
            try {
                zipBlob = await zipDownload;
            } catch (error) {
                console.error('Fehler beim Laden der ZIP-Datei:', error);
                alert(LOAD_ERROR_MESSAGE);
                return false;
            }
            result = await decryptImages(zipBlob, password);
        }

        if (result === 'ok') {
            storePassword(password);
            return true;
        }
        if (result === 'error') {
            alert(LOAD_ERROR_MESSAGE);
            return false;
        }

        // Falsches Passwort
        if (isStoredPassword) {
            forgetStoredPassword();
            isStoredPassword = false;
        } else {
            attempts++;
            if (attempts < MAX_PASSWORD_ATTEMPTS) {
                alert('Falsches Passwort. Bitte versuche es erneut.');
            }
        }
    }
}

/**
 * Lädt die ZIP-Datei. 'no-cache' fragt beim Server nach, ob es eine neuere Version gibt,
 * lädt die Datei aber nur neu herunter, wenn sie sich geändert hat.
 * @returns {Promise<Blob>}
 */
async function downloadZip() {
    const response = await fetch(ZIP_URL, { cache: 'no-cache' });
    if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
    }
    return response.blob();
}

/**
 * Entschlüsselt alle Bilder aus der ZIP-Datei. Der Tag ergibt sich aus der Zahl
 * im Dateinamen (z. B. 7.jpeg -> 7. Dezember).
 * @returns {Promise<'ok'|'wrong-password'|'error'>}
 */
async function decryptImages(zipBlob, password) {
    const reader = new zip.ZipReader(new zip.BlobReader(zipBlob), { password });
    const images = [];
    try {
        const entries = await reader.getEntries();
        for (const entry of entries) {
            const day = dayFromFilename(entry);
            if (day === null) continue;
            const imageBlob = await entry.getData(new zip.BlobWriter());
            images[day] = URL.createObjectURL(imageBlob);
        }
        if (images.length === 0) {
            console.error('Die ZIP-Datei enthält keine Bilder mit Tagesnummer (1.jpeg bis 24.jpeg).');
            return 'error';
        }
        bilder = images;
        return 'ok';
    } catch (error) {
        images.forEach((url) => URL.revokeObjectURL(url));
        if (isPasswordError(error)) {
            return 'wrong-password';
        }
        console.error('Fehler beim Entpacken der Bilder:', error);
        return 'error';
    } finally {
        await reader.close();
    }
}

/**
 * Liest den Tag aus dem Dateinamen eines ZIP-Eintrags.
 * @returns {number|null} Tag 1-24 oder null, wenn der Eintrag kein Tagesbild ist
 */
function dayFromFilename(entry) {
    if (entry.directory) return null;
    const name = entry.filename.split('/').pop();
    // Versteckte Dateien (z. B. "._1.jpeg" aus macOS-ZIPs) überspringen
    if (name.startsWith('.') || !IMAGE_FILE_PATTERN.test(name)) return null;
    const match = name.match(/\d+/);
    const day = match ? parseInt(match[0], 10) : NaN;
    return day >= 1 && day <= 24 ? day : null;
}

function isPasswordError(error) {
    return [zip.ERR_INVALID_PASSWORD, zip.ERR_ENCRYPTED, zip.ERR_INVALID_SIGNATURE].includes(error?.message);
}

function readStoredPassword() {
    return localStorage.getItem(PASSWORD_STORAGE_KEY) || localStorage.getItem(LEGACY_PASSWORD_STORAGE_KEY) || null;
}

function storePassword(password) {
    localStorage.setItem(PASSWORD_STORAGE_KEY, password);
    localStorage.removeItem(LEGACY_PASSWORD_STORAGE_KEY);
}

function forgetStoredPassword() {
    localStorage.removeItem(PASSWORD_STORAGE_KEY);
    localStorage.removeItem(LEGACY_PASSWORD_STORAGE_KEY);
}

// --- Kalender ---

/**
 * Initialisiert die Anwendung nach erfolgreicher Passwortprüfung.
 */
function initApp() {
    loadingImage.remove();

    createDoors();
    initAnimation();

    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') closeImageModal();
        // Seite speichern (Strg+S) und drucken / als PDF sichern (Strg+P) sperren
        if ((event.ctrlKey || event.metaKey) && ['s', 'p'].includes(event.key.toLowerCase())) {
            event.preventDefault();
        }
    });
    document.body.style.cursor = 'url("img/cursor.png"), auto';
}

/**
 * Erstellt alle Türen (Kugeln und Stern). Die Positionen sind in Prozent
 * angegeben, deshalb passen sie sich ohne JavaScript an die Fenstergröße an.
 */
function createDoors() {
    createDoorElement(starData, true);
    doors.forEach((door) => createDoorElement({ ...door, size: DOOR_SIZE }, false));
}

/**
 * Erstellt eine Tür (Kugel oder Stern).
 * @param {object} data - { x, y, day, size }
 * @param {boolean} isStar - Ob es sich um den Stern handelt
 */
function createDoorElement(data, isStar) {
    const { day } = data;

    const door = document.createElement('div');
    door.classList.add(isStar ? 'star' : 'circle');
    placeElement(door, data);

    if (!isStar) {
        door.style.setProperty('--ball-color', DOOR_COLORS[Math.floor(Math.random() * DOOR_COLORS.length)]);
        const cap = document.createElement('span'); // goldene Kappe mit Öse
        cap.classList.add('cap');
        door.appendChild(cap);
    }

    const dayText = document.createElement('span');
    dayText.textContent = day;
    dayText.classList.add('day-text');
    door.appendChild(dayText);

    door.addEventListener('click', () => {
        if (!isDoorOpen(day)) {
            wobble(door);
            return;
        }
        if (!bilder[day]) {
            console.warn(`Kein Bild für Tag ${day} in der ZIP-Datei.`);
            wobble(door);
            return;
        }
        openImageModal(day);
    });
    door.addEventListener('animationend', () => door.classList.remove('wobble'));

    responsiveDiv.appendChild(door);
}

/**
 * Setzt Position und Breite in Prozent. Die Höhe ergibt sich per CSS (aspect-ratio).
 */
function placeElement(element, { x, y, size }) {
    element.style.left = `${x}%`;
    element.style.top = `${y}%`;
    element.style.width = `${size}%`;
}

/**
 * Lässt eine gesperrte Tür kurz wackeln.
 */
function wobble(element) {
    element.classList.remove('wobble');
    void element.offsetWidth; // startet die Animation neu, falls sie noch läuft
    element.classList.add('wobble');
}

/**
 * Prüft beim Klick (nicht beim Laden), ob die Tür schon offen ist. So geht
 * die neue Tür auch auf, wenn die Seite über Nacht offen bleibt.
 */
function isDoorOpen(day) {
    const today = getToday();
    return today.month === 12 && day <= today.day;
}

function getToday() {
    if (DEBUG_DAY) {
        return { month: 12, day: DEBUG_DAY };
    }
    const now = new Date();
    return { month: now.getMonth() + 1, day: now.getDate() }; // Monate sind 0-basiert
}

function readDebugDay() {
    const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
    if (!isLocal) return null;
    const day = parseInt(new URLSearchParams(location.search).get('tag'), 10);
    if (!(day >= 1 && day <= 31)) return null;
    console.warn(`DEBUG-MODUS: Datum ist auf den ${day}.12. gesetzt.`);
    return day;
}

/**
 * Öffnet das Modal-Fenster mit dem Bild des Tages.
 * @param {number} day - Der Tag, für den das Bild angezeigt wird.
 */
function openImageModal(day) {
    closeImageModal();

    const modal = document.createElement('div');
    modal.classList.add('image-modal');

    const img = document.createElement('img');
    img.src = bilder[day];
    img.classList.add('modal-image');
    img.draggable = false;

    // Der Rahmen liegt als durchsichtige Fläche über dem Bild (styles.css). Rechtsklick,
    // Langdruck und Ziehen treffen dadurch nie das Bild selbst.
    const frame = document.createElement('div');
    frame.classList.add('modal-frame');
    frame.appendChild(img);
    modal.addEventListener('contextmenu', (event) => event.preventDefault());
    modal.addEventListener('dragstart', (event) => event.preventDefault());

    const closeButton = document.createElement('span');
    closeButton.textContent = '×';
    closeButton.classList.add('close-button');
    closeButton.addEventListener('click', closeImageModal);

    modal.addEventListener('click', (event) => {
        if (event.target === modal) {
            closeImageModal();
        }
    });

    modal.appendChild(frame);
    modal.appendChild(closeButton);
    clausContainer.appendChild(modal);
}

function closeImageModal() {
    document.querySelector('.image-modal')?.remove();
}

// --- Animation ---

/**
 * Lässt den Weihnachtsmann einmal über den Bildschirm fliegen, zufällig von links oder
 * von rechts. Danach startet der nächste Flug.
 */
function startFlight() {
    const fromRight = Math.random() < 0.5;
    flyingObject.classList.remove('rocket');
    flyingObject.classList.toggle('from-right', fromRight);
    fly([
        { transform: fromRight ? 'translateX(calc(100vw + 400px))' : 'translateX(-500px)' },
        flightEnd(),
    ], FLIGHT_DURATION);
}

/** Endpunkt des Flugs, je nach Richtung links oder rechts außerhalb des Bildschirms */
function flightEnd() {
    const fromRight = flyingObject.classList.contains('from-right');
    return { transform: fromRight ? 'translateX(calc(-10vw - 100px))' : 'translateX(110vw)' };
}

function fly(keyframes, duration) {
    const flight = flyingObject.animate(keyframes, { duration, fill: 'forwards' });
    flight.onfinish = startFlight;
}

/**
 * Zündet beim Antippen den Raketenantrieb: kurz ausholen, dann mit Flamme und Schneespur
 * in Flugrichtung davon.
 */
function igniteRocket() {
    if (flyingObject.classList.contains('rocket')) return;
    const fromRight = flyingObject.classList.contains('from-right');
    const x = new DOMMatrix(getComputedStyle(flyingObject).transform).m41;
    const remaining = fromRight ? x + 100 : window.innerWidth - x;
    const share = Math.min(1, Math.max(0, remaining / window.innerWidth));

    flyingObject.classList.add('rocket');
    flyingObject.getAnimations().forEach((animation) => {
        if (!(animation instanceof CSSTransition)) animation.cancel(); // die Flughöhe (top) läuft weiter
    });
    fly([
        { transform: `translateX(${x}px)`, easing: 'ease-out' },
        { transform: `translateX(${x + (fromRight ? 14 : -14)}px)`, offset: 0.18, easing: 'cubic-bezier(0.45, 0, 0.9, 0.75)' },
        flightEnd(),
    ], ROCKET_DURATION * (0.4 + 0.6 * share));
    blowSnowTrail();
}

/** Bläst hinten aus der Rakete Schnee, solange sie fliegt. Er fällt zu Boden und bleibt liegen. */
function blowSnowTrail() {
    const flame = flyingObject.querySelector('.flame');
    const fromRight = flyingObject.classList.contains('from-right');
    const backwards = fromRight ? 1 : -1;
    let last = null;
    let amount = 0;
    const step = (now) => {
        if (!flyingObject.classList.contains('rocket')) return;
        const box = flame.getBoundingClientRect();
        const x = fromRight ? box.right : box.left;
        const y = box.top + box.height * 0.65; // Ende der Flamme, der Schlitten steht schräg
        if (last) {
            amount += (now - last.now) / 1000 * ROCKET_SNOW_PER_SECOND + Math.abs(x - last.x) / ROCKET_SNOW_GAP;
            for (amount = Math.min(amount, 40); amount >= 1; amount--) {
                const t = Math.random();
                window.blowSnow?.(
                    last.x + (x - last.x) * t,
                    last.y + (y - last.y) * t,
                    backwards * (0.5 + Math.random() * 2.5),
                    (Math.random() - 0.5) * 2.5,
                );
            }
        }
        last = { x, y, now };
        requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
}

/**
 * Startet die Intervall-Animation für die Flughöhe des Weihnachtsmanns.
 */
function initAnimation() {
    setInterval(updateFlyingObjectPosition, FLYING_ANIMATION_INTERVAL);
    updateFlyingObjectPosition(); // Einmal sofort ausführen
}

/**
 * Aktualisiert die vertikale Position des fliegenden Objekts zufällig.
 */
function updateFlyingObjectPosition() {
    const randomNumber = Math.floor(Math.random() * (70 - 10 + 1)) + 10;
    flyingObject.style.top = `${randomNumber}%`;
}
