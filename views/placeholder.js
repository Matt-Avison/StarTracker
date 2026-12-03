export function renderPlaceholder(container, description) {
  container.innerHTML = `<section class="placeholder"><h2>${description}</h2><p>Content coming soon.</p><button data-route="home">Return to menu</button></section>`;
}
