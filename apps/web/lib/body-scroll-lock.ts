// Multiple overlays can coexist while navigating. Release the body only after
// the last overlay closes, regardless of React cleanup order.
const locks = new Set<symbol>();
let originalOverflow = "";

export function lockBodyScroll(): () => void {
  const token = Symbol("body-scroll-lock");
  if (locks.size === 0) {
    originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
  }
  locks.add(token);
  return () => {
    if (!locks.delete(token)) return;
    if (locks.size === 0) document.body.style.overflow = originalOverflow;
  };
}
