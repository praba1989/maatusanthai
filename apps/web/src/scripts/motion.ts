/**
 * Animations of the website. The pages are complete without this file: it only adds movement.
 * Nothing is hidden unless this script runs, and it does nothing for people who ask for less motion.
 */
const root = document.documentElement;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const mouse = matchMedia('(hover: hover) and (pointer: fine)').matches;
const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
const clamp = (n: number, low = 0, high = 1) => Math.min(high, Math.max(low, n));

/** Arrows of the animal slider. These work with reduced motion too, without the glide. */
function rail() {
  const box = document.querySelector<HTMLElement>('[data-rail] .cards');
  const buttons = document.querySelector<HTMLElement>('[data-rail-buttons]');
  const [back, next] = buttons?.querySelectorAll('button') ?? [];
  if (!box || !buttons || !back || !next) return;
  const update = () => {
    buttons.hidden = box.scrollWidth <= box.clientWidth + 4;
    back.disabled = box.scrollLeft < 8;
    next.disabled = box.scrollLeft + box.clientWidth > box.scrollWidth - 8;
  };
  const move = (way: number) => box.scrollBy({ left: way * box.clientWidth * 0.8, behavior: calm ? 'auto' : 'smooth' });
  back.addEventListener('click', () => move(-1));
  next.addEventListener('click', () => move(1));
  box.addEventListener('scroll', update, { passive: true });
  addEventListener('resize', update);
  update();
}

/** Headings come in word by word and blocks rise, once, when they reach the screen. */
function reveal() {
  const watch = new IntersectionObserver(
    (entries) => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting) continue;
        target.classList.add('in');
        watch.unobserve(target);
      }
    },
    { rootMargin: '0px 0px -8% 0px' },
  );
  for (const heading of all('[data-words]')) {
    const words = (heading.textContent ?? '').trim().split(/\s+/);
    heading.replaceChildren(
      ...words.flatMap((word, i) => {
        const span = document.createElement('span');
        span.textContent = word;
        span.style.setProperty('--i', String(i));
        return i ? [' ', span] : [span];
      }),
    );
    watch.observe(heading);
  }
  for (const block of all('[data-rise]')) watch.observe(block);
}

/** Everything that depends on how far the page is scrolled, once per frame. */
function onScroll() {
  const pile = document.querySelector<HTMLElement>('[data-pile]');
  const steps = document.querySelector<HTMLElement>('[data-steps]');
  const now = steps?.querySelector<HTMLElement>('[data-now]');
  const cards = steps ? [...steps.querySelectorAll<HTMLElement>('li')] : [];
  const backs = steps ? [...steps.querySelectorAll<HTMLElement>('.app-steps-back')] : [];
  const sky = document.querySelector<HTMLElement>('[data-reveal]');

  const measure = () => {
    if (!pile) return;
    for (const item of pile.children as HTMLCollectionOf<HTMLElement>) {
      item.style.setProperty('--dx', `${pile.clientWidth / 2 - item.offsetLeft - item.offsetWidth / 2}px`);
      item.style.setProperty('--dy', `${pile.clientHeight / 2 - item.offsetTop - item.offsetHeight / 2}px`);
    }
  };
  const draw = () => {
    waiting = false;
    const high = innerHeight;
    root.style.setProperty('--scroll', String(clamp(scrollY / high)));
    if (pile) {
      const p = clamp((high * 0.92 - pile.getBoundingClientRect().top) / (high * 0.6));
      pile.style.setProperty('--shut', (1 - p * (2 - p)).toFixed(3));
    }
    if (steps) {
      const box = steps.getBoundingClientRect();
      const p = clamp(-box.top / Math.max(1, box.height - high));
      const current = Math.min(cards.length - 1, Math.floor(p * cards.length));
      cards.forEach((card, i) => {
        card.classList.toggle('past', i < current);
        card.classList.toggle('now', i === current);
        backs[i]?.classList.toggle('now', i === current);
      });
      if (now) now.textContent = String(current + 1);
    }
    if (sky && !mouse) {
      const box = sky.getBoundingClientRect();
      sky.style.setProperty('--seen', `${clamp((high * 0.75 - box.top) / (high * 0.7)) * 120}%`);
    }
  };
  let waiting = false;
  const ask = () => {
    if (waiting) return;
    waiting = true;
    requestAnimationFrame(draw);
  };
  addEventListener('scroll', ask, { passive: true });
  addEventListener('resize', () => { measure(); ask(); });
  addEventListener('load', () => { measure(); ask(); });
  measure();
  draw();
}

/** With a mouse: the bull turns a little, the small cow walks after the pointer, and the hill shows its cow. */
function followMouse() {
  const bull = document.querySelector<HTMLElement>('[data-follow]');
  const cow = document.querySelector<SVGElement>('[data-walker]');
  const sky = document.querySelector<HTMLElement>('[data-reveal]');
  if (!bull || !cow || !sky) return;
  const to = { x: innerWidth * 0.52, y: innerHeight * 0.75 };
  const at = { x: -80, y: to.y };
  let faces = 1;
  let running = false;
  const step = () => {
    const dx = to.x - at.x;
    const dy = to.y - at.y;
    const far = Math.hypot(dx, dy);
    at.x += dx * 0.045;
    at.y += dy * 0.045;
    if (Math.abs(dx) > 6) faces = dx > 0 ? 1 : -1;
    cow.style.transform = `translate(${at.x}px, ${at.y}px) scaleX(${faces})`;
    cow.classList.toggle('walking', far > 6);
    running = far > 1;
    if (running) requestAnimationFrame(step);
  };
  const start = () => {
    if (running) return;
    running = true;
    requestAnimationFrame(step);
  };
  cow.classList.add('on');
  start();
  addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    // It stops beside the pointer, so it never covers what is being clicked.
    to.x = clamp(e.clientX + (e.clientX < at.x ? 26 : -90), 0, innerWidth - 64);
    to.y = clamp(e.clientY + 16, 0, innerHeight - 50);
    start();
    bull.style.setProperty('--mx', (e.clientX / innerWidth - 0.5).toFixed(3));
    bull.style.setProperty('--my', (e.clientY / innerHeight - 0.5).toFixed(3));
    const photo = sky.querySelector('img')?.getBoundingClientRect();
    if (!photo) return;
    sky.classList.add('found');
    sky.style.setProperty('--x', `${e.clientX - photo.left}px`);
    sky.style.setProperty('--y', `${e.clientY - photo.top}px`);
  }, { passive: true });
}

rail();
if (!calm) {
  root.classList.add('motion');
  if (mouse) root.classList.add('mouse');
  reveal();
  onScroll();
  if (mouse) followMouse();
}
