import { icon } from '../icons.js';
export function render(container, tools) {
  container.innerHTML = `<p>Navigation &amp; sensor utilities</p><div class="tool-grid">${tools.map(tool => `<button class="tool" data-route="${tool.id}">${icon(tool.icon)}<h2>${tool.title}</h2><small>Placeholder</small></button>`).join('')}</div>`;
}
