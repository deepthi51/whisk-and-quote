// The privacy page: plain HTML at /privacy, so it opens without JavaScript (Meta and others check it).
// It describes what this site does right now, so services that are switched off aren't mentioned. Change it together with
// any code that collects or shares something new. It is published only once SUPPORT_EMAIL is set, because people need
// somewhere to send a request.
import { BRAND } from './constants.js';
import { paymentsConfigured } from './payments.js';
import { courierConfigured } from './courier.js';
import { whatsappConfigured } from './whatsapp.js';
import { emailCheckMode } from './emailcheck.js';
import { canSend } from './otp.js';

const UPDATED = '30 December 2026';
export const supportEmail = () => (process.env.SUPPORT_EMAIL || '').trim() || null;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const list = (items) => `<ul>${items.filter(Boolean).map((x) => `<li>${x}</li>`).join('')}</ul>`;

export function privacyPage() {
  if (!supportEmail()) return null;
  const brand = esc(BRAND);
  const mail = `<a href="mailto:${esc(encodeURI(supportEmail()))}">${esc(supportEmail())}</a>`;
  const wa = whatsappConfigured();
  const checker = { kickbox: 'Kickbox', zerobounce: 'ZeroBounce' }[emailCheckMode()];
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Privacy policy · ${brand}</title><meta name="description" content="What ${brand} collects, who sees it, and how to have it deleted.">
<link rel="stylesheet" href="/css/app.css"></head>
<body><header class="top"><a class="brand" href="/">${brand}</a></header>
<main class="page narrow legal-text">
<h1>Privacy policy</h1><p class="muted">Last updated ${UPDATED}</p>
<p>${brand} connects customers who want a cake with bakers who can make it. This page says what we collect, why, who sees it, and how to have it deleted. Questions? Write to ${mail}.</p>

<h2>What we collect</h2>
${list([
    '<b>Everyone with an account:</b> your name, email address, phone number and password. The password is stored only in scrambled form, so we can’t read it.',
    '<b>Customers:</b> the photos and details of the cake you ask for, your area, budget and notes, and, when you book, a contact name, phone number and delivery address. Also your messages to bakers, reviews and problem reports.',
    '<b>Bakers:</b> your bakery’s name, address, phone number, opening hours and description, photos of your work, and, if you add them, licence details and a UPI ID for payments to you.',
    `<b>For security:</b> when you signed in, which browser you used, and the internet address (IP) that asked for a sign-up or password code.`,
    wa && '<b>Bakers on WhatsApp:</b> the prices you send us there, and which request each one is for.',
  ])}
<p>We remove hidden details such as location from photos before storing them. This site has no advertising or visitor-tracking tools.</p>

<h2>Why we use it</h2>
<p>To run your account, send cake requests to bakers, show you their prices, arrange orders and delivery, handle problems and keep accounts safe.</p>

<h2>Who sees it</h2>
${list([
    '<b>Bakers who get your request</b> see the cake photos, details and notes, your area and the date. They don’t see your name, phone number or address.',
    '<b>The baker you book</b> also sees the contact name and phone number you give, and your note. Your delivery address goes to our team and the rider, not to the baker.',
    '<b>Anyone visiting the site</b> can see an approved bakery’s name, description and photos, and a shop’s address. A home baker’s address is not shown on their public page. Reviews show the customer’s first name and the first letter of the next one.',
    '<b>Customers who book a baker</b> see that baker’s phone number. If they pick up the cake, they also see the address.',
    '<b>Our team</b> can see accounts, requests and orders, to help you and run the service.',
  ])}
<p>We also use these companies to run the service:</p>
${list([
    '<b>Render</b> hosts the website and its data, and <b>Cloudflare</b> carries and protects its traffic.',
    wa && '<b>WhatsApp (Meta)</b> delivers messages to bakers. A new request includes a cake photo, the cake’s details, the area, the date and the customer’s notes, but not the customer’s name, phone number or address. Please don’t put personal details in your notes. Meta handles these messages under its own privacy policy.',
    canSend('email') && 'An <b>email service</b> delivers sign-up and password codes to your email address.',
    canSend('phone') && 'A <b>text message service</b> delivers codes to your phone number.',
    checker && `<b>${checker}</b> checks that an email address exists when you sign up.`,
    paymentsConfigured() && '<b>Razorpay</b> takes online payments. Your card or bank details go to Razorpay, not to us.',
    courierConfigured() && '<b>Borzo</b> delivers orders. It gets the names, phone numbers and addresses needed for pickup and delivery. The tracking map comes from <b>OpenStreetMap</b>.',
    '<b>Google Fonts</b> provides the site’s lettering, so your browser contacts Google when you open the site.',
  ])}
<p>Some of these companies may handle data outside India.</p>

<h2>Cookies</h2>
<p>We use two cookies, both only for signing in. One keeps you signed in for up to 14 days. The other remembers, for up to a year, that this browser has signed in before, which helps us stop people guessing passwords.</p>

<h2>How long we keep it</h2>
<p>We keep your information while you have an account. You can ask us to delete it at any time.</p>

<h2 id="delete">How to have your data deleted</h2>
<ol><li>Write to ${mail} from the email address of your account, with the subject “Delete my data”.</li>
<li>We may ask a question to make sure the account is yours.</li>
<li>If an order is still in progress, or a payment or refund is still due, that has to be finished first.</li></ol>
<p>We then remove your name, email address, phone number, addresses, photos, messages and notes, and the account can’t be used again. We keep the dates, items and amounts of past orders, and star ratings, without your name.</p>
${wa ? '<p>We can’t remove messages already delivered to a baker’s WhatsApp. For what WhatsApp itself keeps, please contact Meta.</p>' : ''}

<h2>Your other choices</h2>
<p>You can correct your name and phone number in your account. To ask what we hold about you, to correct something else, or to complain, write to ${mail}.</p>

<h2>Changes</h2>
<p>If this policy changes, we’ll update this page and the date at the top.</p>
<p><a href="/">Back to ${brand}</a></p>
</main></body></html>`;
}
