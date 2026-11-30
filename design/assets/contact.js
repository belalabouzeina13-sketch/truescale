/* Contact + payment details used by the order and delivery pages.
   WhatsApp in international format, digits only (Egypt: 20 + number without the first 0). */
const CONTACT = {
  whatsapp: "201039220222",
  instapay: "01159337911",
  // Google Apps Script web app that saves orders to the "BADH Orders" Google Sheet (see backend/orders.gs).
  // Empty = orders are sent on WhatsApp instead.
  orderEndpoint: "https://script.google.com/macros/s/AKfycbx86dLB8zACF0t_P9B-N90TBAciBjRtHQm9Ik_38C9Smx6UMkA2kzzfy-8QFfnllG4cMw/exec",
  // Analytics (free). Microsoft Clarity project ID (heatmaps, replays) and Google Analytics 4 measurement ID (G-...).
  // Empty = off. These IDs are public by design, not secrets.
  clarityId: "zlqtpuqo1u",
  ga4Id: "G-BZQ7ZW2Z79",
  currency: { en: "EGP", ar: "ج.م" }
};
