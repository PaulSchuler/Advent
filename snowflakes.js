const NUMBER_OF_SNOWFLAKES = 500;
const MAX_SNOWFLAKE_SIZE = 3;
const MAX_SNOWFLAKE_SPEED = 0.2;
const SNOWFLAKE_COLOUR = '#ddd';
const snowflakes = [];

const canvas = document.createElement('canvas');
canvas.style.position = 'fixed';
canvas.style.pointerEvents = 'none';
canvas.style.top = '0px';
canvas.style.left = '0px';
canvas.width = window.innerWidth;
canvas.height = window.innerHeight;
document.body.appendChild(canvas);

const ctx = canvas.getContext('2d');

const createSnowflake = () => ({
    x: Math.random() * canvas.width,
    y: Math.random() * canvas.height,
    radius: Math.floor(Math.random() * MAX_SNOWFLAKE_SIZE) + 1,
    speed: Math.random() * MAX_SNOWFLAKE_SPEED + 0.5,
    sway: Math.random() - 0.5
});

const updateSnowflake = snowflake => {
    snowflake.y += snowflake.speed;
    snowflake.x += snowflake.sway;
    if (snowflake.y > canvas.height) {
        Object.assign(snowflake, createSnowflake());
    }
}

const animate = () => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Alle Flocken in einem Pfad sammeln und einmal füllen (schneller als 500 einzelne Füllungen)
    ctx.beginPath();
    snowflakes.forEach(snowflake => {
        updateSnowflake(snowflake);
        ctx.moveTo(snowflake.x + snowflake.radius, snowflake.y);
        ctx.arc(snowflake.x, snowflake.y, snowflake.radius, 0, Math.PI * 2);
    });
    ctx.fillStyle = SNOWFLAKE_COLOUR;
    ctx.fill();

    requestAnimationFrame(animate);
}

for (let i = 0; i < NUMBER_OF_SNOWFLAKES; i++) {
    snowflakes.push(createSnowflake());
}

window.addEventListener('resize', () => {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
});

animate();
