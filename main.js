import { icon } from './icons.js';
import { render as home } from './views/home.js';
import { render as tool01 } from './views/tool01.js';
import { render as tool02 } from './views/tool02.js';
import { render as tool03 } from './views/tool03.js';
import { render as tool04 } from './views/tool04.js';
import { render as settings } from './views/settings.js';
import { render as about } from './views/about.js';

// Register additional tools and toolbar destinations here.
const tools = [
  { id: 'tool01', title: 'Sensor Telemetry', icon: 'stars', render: tool01 },
  { id: 'tool02', title: 'Celestial Navigation', icon: 'compass', render: tool02 },
  { id: 'tool03', title: 'Tool 03', icon: 'activity', render: tool03 },
  { id: 'tool04', title: 'Tool 04', icon: 'database', render: tool04 }
];
const toolbar = [
  { id: 'home', title: 'Celestial Nav', label: 'Home', icon: 'home', render: home },
  { id: 'settings', title: 'Settings', label: 'Settings', icon: 'settings', render: settings },
  { id: 'about', title: 'About', label: 'About', icon: 'info', render: about }
];
const routes = new Map([...toolbar, ...tools].map(route => [route.id, route]));
const view = document.querySelector('#view');
const back = document.querySelector('#back');
const nav = document.querySelector('#toolbar');
nav.innerHTML = toolbar.map(item => `<button data-route="${item.id}">${icon(item.icon)}<span>${item.label}</span></button>`).join('');

let cleanupView;
function showView() {
  cleanupView?.();
  const route = routes.get(location.hash.slice(1)) || routes.get('home');
  document.querySelector('#title').textContent = route.title;
  back.hidden = route.id === 'home';
  cleanupView = route.render(view, tools);
  view.scrollTop = 0;
  for (const button of nav.querySelectorAll('button')) {
    if (button.dataset.route === route.id) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
}
function navigate(id) { if (routes.has(id)) location.hash = id; }
document.addEventListener('click', event => {
  const button = event.target.closest('[data-route]');
  if (button) navigate(button.dataset.route);
});
back.addEventListener('click', () => {
  if (location.hash === '#tool02' && view.dispatchEvent(new Event('tool-back', { cancelable: true })) === false) return;
  navigate('home');
});
window.addEventListener('hashchange', showView);
showView();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(console.error);
