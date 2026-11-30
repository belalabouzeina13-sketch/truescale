/* Contact + payment details used by the order and delivery pages.
   WhatsApp in international format, digits only (Egypt: 20 + number without the first 0). */
const CONTACT = {
  whatsapp: "201039220222",
  instapay: "01159337911",
  // Google Apps Script web app that saves orders to the "BADH Orders" Google Sheet (see backend/orders.gs).
  // Empty = orders are sent on WhatsApp instead.
  orderEndpoint: "",
  currency: { en: "EGP", ar: "ج.م" }
};
