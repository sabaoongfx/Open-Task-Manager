/** How much width a scrollbar takes here, so table headers can line up with their rows. */
export function measureScrollbarWidth(): number {
  const outer = document.createElement("div");
  outer.style.cssText = "visibility:hidden;overflow:scroll;position:absolute;top:-9999px;width:100px;height:100px;";
  const inner = document.createElement("div");
  outer.appendChild(inner);
  document.body.appendChild(outer);
  const width = outer.offsetWidth - inner.offsetWidth;
  document.body.removeChild(outer);
  return width;
}
