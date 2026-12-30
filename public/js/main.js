import { state, GET, route, render, updateNav, $, go } from './core.js';
import { registerPublic } from './pages/public.js';
import { registerCustomer } from './pages/customer.js';
import { registerBakery } from './pages/bakery.js';
import { registerOrders } from './pages/orders.js';
import { registerAdmin } from './pages/admin.js';

async function boot() {
  try {
    const [config, me] = await Promise.all([GET('/api/config'), GET('/api/auth/me')]);
    state.config = config;
    state.me = me.user;
    state.bakery = me.bakery || null;
  } catch (e) {
    $('#app').innerHTML = '<p class="boot">We couldn’t reach the server. Please check your connection and reload.</p>';
    return;
  }
  const brand = state.config.brand;
  $('#brand-name').textContent = brand;
  $('#foot-brand').textContent = brand;
  const mail = $('#foot-mail');
  $('#foot-privacy').hidden = !state.config.support_email; // the page exists only with a contact address
  if (state.config.support_email) { mail.hidden = false; mail.href = `mailto:${state.config.support_email}`; mail.textContent = state.config.support_email; }
  $('#demo-banner').hidden = !state.config.demo_mode;
  $('#pilot-note').textContent = state.config.pilot_free
    ? 'Free pilot: bakeries register and quote at no cost, and are never charged for requests that don’t match them.' : '';
  registerPublic(route); registerCustomer(route); registerBakery(route); registerOrders(route); registerAdmin(route);
  updateNav();
  window.addEventListener('hashchange', render);
  if (!location.hash) location.hash = '#/'; else render();
}
boot();
export { go };
